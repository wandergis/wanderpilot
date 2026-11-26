import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards the reply-language setting: it must persist independently from the
 * interface language, and `auto` must resolve to whatever the UI uses.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "reply-language");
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
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 860));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);

  let settings = await invoke("settings:get");
  assert.equal(settings.replyLanguage, "auto", "reply language starts on auto");
  assert.equal(
    settings.replyLanguageResolved,
    "zh-CN",
    "auto follows the interface language",
  );

  await invoke("commands:invoke", "settings.open");
  await page.waitForSelector('[data-pw-ui="settings"] [data-role="reply-language"]', {
    timeout: 20_000,
  });
  const autoLabel = await page
    .locator('[data-pw-ui="settings"] [data-role="reply-language"] option[value="auto"]')
    .innerText();
  assert.match(autoLabel, /简体中文/, "auto names the language it resolves to");
  assert.equal(
    await page.locator('[data-pw-ui="settings"] [data-role="language"]').inputValue(),
    "zh-CN",
    "interface language stays its own control",
  );
  await page
    .locator('[data-pw-ui="settings"]')
    .getByText("回复语言", { exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(evidence, "270-reply-language.png") });

  await page
    .locator('[data-pw-ui="settings"] [data-role="reply-language"]')
    .selectOption("en");
  await page.waitForTimeout(300);
  settings = await invoke("settings:get");
  assert.equal(settings.replyLanguage, "en", "the reply language persists on its own");
  assert.equal(settings.language, "zh-CN", "picking a reply language leaves the UI language");
  assert.equal(settings.replyLanguageResolved, "en");

  await invoke("settings:set", { language: "en" });
  settings = await invoke("settings:get");
  assert.equal(settings.replyLanguage, "en", "changing the UI language keeps an explicit reply language");

  await invoke("settings:set", { replyLanguage: "auto" });
  await invoke("settings:set", { language: "zh-CN" });
  settings = await invoke("settings:get");
  assert.equal(settings.replyLanguage, "auto");
  assert.equal(
    settings.replyLanguageResolved,
    "zh-CN",
    "auto re-resolves after the interface language changes",
  );

  // The open settings page must repaint the `auto` option against the new
  // interface locale instead of keeping the previous snapshot's label.
  await page
    .locator('[data-pw-ui="settings"] [data-role="language"]')
    .selectOption("en");
  await page.waitForFunction(
    () => {
      const option = document.querySelector(
        '[data-pw-ui="settings"] [data-role="reply-language"] option[value="auto"]',
      );
      return /Follow interface language · English/.test(option?.textContent ?? "");
    },
    undefined,
    { timeout: 5_000 },
  );
  settings = await invoke("settings:get");
  assert.equal(settings.language, "en");
  assert.equal(settings.replyLanguage, "auto", "switching the UI language keeps auto");
  assert.equal(settings.replyLanguageResolved, "en", "auto follows the new UI language");
  await page.screenshot({ path: join(evidence, "300-reply-language-follows-ui.png") });
  console.log("REPLY LANGUAGE PASS", settings.replyLanguageResolved);
} finally {
  await app.close();
}
