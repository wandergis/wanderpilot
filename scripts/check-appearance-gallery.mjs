import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards the appearance page that reads Ghostty palettes plus the user font
 * override: the gallery must scan on demand, apply an external palette through
 * the real theme registry, and push the chosen family into `--font-ui`.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "appearance-gallery");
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

  await invoke("commands:invoke", "settings.open");
  await page.locator('[data-section="appearance"]').click();
  await page.waitForSelector('[data-pw-ui="settings"] .theme-card', { timeout: 20_000 });
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-pw-ui="settings"] .set-note')].some((node) =>
        /\d+\s*(个|Ghostty)/.test(node.textContent ?? ""),
      ),
    undefined,
    { timeout: 60_000 },
  );

  const note = await page.evaluate(
    () =>
      [...document.querySelectorAll('[data-pw-ui="settings"] .set-note')].find((node) =>
        /\d+\s*(个|Ghostty)/.test(node.textContent ?? ""),
      )?.textContent ?? "",
  );
  const scanned = Number(/(\d+)/.exec(note)?.[1] ?? 0);
  assert(scanned > 100, `the Ghostty catalog is scanned on demand, got ${note}`);
  const lightCards = await page.locator('[data-pw-ui="settings"] .theme-card').count();
  assert(lightCards > 0, "the light tone shows its own themes");

  await page.locator('[data-pw-ui="settings"] [data-tone="dark"]').click();
  await page.waitForTimeout(200);
  const darkCards = await page.locator('[data-pw-ui="settings"] .theme-card').count();
  assert(
    (await page.locator('[data-pw-ui="settings"] [data-tone="dark"].active').count()) === 1,
    "the dark tone is the active tab",
  );
  assert(darkCards > 0, "the dark tone lists themes");

  const search = page.locator('[data-pw-ui="settings"] [data-role="theme-search"]');
  await search.fill("Synthwave");
  await page.waitForTimeout(200);
  const synthwave = page.locator('[data-pw-ui="settings"] .theme-card[title^="Synthwave"]');
  await synthwave.first().waitFor({ timeout: 10_000 });
  await synthwave.first().click();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme?.startsWith("ghostty-") ?? false,
    undefined,
    { timeout: 20_000 },
  );
  const applied = await page.evaluate(() => ({
    id: document.documentElement.dataset.theme,
    canvas: getComputedStyle(document.documentElement).getPropertyValue("--color-canvas").trim(),
  }));
  assert.match(applied.id, /^ghostty-/, "the external palette is the active theme");
  assert.match(applied.canvas, /^(#|rgb)/, "the palette reached the root CSS variables");
  assert.equal(
    await page.locator('[data-pw-ui="settings"] .theme-card.active').count(),
    1,
    "exactly one card carries the selected state",
  );

  const font = page.locator('[data-pw-ui="settings"] [data-role="ui-font"]');
  await font.fill("Avenir Next");
  await page.locator('[data-pw-ui="settings"] [data-role="ui-font-apply"]').click();
  await page.waitForFunction(
    () => document.documentElement.style.getPropertyValue("--font-ui").includes("Avenir Next"),
    undefined,
    { timeout: 10_000 },
  );
  const fontStack = await page.evaluate(() =>
    document.documentElement.style.getPropertyValue("--font-ui"),
  );
  assert(fontStack.includes("PingFang SC"), "CJK fallbacks follow the custom family");
  const stored = await invoke("settings:get");
  assert.equal(stored.uiFont, "Avenir Next", "the family is persisted in settings");

  await page.locator('[data-pw-ui="settings"] [data-role="ui-font"]').click();
  await page.waitForSelector('[data-pw-ui="settings"] [data-role="ui-font-menu"]:not([hidden]) .font-option', {
    timeout: 30_000,
  });
  const uiChoices = await page
    .locator('[data-pw-ui="settings"] [data-role="ui-font-menu"] .font-option')
    .allInnerTexts();
  assert(uiChoices.length > 100, `installed families are offered, got ${uiChoices.length}`);
  await page.screenshot({ path: join(evidence, "233-font-picker.png") });
  await page.keyboard.press("Tab");

  await page.locator('[data-pw-ui="settings"] [data-role="terminal-font"]').click();
  await page.waitForSelector(
    '[data-pw-ui="settings"] [data-role="terminal-font-menu"]:not([hidden]) .font-option',
    { timeout: 30_000 },
  );
  const monoChoices = await page
    .locator('[data-pw-ui="settings"] [data-role="terminal-font-menu"] .font-option')
    .allInnerTexts();
  assert(
    monoChoices.includes("Menlo") || monoChoices.includes("JetBrains Mono"),
    `terminal offers monospace families: ${monoChoices.slice(0, 8).join(" | ")}`,
  );
  await page.keyboard.press("Tab");

  await page.locator('[data-pw-ui="settings"] [data-role="theme-search"]').fill("");
  await page.waitForTimeout(200);
  await page.mouse.move(900, 620);
  await page.screenshot({ path: join(evidence, "231-appearance-gallery.png") });
  await page.locator('[data-pw-ui="settings"] [data-role="terminal-font"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(evidence, "232-appearance-fonts.png") });

  await font.fill("");
  await page.locator('[data-pw-ui="settings"] [data-role="ui-font-reset"]').click();
  await page.waitForFunction(
    () => !document.documentElement.style.getPropertyValue("--font-ui").includes("Avenir Next"),
    undefined,
    { timeout: 10_000 },
  );
  assert.equal((await invoke("settings:get")).uiFont, "", "reset clears the override");

  const terminalFont = page.locator('[data-pw-ui="settings"] [data-role="terminal-font"]');
  await terminalFont.click();
  await terminalFont.fill("Menlo");
  await page
    .locator('[data-pw-ui="settings"] [data-role="terminal-font-menu"] .font-option')
    .filter({ hasText: /^Menlo$/ })
    .first()
    .click();
  await page.waitForFunction(
    async () => (await window.workbenchBridge.invoke("settings:get")).terminal?.fontFamily === "Menlo",
    undefined,
    { timeout: 10_000 },
  );
  assert.equal(
    (await invoke("settings:get")).terminal?.fontFamily,
    "Menlo",
    "an arbitrary monospace family persists",
  );

  await page.locator('[data-pw-ui="settings"] [data-action="close"]').click();
  await page.locator('.panel-tab[data-panel="terminal.panel"]').click();
  await page.waitForSelector('[data-panel-pane="terminal.panel"] .xterm', { timeout: 20_000 });
  const liveFont = await page.evaluate(
    () => getComputedStyle(document.querySelector(".t-term .xterm-rows")).fontFamily,
  );
  assert(liveFont.includes("Menlo"), `the terminal adopted the family: ${liveFont}`);
  assert(
    liveFont.includes("Symbols Nerd Font Mono"),
    `a bare family keeps Nerd Font fallbacks: ${liveFont}`,
  );

  assert.deepEqual(errors, [], `no renderer errors: ${errors.join("\n")}`);
  console.log(
    `ok · appearance gallery · ${scanned} ghostty themes · ${uiChoices.length} fonts · ${monoChoices.length} monospace · custom ui/terminal font`,
  );
} finally {
  await app.close();
}
