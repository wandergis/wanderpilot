import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "layout-settings-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(evidence, { recursive: true });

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

  await invoke("themes:apply", "github-light");
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "github-light",
    undefined,
    { timeout: 10_000 },
  );
  const border = await page.evaluate(
    () => getComputedStyle(document.querySelector(".sidebar")).borderRightColor,
  );
  assert.equal(border, "rgba(31, 35, 40, 0.09)", `github light border ${border}`);

  await invoke("commands:invoke", "settings.theme");
  await page.waitForSelector('[data-pw-ui="settings"] [data-layout="islands"]', {
    timeout: 15_000,
  });
  await page
    .locator('[data-pw-ui="settings"] [data-layout="islands"]')
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(evidence, "70-layout-settings.png") });

  const setLayout = async (key, value) => {
    const button = page.locator(`[data-pw-ui="settings"] [data-layout="${key}"]`);
    await button.waitFor({ timeout: 10_000 });
    if ((await button.getAttribute("aria-checked")) === String(value)) return;
    await button.click();
    await page.waitForFunction(
      ([name, expected]) =>
        document.querySelector(`[data-pw-ui="settings"] [data-layout="${name}"]`)
          ?.getAttribute("aria-checked") === String(expected),
      [key, value],
      { timeout: 10_000 },
    );
  };

  await setLayout("islands", true);
  await invoke("ui:closeOverlay");
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached", timeout: 10_000 });
  await page.waitForFunction(
    () => document.querySelector(".workspace")?.classList.contains("islands"),
    undefined,
    { timeout: 10_000 },
  );
  await page.screenshot({ path: join(evidence, "71-islands-layout.png") });

  await invoke("commands:invoke", "settings.theme");
  await page.waitForSelector('[data-pw-ui="settings"] [data-layout="islands"]', {
    timeout: 15_000,
  });
  await setLayout("railVisible", false);
  await setLayout("sidebarVisible", false);
  await setLayout("inspectorVisible", false);
  await setLayout("statusbarVisible", false);
  await invoke("ui:closeOverlay");
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached", timeout: 10_000 });
  await page.waitForFunction(
    () =>
      !document.querySelector('[data-testid="activity-rail"]') &&
      !document.querySelector(".sidebar") &&
      !document.querySelector(".inspector") &&
      !document.querySelector(".statusbar"),
    undefined,
    { timeout: 10_000 },
  );
  await page.screenshot({ path: join(evidence, "72-layout-panels-hidden.png") });

  const settings = await invoke("settings:get");
  assert.equal(settings.layout.islands, true);
  assert.equal(settings.layout.railVisible, false);
  assert.equal(settings.layout.sidebarVisible, false);
  assert.equal(settings.layout.inspectorVisible, false);
  assert.equal(settings.layout.statusbarVisible, false);

  await invoke("commands:invoke", "settings.theme");
  await page.waitForSelector('[data-pw-ui="settings"] [data-layout="islands"]', {
    timeout: 15_000,
  });
  for (const key of [
    "railVisible",
    "sidebarVisible",
    "inspectorVisible",
    "statusbarVisible",
  ]) {
    await setLayout(key, true);
  }
  await setLayout("islands", false);
  await page.waitForFunction(
    () =>
      Boolean(document.querySelector('[data-testid="activity-rail"]')) &&
      Boolean(document.querySelector(".sidebar")) &&
      Boolean(document.querySelector(".inspector")) &&
      Boolean(document.querySelector(".statusbar")) &&
      !document.querySelector(".workspace")?.classList.contains("islands"),
    undefined,
    { timeout: 10_000 },
  );
  console.log(`layout toggles passed · border ${border}`);
} finally {
  await app.close();
}
