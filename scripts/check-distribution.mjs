import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * A shipped build reads like a product: About credits the author, internal
 * builtin plugins / bundled extensions / bundled skills disappear from
 * Customize, and the runtime plumbing (Pi version, gateway, profile paths) is
 * not shown. Development builds keep all of that visible.
 */
const root = resolve(import.meta.dirname, "..");
const evidence = join(root, "docs", "evidence");
await mkdir(evidence, { recursive: true });

async function launch(name, env) {
  const dataDir = join(root, ".workbench", name);
  await rm(dataDir, { recursive: true, force: true });
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n');
  const app = await electron.launch({
    args: [join(root, "apps", "desktop")],
    cwd: root,
    env: {
      ...process.env,
      WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
      WANDERPILOT_CWD: root,
      WANDERPILOT_NATIVE: "off",
      ...env,
    },
  });
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1320, 900));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([methodName, params]) => window.workbenchBridge.invoke(methodName, ...params), [
      method,
      args,
    ]);
  return { app, page, invoke };
}

const shipped = await launch("distribution-shipped", { WANDERPILOT_HIDE_INTERNALS: "1" });
try {
  const { page, invoke } = shipped;
  const settings = await invoke("settings:get");
  assert.deepEqual(settings.distribution, { hideInternals: true, author: "wandergis" });

  const railAvatar = page.locator('[data-pw-ui="author-entry"] button');
  await railAvatar.waitFor({ timeout: 15_000 });
  const railAvatarWidth = await page
    .locator('[data-pw-ui="author-entry"] .au-avatar')
    .evaluate((image) => image.decode().then(() => image.naturalWidth));
  assert.ok(railAvatarWidth > 0, "the rail avatar loads the author image");
  await railAvatar.click();
  await page.locator('[data-pw-ui="settings"] .about-avatar').waitFor({ timeout: 10_000 });
  assert.equal(
    await page.locator('[data-pw-ui="settings"] .set-nav [data-section="about"].active').count(),
    1,
    "the rail avatar opens About directly",
  );

  await invoke("commands:invoke", "settings.open");
  await page.locator('[data-pw-ui="settings"] .set-nav button').first().waitFor({ timeout: 10_000 });
  assert.equal(
    await page.locator('[data-pw-ui="settings"] .set-nav [data-section="runtime"]').count(),
    0,
    "the runtime diagnostics section is internal",
  );
  await page.locator('[data-pw-ui="settings"] .set-nav [data-section="about"]').click();
  const about = page.locator('[data-pw-ui="settings"] .set-content');
  await about.getByText("wandergis", { exact: true }).waitFor({ timeout: 10_000 });
  const logoWidth = await about
    .locator(".about-avatar")
    .evaluate((image) => image.complete && image.naturalWidth);
  assert.ok(logoWidth > 0, "the author logo loads through wander-plugin://");
  const aboutLabels = await about.locator(".set-row dt").allInnerTexts();
  assert.deepEqual(aboutLabels, ["应用"], "About keeps only the app row next to the author card");
  await page.screenshot({ path: join(evidence, "272-about-author.png") });

  await page.locator('[data-pw-ui="settings"] .set-nav [data-section="general"]').click();
  await page.waitForTimeout(250);
  const generalLabels = await page
    .locator('[data-pw-ui="settings"] .set-content .set-row dt')
    .allInnerTexts();
  assert.deepEqual(generalLabels, ["应用版本"], "runtime plumbing is hidden, version stays");

  await invoke("commands:invoke", "customize.plugins");
  const customize = page.locator('[data-pw-ui="customize"]');
  await customize.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(400);
  assert.equal(await customize.locator('[data-plugin^="builtin."]').count(), 0);
  assert.equal(await customize.locator('[data-scope="builtin"]').count(), 0);

  await invoke("commands:invoke", "customize.extensions");
  await page.waitForTimeout(400);
  assert.equal(await customize.locator('[data-extension="subagents"]').count(), 0);
  assert.equal(await customize.locator(".cu-profile").count(), 0);
  await page.screenshot({ path: join(evidence, "273-customize-hidden.png") });

  await invoke("commands:invoke", "customize.skills");
  await page.waitForTimeout(400);
  assert.equal(await customize.getByText("plugin-development", { exact: true }).count(), 0);
  assert.equal(await customize.getByText("workflow-authoring", { exact: true }).count(), 0);

  const status = await page.locator(".statusbar-right").innerText();
  assert.doesNotMatch(status, /Pi \d/, "the Pi version is hidden in the status bar");
} finally {
  await shipped.app.close();
}

const dev = await launch("distribution-dev", {});
try {
  const { page, invoke } = dev;
  const settings = await invoke("settings:get");
  assert.equal(settings.distribution.hideInternals, false);
  await invoke("commands:invoke", "customize.plugins");
  const customize = page.locator('[data-pw-ui="customize"]');
  await customize.locator('[data-plugin^="builtin."]').first().waitFor({ timeout: 20_000 });
  assert.ok((await customize.locator('[data-scope="builtin"]').count()) > 0);
  await invoke("commands:invoke", "customize.extensions");
  await customize.locator('[data-extension="subagents"]').waitFor({ timeout: 20_000 });
  const status = await page.locator(".statusbar-right").innerText();
  assert.match(status, /Pi \d/, "development builds still show the Pi version");
  await invoke("commands:invoke", "settings.open");
  await page.locator('[data-pw-ui="settings"] .set-nav button').first().waitFor({ timeout: 10_000 });
  const about = page.locator('[data-pw-ui="settings"] .set-content');
  assert.equal(
    await page.locator('[data-pw-ui="settings"] .set-nav [data-section="runtime"]').count(),
    1,
    "development builds keep the runtime section",
  );
  await page.locator('[data-pw-ui="settings"] .set-nav [data-section="about"]').click();
  await about.locator(".about-avatar").waitFor({ timeout: 10_000 });
  const aboutLabels = await about.locator(".set-row dt").allInnerTexts();
  assert.deepEqual(
    aboutLabels,
    ["应用", "Pi SDK", "插件 API", "存储"],
    "development builds keep the SDK and storage rows",
  );
  console.log("DISTRIBUTION PASS");
} finally {
  await dev.app.close();
}
