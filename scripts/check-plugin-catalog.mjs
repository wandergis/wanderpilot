import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards the plugin manager: on a Chinese locale the list shows the English
 * manifest name as the primary label with the Chinese name as a subtitle, and
 * an installed registry entry exposes the same enable/disable switch.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "plugin-catalog");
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
  const changes = page.locator('[data-pw-ui="customize"] [data-plugin="builtin.changes"]');
  await changes.waitFor({ timeout: 20_000 });
  assert.equal(
    (await changes.locator(".cu-name-main").innerText()).trim(),
    "Changes",
    "the English manifest name is the primary label",
  );
  assert.equal(
    (await changes.locator(".cu-name-alt").innerText()).trim(),
    "变更",
    "the Chinese name stays as a subtitle",
  );
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(evidence, "239-plugin-names.png") });

  const manager = page.locator('[data-pw-ui="customize"]');
  const market = manager.locator('[data-catalog="example.focus"]');
  await market.waitFor({ timeout: 20_000 });
  if ((await market.locator("[data-catalog-install]").count()) > 0) {
    await market.locator("[data-catalog-install]").click();
  }
  const installedRow = manager.locator('[data-plugin="example.focus"]');
  await installedRow.waitFor({ timeout: 30_000 });
  const toggle = installedRow.locator(".cu-switch");
  await toggle.waitFor({ timeout: 30_000 });
  assert.equal(
    await toggle.getAttribute("aria-checked"),
    "true",
    "an installed registry entry lands in the plugin list with an enabled switch",
  );
  await toggle.click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-plugin="example.focus"] .cu-switch')
        ?.getAttribute("aria-checked") === "false",
    undefined,
    { timeout: 20_000 },
  );
  assert.equal(
    (await invoke("plugins:list")).find((plugin) => plugin.id === "example.focus")?.enabled,
    false,
    "the market switch disables the installed plugin",
  );
  await page.screenshot({ path: join(evidence, "240-plugin-market-toggle.png") });
  await toggle.click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-plugin="example.focus"] .cu-switch')
        ?.getAttribute("aria-checked") === "true",
    undefined,
    { timeout: 20_000 },
  );

  assert.deepEqual(errors, [], `no renderer errors: ${errors.join("\n")}`);
  console.log("ok · plugin catalog · english primary names · market toggle");
} finally {
  await app.close();
}
