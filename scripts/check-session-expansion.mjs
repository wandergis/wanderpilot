import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Switching a conversation must never fold the project tree back up: every
 * group the user had open stays open, and the group being entered opens.
 * Project switching itself lives in the workspace popover, so the tree rows
 * only carry disclosure + new conversation.
 */
const root = resolve(import.meta.dirname, "..");
const other = join(root, ".workbench", "session-expansion-other");
const dataDir = join(root, ".workbench", "session-expansion-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await rm(other, { recursive: true, force: true });
await mkdir(other, { recursive: true });
await mkdir(join(dataDir, "sessions"), { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(other, "README.md"), "# Other project\n\nExpansion fixture.\n");
await writeFile(join(other, "workspace-proof.txt"), "workspace switch proof\n");
await writeFile(
  join(dataDir, "settings.json"),
  `${JSON.stringify(
    {
      language: "en",
      recentWorkspaces: [root, other],
      lastWorkspace: root,
    },
    null,
    2,
  )}\n`,
);

const seedSession = async (name, cwd, index) => {
  const id = randomUUID();
  const timestamp = new Date(Date.now() - index * 60_000).toISOString();
  const header = { type: "session", version: 3, id, timestamp, cwd };
  const prompt = {
    type: "message",
    id: randomUUID().slice(0, 8),
    parentId: null,
    timestamp,
    message: {
      role: "user",
      content: [{ type: "text", text: name }],
      timestamp: Date.now() - index * 60_000,
    },
  };
  await writeFile(
    join(
      dataDir,
      "sessions",
      `${timestamp.replaceAll(":", "-").replaceAll(".", "-")}_${id}.jsonl`,
    ),
    `${JSON.stringify(header)}\n${JSON.stringify(prompt)}\n`,
  );
};

await seedSession("Root project conversation", root, 0);
await seedSession("Other project conversation", other, 1);

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("PAGEERROR", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="sessions"] [data-testid="project-row"]').length === 2,
    undefined,
    { timeout: 30_000 },
  );

  const row = (name) =>
    page
      .locator('[data-pw-ui="sessions"] [data-testid="project-row"]')
      .filter({ hasText: name });
  const openState = async (name) => row(name).getAttribute("data-open");
  const rootName = basename(root);
  const otherName = basename(other);
  const projectOrder = () =>
    page.$$eval(
      '[data-pw-ui="sessions"] [data-testid="project-row"] .w-project-name',
      (nodes) => nodes.map((node) => node.textContent),
    );
  const initialOrder = await projectOrder();

  assert.equal(await openState(rootName), "true", "the active project starts open");
  assert.equal(await openState(otherName), null, "the inactive project starts collapsed");

  await row(otherName).locator(".s-project-toggle").click();
  await page.waitForSelector(
    '[data-pw-ui="sessions"] .s-project:not(.active) + .s-project-body .s-item',
    { timeout: 15_000 },
  );
  assert.equal(await openState(otherName), "true", "expanding the inactive project works");

  // The active group is collapsible too, and a same-workspace refresh must not
  // sneak it back open (the previous implementation re-added it every poll).
  await row(rootName).locator(".s-project-toggle").click();
  assert.equal(await openState(rootName), null, "the active project can be collapsed");
  await wait(600);
  assert.equal(await openState(rootName), null, "the collapsed active project stays collapsed");
  await row(rootName).locator(".s-project-toggle").click();
  assert.equal(await openState(rootName), "true", "re-expanding the active project works");

  assert.equal(
    await page.locator('[data-testid="workspace-project-row"]').count(),
    0,
    "the projects header never repeats the session tree",
  );

  // The project row itself is the switch surface; the chevron only discloses.
  await row(otherName).locator(".s-project-select").click();
  await page.waitForFunction(
    (name) =>
      document.querySelector(
        '[data-pw-ui="sessions"] [data-testid="project-row"].active .w-project-name',
      )?.textContent === name,
    otherName,
    { timeout: 30_000 },
  );
  assert.equal(await openState(otherName), "true", "clicking a project opens it");
  assert.equal(await openState(rootName), "true", "clicking a project keeps the old one open");
  await row(rootName).locator(".s-project-select").click();
  await page.waitForFunction(
    (name) =>
      document.querySelector(
        '[data-pw-ui="sessions"] [data-testid="project-row"].active .w-project-name',
      )?.textContent === name,
    rootName,
    { timeout: 30_000 },
  );

  // Cross-project open: the only way a coarse workspace change happens.
  await page
    .locator('[data-pw-ui="sessions"] .s-project:not(.active) + .s-project-body .s-item')
    .first()
    .click();
  await page.waitForFunction(
    (name) =>
      document.querySelector(
        '[data-pw-ui="sessions"] [data-testid="project-row"].active .w-project-name',
      )?.textContent === name,
    otherName,
    { timeout: 30_000 },
  );
  assert.equal(await openState(rootName), "true", "the project left behind stays expanded");
  assert.equal(await openState(otherName), "true", "the project entered is expanded");
  assert.deepEqual(await projectOrder(), initialOrder, "a session switch keeps the project order");

  await page.waitForFunction(() => document.querySelectorAll(".toast").length === 0, undefined, {
    timeout: 10_000,
  }).catch(() => {});
  await page.screenshot({
    path: join(evidence, "185-project-expansion-persists.png"),
    fullPage: true,
  });

  // Return through the tree, then assert the same invariant the other way.
  await page
    .locator('[data-pw-ui="sessions"] .s-project:not(.active) + .s-project-body .s-item')
    .first()
    .click();
  await page.waitForFunction(
    (name) =>
      document.querySelector(
        '[data-pw-ui="sessions"] [data-testid="project-row"].active .w-project-name',
      )?.textContent === name,
    rootName,
    { timeout: 30_000 },
  );
  assert.equal(await openState(rootName), "true", "returning keeps the entered project open");
  assert.equal(await openState(otherName), "true", "returning keeps the left project open");
  assert.deepEqual(await projectOrder(), initialOrder, "coming back keeps the project order");

  // Every project row carries its own new-session button, so starting a
  // conversation in another folder never needs the top button plus a switch.
  await row(otherName).locator(".s-project-new").click();
  await page.waitForFunction(
    (name) =>
      document.querySelector(
        '[data-pw-ui="sessions"] [data-testid="project-row"].active .w-project-name',
      )?.textContent === name,
    otherName,
    { timeout: 30_000 },
  );
  // A brand-new conversation has no messages yet, so it is not in the session
  // list; the transcript is the proof that + starts a fresh one instead of
  // reopening the folder's remembered conversation.
  await page.waitForFunction(
    () => document.querySelector(".chat-title")?.textContent === "Untitled conversation",
    undefined,
    { timeout: 30_000 },
  );
  assert.equal(
    await page.locator('[data-pw-ui="sessions"] .s-item', { hasText: "Other project conversation" })
      .count(),
    1,
    "the project's existing conversation stays in the tree",
  );
  assert.deepEqual(
    await projectOrder(),
    initialOrder,
    "creating a session keeps the project order",
  );

  // Refresh the workspace-switcher evidence with the current sidebar: a coarse
  // workspace switch via the workspace service, then the new folder's files.
  await page.evaluate(
    ([name, values]) => window.workbenchBridge.invoke(name, ...values),
    ["workspace:switch", [other]],
  );
  await page.waitForFunction(
    (name) =>
      document.querySelector(
        '[data-pw-ui="sessions"] [data-testid="project-row"].active .w-project-name',
      )?.textContent === name,
    otherName,
    { timeout: 30_000 },
  );
  await page.locator('.panel-tab[data-panel="files.inspector"]').click();
  await page.locator('.f-tab[data-tab="files"]').click();
  await page.waitForFunction(
    () => {
      const shadow = document.querySelector("file-tree-container")?.shadowRoot;
      const text = [...(shadow?.querySelectorAll('[data-truncate-content="visible"]') ?? [])]
        .map((node) => node.textContent ?? "")
        .join("");
      return text.includes("workspace-proof.txt");
    },
    undefined,
    { timeout: 15_000 },
  );
  assert.equal(await openState(rootName), "true", "a workspace switch keeps the other group open");
  await page.screenshot({
    path: join(evidence, "43-workspace-switch.png"),
    fullPage: true,
  });

  console.log("SESSION EXPANSION PASS", {
    root: rootName,
    other: otherName,
    evidence: "docs/evidence/185-project-expansion-persists.png",
  });
} finally {
  await app.close();
}
