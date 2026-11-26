import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards manifest localization: command palette rows and the settings shortcut
 * table read `%cmd.*%` / `%ui.*%` placeholders through each plugin's
 * plugin.nls.json, so a Chinese profile must not show English contribution
 * titles or descriptions.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "manifest-locale");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n');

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
  const errors = [];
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

  await invoke("commands:invoke", "palette.open");
  const rows = page.locator('[data-pw-ui="palette"] .p-row');
  await rows.first().waitFor({ timeout: 20_000 });
  const titles = (await page.locator('[data-pw-ui="palette"] .p-title').allInnerTexts()).map(
    (text) => text.trim(),
  );
  for (const expected of ["显示全部命令", "新建会话", "打开设置", "压缩对话", "管理插件"]) {
    assert.ok(titles.includes(expected), `palette shows "${expected}"`);
  }
  assert.ok(!titles.includes("Open settings"), "no English command titles in the palette");
  const descs = await page.locator('[data-pw-ui="palette"] .p-desc').allInnerTexts();
  assert.ok(
    descs.some((text) => text.includes("开始一段新的 Pi 对话")),
    "palette descriptions are localized",
  );
  await page.screenshot({ path: join(evidence, "249-palette-zh.png") });

  await page.keyboard.press("Escape");
  await invoke("commands:invoke", "settings.open");
  await page.locator('[data-pw-ui="settings"] [data-section="shortcuts"]').click();
  const shortcuts = page.locator('[data-pw-ui="settings"] .shortcut-title');
  await shortcuts.first().waitFor({ timeout: 20_000 });
  const labels = (await shortcuts.allInnerTexts()).map((text) => text.trim());
  for (const expected of ["显示全部命令", "新建会话", "切换主题"]) {
    assert.ok(labels.includes(expected), `settings shortcuts show "${expected}"`);
  }
  await page.screenshot({ path: join(evidence, "250-settings-shortcuts-zh.png") });

  assert.deepEqual(errors, []);
  console.log("manifest locale ok:", titles.length, "commands,", labels.length, "shortcuts");
} finally {
  await app.close();
}
