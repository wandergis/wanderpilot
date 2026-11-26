import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Embedded browser tabs belong to one conversation in one project. Switching
 * projects must blank the panel instead of carrying the previous project's
 * page along, then restore each project's own tabs when the user returns.
 */
const root = resolve(import.meta.dirname, "..");
const projectA = join(root, ".workbench", "browser-isolation-a");
const projectB = join(root, ".workbench", "browser-isolation-b");
const dataDir = join(root, ".workbench", "browser-isolation-data");
const evidence = join(root, "docs", "evidence");

await rm(dataDir, { recursive: true, force: true });
for (const dir of [projectA, projectB]) {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "README.md"), `# ${basename(dir)}\n`);
}
await mkdir(join(dataDir, "sessions"), { recursive: true });

const seedSession = async (cwd, prompt, index) => {
  const id = randomUUID();
  const startedAt = new Date(Date.now() - index * 60_000);
  const lines = [
    { type: "session", version: 3, id, timestamp: startedAt.toISOString(), cwd },
    {
      type: "message",
      id: randomUUID().slice(0, 8),
      parentId: null,
      timestamp: startedAt.toISOString(),
      message: {
        role: "user",
        content: [{ type: "text", text: prompt }],
        timestamp: startedAt.getTime(),
      },
    },
  ];
  await writeFile(
    join(
      dataDir,
      "sessions",
      `${startedAt.toISOString().replaceAll(":", "-").replaceAll(".", "-")}_${id}.jsonl`,
    ),
    `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`,
  );
  return id;
};

const sessionA = await seedSession(projectA, "Project A conversation", 0);
const sessionB = await seedSession(projectB, "Project B conversation", 1);

await mkdir(evidence, { recursive: true });
await writeFile(
  join(dataDir, "settings.json"),
  `${JSON.stringify(
    {
      language: "en",
      recentWorkspaces: [projectA, projectB],
      lastWorkspace: projectA,
      lastSessionId: sessionA,
      lastSessionByWorkspace: { [projectA]: sessionA, [projectB]: sessionB },
    },
    null,
    2,
  )}\n`,
);

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: projectA,
    WANDERPILOT_NATIVE: "off",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});

try {
  const page = await app.firstWindow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);
  const address = () => page.locator('[data-role="address"]').inputValue();
  const tabs = () => page.locator('[data-testid="browser-tab"]').count();

  await page.locator('.panel-tab[data-panel="browser.panel"]').click();
  await page.waitForSelector('[data-pw-ui="browser"]', { timeout: 15_000 });

  await invoke("commands:invoke", "browser.open", "https://example.com");
  await page.waitForFunction(
    () => document.querySelector('[data-role="address"]')?.value === "https://example.com/",
    undefined,
    { timeout: 30_000 },
  );

  await invoke("workspace:open-session", projectB, sessionB);
  await page.waitForFunction(
    (name) =>
      document.querySelector(
        '[data-testid="project-row"].active .w-project-name',
      )?.textContent === name,
    basename(projectB),
    { timeout: 60_000 },
  );
  await page.waitForFunction(
    () => document.querySelector('[data-role="address"]')?.value === "",
    undefined,
    { timeout: 15_000 },
  );
  assert.equal(await tabs(), 1, "the new project starts with a single blank tab");
  assert.equal(
    await page.locator('[data-pw-ui="browser"] .b-tab.active .b-tab-title').textContent(),
    "New tab",
    "the blank tab carries no title from the previous project",
  );
  assert.equal(
    await address(),
    "",
    "the previous project's page never appears in the new project",
  );

  await page.screenshot({
    path: join(evidence, "188-browser-project-isolation.png"),
    animations: "disabled",
  });

  await invoke("commands:invoke", "browser.open", "https://example.org");
  await page.waitForFunction(
    () => document.querySelector('[data-role="address"]')?.value === "https://example.org/",
    undefined,
    { timeout: 30_000 },
  );

  await invoke("workspace:open-session", projectA, sessionA);
  await page.waitForFunction(
    (name) =>
      document.querySelector(
        '[data-testid="project-row"].active .w-project-name',
      )?.textContent === name,
    basename(projectA),
    { timeout: 60_000 },
  );
  await page.waitForFunction(
    () => document.querySelector('[data-role="address"]')?.value === "https://example.com/",
    undefined,
    { timeout: 15_000 },
  );

  await invoke("workspace:open-session", projectB, sessionB);
  await page.waitForFunction(
    (name) =>
      document.querySelector(
        '[data-testid="project-row"].active .w-project-name',
      )?.textContent === name,
    basename(projectB),
    { timeout: 60_000 },
  );
  await page.waitForFunction(
    () => document.querySelector('[data-role="address"]')?.value === "https://example.org/",
    undefined,
    { timeout: 15_000 },
  );

  // Hiding the inspector is a layout toggle, not a plugin remount: the webview
  // guest and its page-level state must survive a hide/show cycle.
  await invoke("browser:evaluate", "window.__piwPersist = 2026");
  const guestBefore = await page.evaluate(() => {
    const view = document.querySelector('[data-pw-ui="browser"] webview');
    return view?.getWebContentsId?.() ?? 0;
  });
  assert.ok(guestBefore > 0, "the browser guest is attached before hiding");
  await page.locator('[data-testid="inspector-toggle"]').click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="inspector-toggle"]')?.getAttribute("aria-pressed") === "false",
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(800);
  assert.equal(
    await page.locator('[data-testid="panel-hide"]').count(),
    0,
    "the panel bar does not duplicate the titlebar hide control",
  );
  await page.screenshot({
    path: join(evidence, "189-panel-hidden.png"),
    animations: "disabled",
  });
  await page.locator('[data-testid="inspector-toggle"]').click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="inspector-toggle"]')?.getAttribute("aria-pressed") === "true",
    undefined,
    { timeout: 10_000 },
  );
  const guestAfter = await page.evaluate(() => {
    const view = document.querySelector('[data-pw-ui="browser"] webview');
    return view?.getWebContentsId?.() ?? 0;
  });
  assert.equal(guestAfter, guestBefore, "hide/show keeps the same webview guest");
  assert.equal(
    await invoke("browser:evaluate", "window.__piwPersist"),
    2026,
    "the page keeps its JavaScript state across hide/show",
  );

  console.log("browser isolation · project switch clears the previous tabs");
  console.log("browser isolation · each project restores its own tabs");
  console.log("browser isolation · hiding the inspector keeps the webview alive");
  console.log("[shot] docs/evidence/188-browser-project-isolation.png");
  console.log("[shot] docs/evidence/189-panel-hidden.png");
} finally {
  await app.close();
}
