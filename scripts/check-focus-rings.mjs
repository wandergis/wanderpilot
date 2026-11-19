import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

/**
 * Plugin inputs used to stack the shell's 2px outside outline on top of their
 * own accent border. Inside scroll containers (per-model limits especially)
 * that outside ring was clipped, so the page now owns the focus treatment.
 * This run asserts the shell outline is gone and the accent state is visible.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "focus-rings");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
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
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const accent = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.color = "var(--color-accent)";
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  });

  await invoke("commands:invoke", "providers.open");
  await page.waitForSelector('[data-pw-ui="settings"] [data-provider-add]', {
    timeout: 15_000,
  });
  await page.click('[data-pw-ui="settings"] [data-provider-add]');
  await page.waitForSelector('[data-pw-ui="settings"] [data-pe-name]');
  await page.fill('[data-pw-ui="settings"] [data-pe-name]', "Focus Rings");
  await page.fill('[data-pw-ui="settings"] [data-pe-baseurl]', "http://127.0.0.1:3425/v1");
  await page.fill('[data-pw-ui="settings"] [data-pe-apikey]', "magpie");
  await page.fill('[data-pw-ui="settings"] [data-pe-model-input]', "qwen3.8-max");
  await page.keyboard.press("Enter");
  await page.waitForSelector('[data-pw-ui="settings"] [data-chip="qwen3.8-max"]');
  await page.evaluate(() => {
    document.querySelector('[data-pw-ui="settings"] .pe-permodel').open = true;
  });
  const limit = page.locator('[data-pw-ui="settings"] [data-limit="output"]');
  await limit.focus();
  const limitStyle = await limit.evaluate((element) => {
    const style = getComputedStyle(element);
    return { outline: style.outlineStyle, border: style.borderTopColor };
  });
  assert.equal(limitStyle.outline, "none", "the shell outline is not drawn inside plugin pages");
  assert.equal(limitStyle.border, accent, "per-model limits keep the accent focus border");
  const limits = page.locator('[data-pw-ui="settings"] .pe-permodel');
  await limits.scrollIntoViewIfNeeded();
  await limits.screenshot({ path: join(evidence, "301-input-focus.png") });

  await invoke("commands:invoke", "settings.theme");
  await page.waitForSelector('[data-pw-ui="settings"] .theme-search input', {
    timeout: 10_000,
  });
  await page.locator('[data-pw-ui="settings"] .theme-search input').focus();
  const searchStyle = await page.evaluate(() => {
    const wrapper = document.querySelector('[data-pw-ui="settings"] .theme-search');
    const input = wrapper.querySelector("input");
    return {
      wrapper: getComputedStyle(wrapper).borderTopColor,
      outline: getComputedStyle(input).outlineStyle,
    };
  });
  assert.equal(searchStyle.outline, "none");
  assert.equal(searchStyle.wrapper, accent, "borderless search inputs light up their wrapper");
  await page.locator('[data-pw-ui="settings"] .theme-search').screenshot({
    path: join(evidence, "302-search-focus.png"),
  });

  await invoke("commands:invoke", "palette.open");
  await page.waitForSelector('[data-pw-ui="palette"] input', { timeout: 10_000 });
  await page.locator('[data-pw-ui="palette"] input').focus();
  const paletteStyle = await page.evaluate(() => {
    const row = document.querySelector('[data-pw-ui="palette"] .p-input-row');
    const input = row.querySelector("input");
    return {
      bottom: getComputedStyle(row).borderBottomColor,
      outline: getComputedStyle(input).outlineStyle,
    };
  });
  assert.equal(paletteStyle.outline, "none");
  assert.equal(paletteStyle.bottom, accent, "the command palette marks focus on its input row");
  console.log("FOCUS RINGS PASS", accent);
} finally {
  await app.close();
}
