import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

/**
 * Settings → Providers is the single provider surface: add/edit/test/remove
 * live in the same page as the default-model picker, so there is no second
 * overlay to keep in sync.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "providers-check-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(evidence, { recursive: true });

const errors = [];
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
  page.on("pageerror", (error) => {
    errors.push(error.stack ?? String(error));
    console.log(`[pageerror] ${error.message}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);

  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await invoke("commands:invoke", "providers.open");
  await page.waitForSelector('[data-pw-ui="settings"] [data-role="model-groups"]', {
    timeout: 15_000,
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(evidence, "56-providers-page.png"), fullPage: true });

  await page.click('[data-pw-ui="settings"] [data-provider-add]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-pe-name]');
  await page.fill('[data-pw-ui="settings"] [data-pe-name]', "Local Gateway");
  await page.waitForFunction(
    () =>
      document.querySelector('[data-pw-ui="settings"] [data-pe-id]')?.value ===
      "local-gateway",
  );
  await page.fill(
    '[data-pw-ui="settings"] [data-pe-baseurl]',
    "http://127.0.0.1:3425/v1",
  );
  await page.fill('[data-pw-ui="settings"] [data-pe-apikey]', "magpie");
  await page.waitForSelector('[data-pw-ui="settings"] [data-suggest="qoder/dfmodel"]', {
    timeout: 20_000,
  });
  await page.click('[data-pw-ui="settings"] [data-suggest="qoder/dfmodel"]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-chip="qoder/dfmodel"]');
  await page.fill('[data-pw-ui="settings"] [data-pe-model-input]', "gpt-4o");
  await page.keyboard.press("Enter");
  await page.waitForSelector('[data-pw-ui="settings"] [data-chip="gpt-4o"] .pe-cap.on', {
    timeout: 5_000,
  });
  await page.locator('[data-pw-ui="settings"] [data-pe-icon-button]').click();
  await page.waitForSelector('[data-pw-ui="settings"] [data-pe-icon-picker]:not([hidden])');
  await page.click('[data-pw-ui="settings"] [data-pe-icon="generic"]');
  await page.screenshot({ path: join(evidence, "57-providers-form.png"), fullPage: true });

  await page.locator('[data-pw-ui="settings"] [data-pe-save]').click();
  await page.waitForSelector('[data-pw-ui="settings"] [data-group="local-gateway"]', {
    timeout: 20_000,
  });
  await page.waitForTimeout(1200);
  const rowMarkup = await page.evaluate(
    () => document.querySelector('[data-group="local-gateway"]')?.innerHTML ?? "",
  );
  assert(rowMarkup.includes("pe-marks"), "saved provider rows mark model capabilities");

  const models = await invoke("agent:models");
  assert(
    models.some(
      (model) => model.provider === "local-gateway" && model.id === "qoder/dfmodel",
    ),
    "the saved provider contributes its models to the live session",
  );
  await page.screenshot({ path: join(evidence, "58-providers-saved.png"), fullPage: true });

  await page.click('[data-pw-ui="settings"] [data-group="local-gateway"] [data-edit-provider]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-pe-form]');
  await page.fill('[data-pw-ui="settings"] [data-pe-apikey]', "magpie-edited");
  await page.click('[data-pw-ui="settings"] [data-token="context"][data-token-value="200000"]');
  assert.equal(
    await page.inputValue('[data-pw-ui="settings"] [data-pe-context]'),
    "200k",
    "preset chips write the unit suffix",
  );
  await page.evaluate(() => {
    document.querySelector('[data-pw-ui="settings"] .pe-permodel').open = true;
  });
  await page.fill(
    '[data-pw-ui="settings"] [data-limit="context"][data-model="qoder/dfmodel"]',
    "512k",
  );
  await page.fill(
    '[data-pw-ui="settings"] [data-limit="output"][data-model="qoder/dfmodel"]',
    "32k",
  );
  await page.screenshot({ path: join(evidence, "61-providers-edit-limits.png"), fullPage: true });
  await page.click('[data-pw-ui="settings"] [data-pe-save]');
  await page.waitForTimeout(1200);

  const listed = await invoke("commands:invoke", "providers.list");
  const edited = listed.data.find((provider) => provider.id === "local-gateway");
  assert.equal(edited.apiKey, "magpie-edited", "editing replaces the stored key");
  const editedModel = edited.models.find((model) => model.id === "qoder/dfmodel");
  assert.equal(editedModel.contextWindow, 512_000, "per-model context override persists");
  assert.equal(editedModel.maxTokens, 32_000, "per-model output override persists");
  const fallbackModel = edited.models.find((model) => model.id === "gpt-4o");
  assert.equal(
    fallbackModel.contextWindow,
    200_000,
    "the provider default fills models without their own context length",
  );

  await page.click('[data-pw-ui="settings"] [data-group="local-gateway"] [data-toggle-provider]');
  await page.waitForTimeout(1200);
  const disabled = await invoke("agent:models");
  assert(
    !disabled.some((model) => model.provider === "local-gateway"),
    "disabling a provider removes its models",
  );
  await page.click('[data-pw-ui="settings"] [data-group="local-gateway"] [data-toggle-provider]');
  await page.waitForTimeout(1200);
  const enabled = await invoke("agent:models");
  assert(
    enabled.some((model) => model.provider === "local-gateway"),
    "re-enabling a provider restores its models",
  );

  await page.click('[data-pw-ui="settings"] [data-group="local-gateway"] [data-remove-provider]');
  await page.click('[data-pw-ui="settings"] [data-group="local-gateway"] [data-remove-provider]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-group="local-gateway"]', {
    state: "detached",
    timeout: 20_000,
  });
  await page.waitForTimeout(1200);
  const removed = await invoke("agent:models");
  assert(
    !removed.some((model) => model.provider === "local-gateway"),
    "removing a provider cleans up its models",
  );
  await page.screenshot({ path: join(evidence, "59-providers-removed.png"), fullPage: true });

  assert.deepEqual(errors, [], `renderer errors: ${errors.join(" | ")}`);
  console.log("providers e2e passed");
} finally {
  await app.close();
}
