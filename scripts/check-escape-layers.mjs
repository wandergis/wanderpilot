import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Escape must unwind the innermost layer (rename, inline form, editor) and
 * never close the page while the user is typing in it.
 */
const root = resolve(import.meta.dirname, "..");
const base = join(root, ".workbench", "escape-layers");
const dataDir = join(base, "data");
const workspace = join(base, "workspace");
const exec = promisify(execFile);
const git = (cwd, ...args) =>
  exec("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd });
await rm(base, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(workspace, { recursive: true });
await writeFile(join(workspace, "demo.ts"), "export const answer = 42;\n", "utf8");
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n', "utf8");
await git(workspace, "init", "-q");
await git(workspace, "add", "-A");
await git(workspace, "commit", "-q", "-m", "init");

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: workspace,
    WANDERPILOT_NATIVE: "off",
  },
});

const invoke = (page, command) =>
  page.evaluate((id) => window.workbenchBridge.invoke("commands:invoke", id), command);
const overlay = (page) => page.evaluate(() => document.body.dataset.overlay ?? "");

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  // 1. Rename in the Explorer preview.
  await page.locator('.panel-tab[data-panel="files.inspector"]').click();
  await page.locator('[data-pw-ui="files"] .f-tab[data-tab="files"]').click();
  await page.waitForTimeout(800);
  await page.locator('file-tree-container [data-item-path="demo.ts"]').click();
  await page.locator('[data-pw-ui="files"] .f-preview-name').dblclick();
  await page.locator('[data-pw-ui="files"] .f-rename-input').waitFor({ timeout: 5_000 });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.equal(await page.locator('[data-pw-ui="files"] .f-rename-input').count(), 0);
  assert.equal(await page.locator('[data-pw-ui="files"] .f-preview').count(), 1);
  await page.screenshot({ path: join(root, "docs", "evidence", "293-escape-rename.png") });
  console.log("escape: rename cancelled, explorer kept");

  // 2. Plugin install form inside Customize.
  await invoke(page, "customize.plugins");
  await page.waitForSelector('[data-pw-ui="customize"]', { timeout: 15_000 });
  await page.locator('[data-pw-ui="customize"] [data-action="add"]').first().click();
  const pluginPath = page.locator('[data-pw-ui="customize"] [data-field="path"]');
  await pluginPath.waitFor({ timeout: 5_000 });
  await pluginPath.fill("/tmp/example-plugin");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.equal(await pluginPath.count(), 0, "install form closes");
  assert.equal(await page.locator('[data-pw-ui="customize"]').count(), 1, "page stays");
  assert.equal(await overlay(page), "plugins");
  await page.screenshot({ path: join(root, "docs", "evidence", "294-escape-plugin-form.png") });
  console.log("escape: plugin form cancelled, page kept");

  // 3. MCP server form uses the same page-level state.
  await invoke(page, "customize.mcp");
  await page.waitForSelector('[data-pw-ui="customize"] [data-action="add"]', {
    timeout: 15_000,
  });
  const mcpName = page.locator('[data-pw-ui="customize"] [data-field="name"]');
  if ((await mcpName.count()) === 0) {
    await page.locator('[data-pw-ui="customize"] [data-action="add"]').first().click();
  }
  await mcpName.waitFor({ timeout: 5_000 });
  await mcpName.fill("escape-test");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.equal(await mcpName.count(), 0, "MCP form closes");
  assert.equal(await page.locator('[data-pw-ui="customize"]').count(), 1, "MCP page stays");
  assert.equal(await overlay(page), "mcp");
  console.log("escape: MCP form cancelled, page kept");

  // 4. Memory entry editor.
  await invoke(page, "memory.open");
  await page.waitForSelector('[data-pw-ui="memory"]', { timeout: 15_000 });
  await page.locator('[data-pw-ui="memory"] [data-action="new"]').click();
  const editor = page.locator('[data-pw-ui="memory"] .mw-editor');
  await editor.waitFor({ timeout: 5_000 });
  await editor.locator("textarea").click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.equal(await editor.count(), 0, "memory editor closes");
  assert.equal(await page.locator('[data-pw-ui="memory"]').count(), 1, "memory page stays");
  assert.equal(await overlay(page), "memory");
  console.log("escape: memory editor cancelled, page kept");

  // 5. Provider editor inside Settings.
  await invoke(page, "settings.open");
  await page.waitForSelector('[data-pw-ui="settings"]', { timeout: 15_000 });
  await page.locator('[data-pw-ui="settings"] [data-section="models"]').click();
  await page.locator('[data-pw-ui="settings"] [data-provider-add]').click();
  const providerForm = page.locator('[data-pw-ui="settings"] .pe-form');
  await providerForm.waitFor({ timeout: 5_000 });
  await providerForm.locator("[data-pe-name]").fill("Escape Test");
  // On a side panel, focus often sits outside the form after clicking the
  // backdrop or a row. Escape must still close only the panel.
  await page.locator('[data-pw-ui="settings"] .set-models-editor').click({
    position: { x: 12, y: 10 },
  });
  await page.screenshot({
    path: join(root, "docs", "evidence", "296-provider-drawer-esc.png"),
  });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.equal(await providerForm.count(), 0, "provider editor closes");
  assert.equal(await page.locator('[data-pw-ui="settings"]').count(), 1, "settings page stays");
  assert.equal(await overlay(page), "settings");
  // The same layer also wins when focus is inside one of its fields.
  await page.locator('[data-pw-ui="settings"] [data-provider-add]').click();
  await providerForm.waitFor({ timeout: 5_000 });
  await providerForm.locator("[data-pe-name]").click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.equal(await providerForm.count(), 0, "provider editor closes from a field");
  assert.equal(await page.locator('[data-pw-ui="settings"]').count(), 1, "settings page stays");
  assert.equal(await overlay(page), "settings");
  console.log("escape: provider editor cancelled from backdrop and field, page kept");

  // 6. Worktree form inside the Git panel.
  await page.locator('[data-pw-ui="settings"] [data-section="general"]').click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.equal(await overlay(page), "", "settings closes from a non-editable target");
  await page.locator('.panel-tab[data-panel="git.panel"]').click();
  await page.waitForSelector('[data-pw-ui="git"] [data-action="add-worktree"]', {
    timeout: 15_000,
  });
  await page.locator('[data-pw-ui="git"] [data-action="add-worktree"]').click();
  const worktreeForm = page.locator('[data-testid="worktree-form"]');
  await worktreeForm.waitFor({ timeout: 5_000 });
  await worktreeForm.locator('[data-field="wt-name"]').fill("escape-check");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.equal(await worktreeForm.count(), 0, "worktree form closes");
  assert.equal(await page.locator('[data-pw-ui="git"]').count(), 1, "git panel stays");
  console.log("escape: worktree form cancelled, panel kept");

  console.log("ESCAPE LAYERS PASS · rename + plugin/MCP/memory/provider/worktree");
} finally {
  await app.close();
}
