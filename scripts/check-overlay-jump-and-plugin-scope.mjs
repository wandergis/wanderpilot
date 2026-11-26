import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards two shell behaviours:
 *
 * - the floating "jump to latest" pill belongs to the chat, so a full-page
 *   overlay (memory, customize…) must hide it instead of letting it float on
 *   top of the page;
 * - the plugin list separates built-in plugins from additionally installed
 *   ones with scope tabs.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "overlay-jump-scope");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });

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

  const jump = page.locator('[data-testid="jump-latest"]');
  const box = await page.locator('[data-testid="message-list"]').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -400);
  await jump.waitFor({ state: "visible", timeout: 10_000 });

  await invoke("commands:invoke", "memory.open");
  await page.waitForSelector('[data-pw-ui="memory"]', { timeout: 20_000 });
  await page.waitForTimeout(300);
  assert.equal(
    await jump.evaluate((node) => getComputedStyle(node).display),
    "none",
    "the jump pill is hidden while a page overlay is open",
  );
  await page.mouse.move(900, 620);
  await page.screenshot({ path: join(evidence, "226-jump-latest-hidden-by-overlay.png") });

  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-pw-ui="memory"]', { state: "detached", timeout: 10_000 });
  assert.notEqual(
    await jump.evaluate((node) => getComputedStyle(node).display),
    "none",
    "the jump pill returns once the overlay closes",
  );

  await invoke("commands:invoke", "customize.open");
  await page.waitForSelector('[data-pw-ui="customize"] .cu-row', { timeout: 20_000 });
  const chips = page.locator('[data-pw-ui="customize"] .cu-toolbar .cu-chip');
  const labels = await chips.allInnerTexts();
  assert.equal(labels.length, 3, `three scope chips render, got ${labels.join(" | ")}`);
  for (const [index, text] of labels.entries()) {
    assert(/^(全部|All) · \d+$|^(内置|Built-in) · \d+$|^(已安装|Installed) · \d+$/.test(text.trim()));
    assert.equal(
      await chips.nth(index).getAttribute("data-scope"),
      ["all", "builtin", "installed"][index],
      `chip ${index} carries its scope`,
    );
  }
  assert.equal(
    await page.locator('[data-pw-ui="customize"] [data-catalog]').count(),
    1,
    "registry entries render inside the plugin list instead of a separate page",
  );
  assert.match(
    await page.locator('[data-pw-ui="customize"] .cu-group').last().innerText(),
    /^(可安装|Available to install) · \d+$/i,
    "uninstalled registry entries keep their own group in the same list",
  );

  const allRows = await page.locator('[data-pw-ui="customize"] .cu-row').count();
  const catalogRows = await page.locator('[data-pw-ui="customize"] [data-catalog]').count();
  await page.locator('[data-pw-ui="customize"] .cu-chip[data-scope="builtin"]').click();
  await page.waitForTimeout(200);
  assert.equal(
    await page.locator('[data-pw-ui="customize"] .cu-row').count(),
    allRows - catalogRows,
    "the built-in scope hides installable registry entries",
  );
  assert.match(
    await page.locator('[data-pw-ui="customize"] .cu-group').first().innerText(),
    /^(内置插件|Built-in plugins) · \d+$/i,
    "the group heading names the active scope",
  );

  await page.locator('[data-pw-ui="customize"] .cu-chip[data-scope="installed"]').click();
  await page.waitForTimeout(200);
  assert.equal(
    await page.locator('[data-pw-ui="customize"] .cu-row').count(),
    0,
    "a fresh profile has no additionally installed plugin",
  );
  assert.match(
    await page.locator('[data-pw-ui="customize"] .cu-empty').innerText(),
    /还没有额外安装的插件|No additional plugins installed yet/,
    "the empty state explains where installed plugins come from",
  );
  await page.screenshot({ path: join(evidence, "227-plugin-scope-installed-empty.png") });

  await page.locator('[data-pw-ui="customize"] .cu-chip[data-scope="all"]').click();
  await page.waitForTimeout(200);
  assert.equal(
    await page.locator('[data-pw-ui="customize"] .cu-row').count(),
    allRows,
    "switching back to all restores the full list",
  );

  await page.locator('[data-pw-ui="customize"] .cu-toolbar [data-action="add"]').click();
  await page.waitForTimeout(200);
  assert.equal(
    await page.locator('[data-pw-ui="customize"] [data-catalog="example.focus"]').count(),
    1,
    "opening the add form keeps the installable entry visible",
  );
  await page.locator('[data-pw-ui="customize"] .cu-toolbar [data-action="add"]').click();
  await page.waitForTimeout(200);
  await page
    .locator('[data-pw-ui="customize"] .cu-body')
    .evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(evidence, "267-plugin-registry-scope.png") });

  assert.deepEqual(errors, [], `no renderer errors: ${errors.join("\n")}`);
  console.log(`ok · jump pill hidden by overlays · ${allRows} built-in plugins · scoped tabs`);
} finally {
  await app.close();
}
