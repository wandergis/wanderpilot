import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

/**
 * Guards the cross-project session switcher: recent projects load in one list,
 * search narrows it, and picking a row switches workspace and conversation.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "session-switcher-data");
const otherProject = join(dataDir, "second-project");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(otherProject, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(
  join(dataDir, "settings.json"),
  `${JSON.stringify({ language: "en", recentWorkspaces: [root, otherProject] })}\n`,
);

const sessionDir = join(dataDir, "sessions");
await mkdir(sessionDir, { recursive: true });
const seed = async (cwd, text, ageMinutes) => {
  const id = randomUUID();
  const timestamp = new Date(Date.now() - ageMinutes * 60_000).toISOString();
  const header = { type: "session", version: 3, id, timestamp, cwd };
  const prompt = {
    type: "message",
    id: randomUUID().slice(0, 8),
    parentId: null,
    timestamp,
    message: {
      role: "user",
      content: [{ type: "text", text }],
      timestamp: Date.now() - ageMinutes * 60_000,
    },
  };
  await writeFile(
    join(sessionDir, `${timestamp.replaceAll(":", "-").replaceAll(".", "-")}_${id}.jsonl`),
    `${JSON.stringify(header)}\n${JSON.stringify(prompt)}\n`,
  );
  return { id, text };
};

const sidebar = await seed(root, "Refactor the sidebar tree", 30);
const release = await seed(otherProject, "Release checklist for the beta", 5);

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    PI_WORKBENCH_DATA_DIR: dataDir,
    PI_WORKBENCH_CWD: root,
    PI_WORKBENCH_NATIVE: "off",
    OPENAI_BASE_URL: "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: "magpie",
  },
});

try {
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);

  await page.keyboard.press("Meta+Shift+O");
  const overlay = page.locator('[data-pw-ui="session-switcher"]');
  await overlay.waitFor({ timeout: 15_000 });
  const rows = overlay.locator(".ss-row");
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="session-switcher"] .ss-row').length >= 2,
    undefined,
    { timeout: 15_000 },
  );
  assert.equal(await rows.count(), 2, "every recent project contributes its sessions");
  const crossProjectRow = overlay.locator(`.ss-row[data-session-id="${release.id}"]`);
  assert.match(
    (await crossProjectRow.innerText()).replace(/\s+/g, " "),
    /second-project/,
    "rows name the project so cross-project switching is obvious",
  );

  const input = overlay.locator("input");
  assert.equal(await input.evaluate((node) => node === document.activeElement), true);
  await input.fill("release");
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="session-switcher"] .ss-row').length === 1,
    undefined,
    { timeout: 10_000 },
  );
  assert.equal(
    (await overlay.locator(".ss-row .ss-name").innerText()).trim(),
    "Release checklist for the beta",
  );
  await page.screenshot({ path: join(evidence, "235-session-switcher.png") });

  await page.keyboard.press("Enter");
  await page.waitForSelector('[data-pw-ui="session-switcher"]', {
    state: "detached",
    timeout: 10_000,
  });
  const state = await invoke("workspace:state");
  assert.equal(state.cwd, otherProject, "picking a row switches the workspace");
  await page.waitForSelector(
    `[data-pw-ui="sessions"] .s-item.active[data-session-id="${release.id}"]`,
    { timeout: 20_000 },
  );
  assert.equal(
    await page.locator(`[data-pw-ui="sessions"] .s-item.active[data-session-id="${sidebar.id}"]`).count(),
    0,
    "the previous conversation is no longer active",
  );
  const jump = page.locator('[data-pw-ui="sessions-actions"] [data-action="jump"]');
  assert.match(await jump.getAttribute("title"), /Switch session/, "the sidebar button explains itself");
  await jump.click();
  await overlay.waitFor({ timeout: 10_000 });
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-pw-ui="session-switcher"]', {
    state: "detached",
    timeout: 10_000,
  });
  await page.mouse.move(4, 4);
  await page
    .locator('[data-pw-ui="sessions-actions"]')
    .screenshot({ path: join(evidence, "236-session-actions.png") });
  console.log("session switcher · cross-project list, search, and switch verified");
} finally {
  await app.close();
}
