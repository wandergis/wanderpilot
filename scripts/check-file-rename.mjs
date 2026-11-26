import assert from "node:assert/strict";
import { access, mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Renaming a file is a rare action, so the preview header keeps no dedicated
 * button: the title itself renames on double-click, F2 mirrors it from the
 * keyboard, and the file tree keeps its context menu entry.
 */
const root = resolve(import.meta.dirname, "..");
const base = join(root, ".workbench", "file-rename");
const dataDir = join(base, "data");
const workspace = join(base, "workspace");
await rm(base, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(workspace, { recursive: true });
await writeFile(join(workspace, "demo.ts"), "export const answer = 42;\n", "utf8");
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n', "utf8");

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

try {
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.locator('.panel-tab[data-panel="files.inspector"]').click();
  await page.locator('[data-pw-ui="files"] .f-tab[data-tab="files"]').click();
  await page.waitForTimeout(1000);

  await page.locator('file-tree-container [data-item-path="demo.ts"]').click();
  await page.waitForSelector('[data-pw-ui="files"] .f-preview-name', { timeout: 10_000 });

  assert.equal(
    await page.locator('[data-pw-ui="files"] [data-action="rename"]').count(),
    0,
    "the preview header no longer carries a rename button",
  );
  assert.equal(
    await page.locator('[data-pw-ui="files"] [data-action="edit"]').count(),
    1,
    "the header keeps a single edit entry",
  );

  await page.locator('[data-pw-ui="files"] .f-preview-name').dblclick();
  const input = page.locator('[data-pw-ui="files"] .f-rename-input');
  await input.waitFor({ timeout: 5_000 });
  await input.fill("renamed.ts");
  await input.press("Enter");
  await page.waitForFunction(
    () => document.querySelector('[data-pw-ui="files"] .f-preview-name')?.textContent?.includes("renamed.ts"),
    { timeout: 10_000 },
  );
  await access(join(workspace, "renamed.ts"));
  await page.screenshot({ path: join(root, "docs", "evidence", "289-file-rename-entry.png") });

  await page.locator('[data-pw-ui="files"] .f-preview-name').click();
  await page.keyboard.press("F2");
  await page.locator('[data-pw-ui="files"] .f-rename-input').waitFor({ timeout: 5_000 });
  await page.waitForFunction(
    () => document.activeElement?.classList.contains("f-rename-input") === true,
    { timeout: 5_000 },
  );
  await page.keyboard.press("Escape");
  assert.equal(
    await page.locator('[data-pw-ui="files"] .f-rename-input').count(),
    0,
    "Escape leaves rename mode without touching the file",
  );

  console.log("file rename: double-click + F2 ok, header button removed");
} finally {
  await app.close();
}
