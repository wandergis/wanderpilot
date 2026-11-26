import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards the reference plugin: the registry card, the installed list row, the
 * settings schema, main-module notifications and UI chips must all follow the
 * active locale, including the installed (utility worker) path.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "example-focus");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n');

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

  await invoke("commands:invoke", "customize.plugins");
  const manager = page.locator('[data-pw-ui="customize"]');
  const market = manager.locator('[data-catalog="example.focus"]');
  await market.waitFor({ timeout: 20_000 });
  assert.equal(
    (await market.locator(".cu-name-main").innerText()).trim(),
    "Focus Studio",
    "the registry keeps the English name as the primary label",
  );
  assert.equal(
    (await market.locator(".cu-name-alt").innerText()).trim(),
    "专注工作室",
    "the zh-CN registry override renders as the subtitle",
  );
  assert.match(
    await market.locator(".cu-desc").innerText(),
    /专注计时器示例/,
    "the zh-CN registry description is used",
  );
  assert.match(
    await market.locator(".cu-meta").innerText(),
    /效率/,
    "the zh-CN registry category labels the entry",
  );

  if ((await market.locator("[data-catalog-install]").count()) > 0) {
    await market.locator("[data-catalog-install]").click();
  }
  const installedRow = manager.locator('[data-plugin="example.focus"]');
  await installedRow.waitFor({ timeout: 30_000 });
  const toggle = installedRow.locator(".cu-switch");
  await toggle.waitFor({ timeout: 30_000 });
  assert.equal(await toggle.getAttribute("aria-checked"), "true");
  await page.screenshot({ path: join(evidence, "241-example-focus-market-zh.png") });

  await manager.locator('[data-scope="installed"]').click();
  const row = manager.locator('[data-plugin="example.focus"]');
  await row.waitFor({ timeout: 20_000 });
  assert.equal((await row.locator(".cu-name-main").innerText()).trim(), "Focus Studio");
  assert.equal((await row.locator(".cu-name-alt").innerText()).trim(), "专注工作室");
  assert.match(await row.locator(".cu-desc").innerText(), /专注计时器示例/);
  const capabilities = await row.locator(".cu-cap").allInnerTexts();
  assert.deepEqual(capabilities, ["fs", "agent", "ui"]);

  const config = manager.locator("details.cu-config").first();
  await config.locator("summary").click();
  assert.match(await config.locator("summary").innerText(), /专注工作室/);
  assert.deepEqual(await config.locator(".cu-config-label").allInnerTexts(), [
    "专注时长",
    "专注标签",
    "开始通知",
  ]);
  await page.screenshot({ path: join(evidence, "242-example-focus-settings-zh.png") });

  await invoke("commands:invoke", "focus.start");
  const toastZh = page.locator(".toast", { hasText: "专注块已开始" });
  await toastZh.first().waitFor({ timeout: 10_000 });
  assert.match(await toastZh.first().innerText(), /25 分钟/);
  const chip = page.locator('[data-pw-ui="focus-chip"] [data-role="text"]');
  await chip.waitFor({ timeout: 10_000 });
  assert.match(await chip.innerText(), /^专注/, "the status chip follows the Chinese locale");

  await invoke("ui:closeOverlay");
  await invoke("settings:set", { language: "en" });
  await page.waitForTimeout(300);
  const snapshot = await invoke("plugins:list");
  const installed = snapshot.find((plugin) => plugin.id === "example.focus");
  assert.equal(installed?.name, "Focus Studio", "the installed manifest falls back to English");
  assert.match(installed?.description ?? "", /^A focus timer/);

  await invoke("commands:invoke", "focus.start");
  const toastEn = page.locator(".toast", { hasText: "Focus block started" });
  await toastEn.first().waitFor({ timeout: 10_000 });
  assert.match(await toastEn.first().innerText(), /25 minutes/);
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-pw-ui="focus-chip"] [data-role="text"]')
        ?.textContent?.startsWith("Focus") === true,
    undefined,
    { timeout: 10_000 },
  );

  await invoke("commands:invoke", "customize.plugins");
  await manager.locator('[data-scope="installed"]').click();
  const rowEn = manager.locator('[data-plugin="example.focus"]');
  await rowEn.waitFor({ timeout: 20_000 });
  assert.equal((await rowEn.locator(".cu-name-main").innerText()).trim(), "Focus Studio");
  assert.equal(
    await rowEn.locator(".cu-name-alt").count(),
    0,
    "the English locale has no subtitle",
  );
  assert.match(await rowEn.locator(".cu-desc").innerText(), /^A focus timer/);
  const configEn = manager.locator("details.cu-config").first();
  await configEn.locator("summary").click();
  assert.deepEqual(await configEn.locator(".cu-config-label").allInnerTexts(), [
    "Block length",
    "Block label",
    "Start notification",
  ]);
  await page.screenshot({ path: join(evidence, "243-example-focus-settings-en.png") });

  assert.deepEqual(errors, [], `no renderer errors: ${errors.join("\n")}`);
  console.log("ok · example-focus · manifest/nls/settings/i18n in both locales");
} finally {
  await app.close();
}
