import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards the status-bar theme switcher: it must list the lazily scanned Ghostty
 * catalog, filter it from the search box, apply external palettes through the
 * real registry, and keep the settings appearance page (selected card + live
 * preview) in sync when a theme is picked outside settings.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "theme-switcher");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), '{"language":"en"}\n');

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

  // Settings are open: the status bar stays visible, so the switcher must be
  // able to re-theme the window and update the appearance page in place.
  await invoke("commands:invoke", "settings.open");
  await page.locator('[data-section="appearance"]').click();
  await page.waitForSelector('[data-role="theme-live"]', { timeout: 20_000 });
  const beforeTheme = await page.getAttribute('[data-role="theme-live"]', "data-theme-id");
  assert(beforeTheme, "the appearance page paints a live preview");

  await page.locator('[data-pw-ui="theme-switcher"] .t-btn').click();
  await page.waitForSelector('[data-pw-ui="theme-switcher"] .t-option', { timeout: 20_000 });
  await page.locator('[data-pw-ui="theme-switcher"] [data-role="theme-search"]').fill("Paper");
  const paper = page.locator('[data-pw-ui="theme-switcher"] .t-option[title^="Paper"]').first();
  await paper.waitFor({ timeout: 10_000 });
  await paper.click();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "paper-ink",
    undefined,
    { timeout: 20_000 },
  );
  await page.waitForFunction(
    (id) => document.querySelector('[data-role="theme-live"]')?.dataset.themeId === id,
    "paper-ink",
    { timeout: 10_000 },
  );
  assert.equal(
    await page.locator('[data-pw-ui="settings"] .theme-card.active').count(),
    1,
    "the appearance page keeps exactly one selected card",
  );
  assert.match(
    await page.locator('[data-pw-ui="settings"] .theme-card.active').getAttribute("data-theme"),
    /^paper-ink$/,
    "picking a theme from the status bar updates the appearance page",
  );

  // Ghostty palettes are scanned on demand and stay switchable from the menu.
  await page.locator('[data-pw-ui="theme-switcher"] .t-btn').click();
  const ghosttyOption = page.locator('[data-pw-ui="theme-switcher"] .t-option[data-source="ghostty"]').first();
  await ghosttyOption.waitFor({ timeout: 60_000 });
  const groups = await page
    .locator('[data-pw-ui="theme-switcher"] .t-group')
    .allInnerTexts();
  assert(
    groups.some((label) => label.toLowerCase() === "ghostty"),
    `the menu groups the scanned catalog: ${groups.join(", ")}`,
  );

  await page.locator('[data-pw-ui="theme-switcher"] [data-role="theme-search"]').fill("Synthwave");
  const synthwave = page.locator('[data-pw-ui="theme-switcher"] .t-option[title^="Synthwave"]').first();
  await synthwave.waitFor({ timeout: 10_000 });
  await page.screenshot({ path: join(evidence, "237-theme-switcher.png") });
  await synthwave.click();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme?.startsWith("ghostty-") ?? false,
    undefined,
    { timeout: 20_000 },
  );
  const applied = await page.evaluate(() => ({
    id: document.documentElement.dataset.theme,
    canvas: getComputedStyle(document.documentElement).getPropertyValue("--color-canvas").trim(),
  }));
  assert.match(applied.id, /^ghostty-/, "an external palette is now active");
  assert.match(applied.canvas, /^(#|rgb)/, "the palette reached the root CSS variables");
  assert.equal(
    await page.locator('[data-pw-ui="theme-switcher"] .t-menu').count(),
    0,
    "the menu closes after applying",
  );
  await page.waitForFunction(
    (id) => document.querySelector('[data-role="theme-live"]')?.dataset.themeId === id,
    applied.id,
    { timeout: 10_000 },
  );
  assert.equal(
    await page.locator('[data-pw-ui="settings"] .theme-card.active').getAttribute("data-theme"),
    applied.id,
    "the appearance selection follows the external palette",
  );

  // ANSI color 0 used to become `codeBg`, so light palettes painted black card
  // bodies. Every card in the light gallery must now read as a light surface.
  await page.locator('[data-pw-ui="theme-switcher"] .t-btn').click();
  await page.locator('[data-pw-ui="theme-switcher"] [data-role="theme-search"]').fill("Alabaster");
  const alabaster = page
    .locator('[data-pw-ui="theme-switcher"] .t-option[title^="Alabaster"]')
    .first();
  await alabaster.waitFor({ timeout: 20_000 });
  await alabaster.click();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "ghostty-alabaster",
    undefined,
    { timeout: 20_000 },
  );
  await page.locator('[data-pw-ui="settings"] [data-tone="light"].active').waitFor({
    timeout: 10_000,
  });
  await page.waitForTimeout(250);
  const cards = await page.evaluate(() => {
    const channels = (value) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const luminance = (value) => {
      const [r = 0, g = 0, b = 0] = channels(value);
      return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    };
    return [...document.querySelectorAll('[data-pw-ui="settings"] .theme-card')].map((card) => {
      const style = getComputedStyle(card);
      return {
        id: card.dataset.theme,
        background: luminance(style.backgroundColor),
        text: luminance(style.color),
      };
    });
  });
  assert(cards.length > 0, "the light gallery lists themes");
  const darkBodies = cards.filter((card) => card.background < 0.5);
  assert.equal(
    darkBodies.length,
    0,
    `light tone cards must not fall back to a dark body: ${darkBodies.map((card) => card.id).join(", ")}`,
  );
  const unreadable = cards.filter((card) => Math.abs(card.text - card.background) < 0.15);
  assert.equal(
    unreadable.length,
    0,
    `theme captions must stay readable: ${unreadable.map((card) => card.id).join(", ")}`,
  );
  await page.screenshot({ path: join(evidence, "238-theme-light-cards.png") });

  assert.deepEqual(errors, [], `no renderer errors: ${errors.join("\n")}`);
  console.log(`ok · theme switcher · ${applied.id} · live preview synced`);
} finally {
  await app.close();
}
