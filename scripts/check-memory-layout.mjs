import assert from "node:assert/strict";
import { appendFile, mkdir, rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "memory-layout");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(evidence, { recursive: true });

const errors = [];
const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);

  await invoke("memory:add", {
    scope: "global",
    title: "Package manager",
    text: "Always install with pnpm, never npm.",
    category: "convention",
  });
  await invoke("memory:add", {
    scope: "project",
    title: "Electron version",
    text: "Pin Electron 43.3.0 and rebuild node-pty after upgrades.",
    category: "context",
  }, root);
  await invoke("commands:invoke", "memory.open");
  await page.waitForSelector('[data-pw-ui="memory"] .mw-item', { timeout: 20_000 });
  await page.waitForTimeout(500);

  const pageText = await page.locator('[data-pw-ui="memory"]').innerText();
  assert(!/memory\.[a-zA-Z]/.test(pageText), "no raw i18n keys leak into the page");
  assert.equal(await page.locator(".mw-item").count(), 2, "both entries render in the list");
  assert.equal(
    (await page.locator('.mw-group[data-path] .mw-group-title').textContent())?.trim(),
    basename(root),
    "project memories are grouped under the project folder name",
  );
  assert.equal(
    await page.locator(".mw-group[data-path] .mw-item").count(),
    1,
    "the project group only holds that project's memories",
  );

  await page.locator(".mw-item").first().click();
  assert.equal(await page.locator(".mw-view-title").innerText(), "Package manager");
  await page.mouse.move(1400, 620);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(evidence, "161-memory-split.png") });

  await page.locator('[data-role="detail"] button[aria-label="Edit"]').click();
  await page.waitForTimeout(250);
  await page.mouse.move(1400, 620);
  assert.equal(
    await page.locator('[data-role="detail"] .mw-textarea').inputValue(),
    "Always install with pnpm, never npm.",
    "the editor opens with the entry body",
  );
  await page.screenshot({ path: join(evidence, "162-memory-editor.png") });

  await page.locator('[data-role="detail"] .mw-input').fill("Renamed heading");
  await page.locator('[data-role="detail"] .mw-textarea').fill("Edited body text from the detail pane.");
  await page.locator('[data-role="detail"] .mw-select').selectOption("command");
  await page.locator('[data-role="detail"] button[type="submit"]').click();
  await page.waitForTimeout(600);
  const edited = await invoke("memory:list");
  const entry = [...edited.global, ...edited.project].find(
    (item) => item.title === "Renamed heading",
  );
  assert(entry, "the detail pane saves a renamed entry");
  assert.equal(entry.text, "Edited body text from the detail pane.");
  assert.equal(entry.category, "command");

  await page.locator('[data-pw-ui="memory"] [data-action="new"]').click();
  await page.waitForTimeout(250);
  await page
    .locator('[data-role="detail"] select')
    .first()
    .selectOption(root);
  await page.locator('[data-role="detail"] .mw-input').fill("Fresh note");
  await page
    .locator('[data-role="detail"] .mw-textarea')
    .fill("Created from the new detail editor.");
  await page.locator('[data-role="detail"] button[type="submit"]').click();
  await page.waitForTimeout(600);
  const after = await invoke("memory:list");
  assert(
    after.project.some((item) => item.title === "Fresh note"),
    "the new-memory path can target a specific project",
  );

  await page.locator('.mw-instr-row[data-scope="global"]').click();
  await page.waitForFunction(
    () => document.querySelector(".mw-view-text.mono")?.textContent?.includes("身份与语言"),
    undefined,
    { timeout: 15_000 },
  );
  assert.equal(
    await page.locator('[data-testid="app-page"]').count(),
    1,
    "global AGENTS.md renders inside the memory page instead of closing it",
  );

  await page.locator('.mw-instr-row[data-scope="project"]').click();
  await page.waitForFunction(
    () => document.querySelector(".mw-view-text.mono")?.textContent?.includes("WanderPilot"),
    undefined,
    { timeout: 15_000 },
  );
  assert(
    (await page.locator(".mw-path").innerText()).includes(join(root, "AGENTS.md")),
    "project instructions show their workspace path",
  );
  await page.mouse.move(1400, 620);
  await page.waitForTimeout(4400);
  await page.screenshot({ path: join(evidence, "163-memory-instructions.png") });

  assert.deepEqual(errors, [], `renderer errors: ${errors.join("\n")}`);
  await appendFile(
    join(evidence, "checks.txt"),
    `\n[memory-layout] ${new Date().toISOString()} project groups + inline global/project AGENTS.md + rename/edit/new verified\n`,
  );
  console.log(
    "MEMORY LAYOUT PASS · project groups, inline AGENTS.md, rename/category edit and project-targeted new entry",
  );
} finally {
  await app.close();
}
