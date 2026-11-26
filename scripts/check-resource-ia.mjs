import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "resource-ia-data");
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

  await invoke("commands:invoke", "settings.open");
  await page.waitForSelector('[data-pw-ui="settings"]', { timeout: 15_000 });
  await page.waitForTimeout(300);

  const generalLabels = await page
    .locator('[data-pw-ui="settings"] .set-row dt')
    .allInnerTexts();
  for (const label of ["Workspace", "Session file", "Active model", "Pi resources"]) {
    assert(
      !generalLabels.some((entry) => entry.trim() === label),
      `General no longer shows the session/project row "${label}"`,
    );
  }
  await page.screenshot({ path: join(evidence, "166-settings-general-app-scope.png") });

  await page.click('[data-pw-ui="settings"] [data-section="tools"]');
  await page.waitForTimeout(250);
  const toolsText = await page.locator('[data-pw-ui="settings"] [data-role="content"]').innerText();
  assert(!toolsText.includes("App profile resources"), "Tools no longer duplicates profile resources");
  assert(toolsText.includes("AGENT TOOLS"), "Tools still lists the live agent tools");
  await page.screenshot({ path: join(evidence, "167-settings-tools-only.png") });

  await page.keyboard.press("Escape");
  await invoke("commands:invoke", "customize.extensions");
  await page.waitForSelector('[data-pw-ui="customize"] .cu-profile', { timeout: 20_000 });
  await page.waitForTimeout(300);

  const customizeText = await page.locator('[data-pw-ui="customize"]').innerText();
  assert(!/customize\.extensions\.[a-zA-Z]/.test(customizeText), "no raw i18n keys leak");
  assert(
    /pi profile resources/i.test(customizeText),
    "Extensions owns the profile resource inventory",
  );

  const packageGroup = page
    .locator(".cu-profile-group")
    .filter({ hasText: "Package roots" });
  const localGroup = page
    .locator(".cu-profile-group")
    .filter({ hasText: "Local extension files" });
  const packageCount = Number((await packageGroup.locator(".cu-profile-count").innerText()).trim());
  const localCount = Number((await localGroup.locator(".cu-profile-count").innerText()).trim());
  assert(packageCount >= 6, `bundled/user Pi packages are listed (${packageCount})`);
  assert.equal(
    localCount,
    0,
    "the isolated app profile has no local extension files; installed packages are not miscounted",
  );
  assert.equal(
    await packageGroup.evaluate((element) => element.open),
    false,
    "profile resource groups start collapsed",
  );
  await page.screenshot({ path: join(evidence, "168-customize-extensions-profile.png") });
  await packageGroup.locator("summary").click();
  await page.waitForTimeout(150);
  assert.equal(
    await packageGroup.evaluate((element) => element.open),
    true,
    "a collapsed group expands on demand",
  );
  assert(
    (await packageGroup.innerText()).includes("node_modules"),
    "package roots show the actual resolved directories",
  );

  assert.deepEqual(errors, [], `renderer errors: ${errors.join(" | ")}`);
  console.log(
    `resource IA passed · packages=${packageCount} localExtensions=${localCount}`,
  );
} finally {
  await app.close();
}
