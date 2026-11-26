import assert from "node:assert/strict";
import { appendFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const evidence = join(root, "docs", "evidence");
await mkdir(evidence, { recursive: true });

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(join(root, ".workbench", "tooltip-data")),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
  },
});

const luminance = (rgb) => {
  const [r, g, b] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1240, 820);
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(900);

  const handle = await page.evaluateHandle(() =>
    [...document.querySelectorAll("[title]")].find((node) => {
      const rect = node.getBoundingClientRect();
      return node instanceof HTMLElement && rect.width > 0 && rect.height > 0;
    }),
  );
  const target = handle.asElement();
  assert(target, "a titled control exists in the shell");
  const title = (await target.getAttribute("title"))?.trim() ?? "";
  assert(title.length > 0, "the sampled control carries a title");

  const box = await target.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(520);

  const shown = await page.evaluate(() => {
    const bubble = document.querySelector(".app-tooltip");
    if (!bubble) return null;
    const rect = bubble.getBoundingClientRect();
    return {
      visible: bubble.classList.contains("visible") && !bubble.hidden,
      text: bubble.textContent,
      bg: getComputedStyle(bubble).backgroundColor,
      fg: getComputedStyle(bubble).color,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
  });
  assert(shown?.visible, "hovering a titled control shows the app bubble");
  assert.equal(shown.text, title, "the bubble mirrors the title text");
  assert(
    shown.rect.left >= 0 &&
      shown.rect.top >= 0 &&
      shown.rect.right <= shown.viewport.width &&
      shown.rect.bottom <= shown.viewport.height,
    `bubble stays inside the window: ${JSON.stringify(shown.rect)}`,
  );
  assert(luminance(shown.bg) < 0.3, `light theme bubble is dark: ${shown.bg}`);
  assert(luminance(shown.fg) > 0.7, `light theme bubble text is light: ${shown.fg}`);
  await page.screenshot({ path: join(evidence, "157-tooltip.png") });

  await page.mouse.move(4, 700);
  await page.waitForTimeout(220);
  const restored = await page.evaluate(
    () => document.querySelector(".app-tooltip")?.classList.contains("visible") ?? false,
  );
  assert.equal(restored, false, "the bubble hides once the pointer leaves");
  assert.equal(await target.getAttribute("title"), title, "the title attribute is restored");

  await page.evaluate(() => window.workbenchBridge.invoke("themes:apply", "github-dark"));
  await page.waitForFunction(
    () => document.documentElement.dataset.appearance === "dark",
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(500);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(520);
  const dark = await page.evaluate(() => {
    const bubble = document.querySelector(".app-tooltip");
    if (!bubble || !bubble.classList.contains("visible")) return null;
    const style = getComputedStyle(bubble);
    return { bg: style.backgroundColor, fg: style.color, border: style.borderTopColor };
  });
  assert(dark, "the bubble still works on a dark theme");
  assert(luminance(dark.bg) < 0.4, `dark theme bubble stays dark: ${dark.bg}`);
  assert(luminance(dark.fg) > 0.6, `dark theme bubble text stays readable: ${dark.fg}`);
  await page.screenshot({ path: join(evidence, "158-tooltip-dark.png") });

  // Visible text needs no bubble; only bare icons (and clipped text) keep a title.
  const quiet = await page.evaluate(() => {
    const text = (selector) =>
      document.querySelector(selector)?.innerText.trim().slice(0, 40) ?? "";
    return {
      modelTitle: document.querySelector('[data-testid="model-button"]')?.getAttribute("title") ?? "",
      modelText: text('[data-testid="model-button"]'),
      themeTitle: document.querySelector('[data-pw-ui="theme-switcher"] .t-btn')?.getAttribute("title") ?? "",
      themeText: text('[data-pw-ui="theme-switcher"] .t-btn'),
      sectionTitle: document.querySelector('[data-pw-ui="overview"] .ov-head')?.getAttribute("title") ?? "",
      sectionText: text('[data-pw-ui="overview"] .ov-head'),
      tileTitle: [...document.querySelectorAll('[data-pw-ui="overview"] .ov-metric')].map(
        (node) => node.getAttribute("title") ?? "",
      ),
      brokenTitle: [...document.querySelectorAll('[data-pw-ui="overview"] [title]')].filter(
        (node) => node.getAttribute("title") === "undefined",
      ).length,
      iconTip: document.querySelector('[data-testid="attach-button"]')?.getAttribute("title") ?? "",
    };
  });
  assert(quiet.modelText.length > 0, "the model chip shows its name");
  assert.equal(quiet.modelTitle, "", "the model chip does not repeat its name in a bubble");
  assert(quiet.themeText.length > 0, "the theme chip shows the active theme");
  assert.equal(quiet.themeTitle, "", "the theme chip does not repeat its name in a bubble");
  assert(quiet.sectionText.length > 0, "overview section headers show their label");
  assert.equal(quiet.sectionTitle, "", "overview section headers carry no redundant bubble");
  assert(quiet.tileTitle.every((title) => title === ""), "overview metric tiles carry no bubble");
  assert.equal(quiet.brokenTitle, 0, "no control ends up with a literal undefined title");
  assert(quiet.iconTip.length > 0, "bare icon buttons still explain themselves");

  await page.evaluate(() => window.workbenchBridge.invoke("themes:apply", "github-light"));
  await page.waitForFunction(
    () => document.documentElement.dataset.appearance === "light",
    undefined,
    { timeout: 10_000 },
  );
  const modelChip = page.locator('[data-testid="model-button"]');
  const chipBox = await modelChip.boundingBox();
  await page.mouse.move(chipBox.x + chipBox.width / 2, chipBox.y + chipBox.height / 2);
  await page.waitForTimeout(520);
  await page.screenshot({ path: join(evidence, "159-tooltip-model.png") });

  const sectionHead = page.locator('[data-pw-ui="overview"] .ov-head').first();
  if ((await sectionHead.count()) > 0) {
    const headBox = await sectionHead.boundingBox();
    await page.mouse.move(headBox.x + 24, headBox.y + headBox.height / 2);
    await page.waitForTimeout(520);
    const leaked = await page.evaluate(
      () => document.querySelector(".app-tooltip")?.classList.contains("visible") ?? false,
    );
    assert.equal(leaked, false, "a labelled overview section header stays bubble-free");
    await page.screenshot({ path: join(evidence, "259-tooltip-quiet.png") });
  }

  await appendFile(
    join(evidence, "checks.txt"),
    `\n[tooltip] ${new Date().toISOString()} light=${shown.bg}/${shown.fg} dark=${dark.bg}/${dark.fg} text="${title}" quiet=model "${quiet.modelText}" theme "${quiet.themeText}" section "${quiet.sectionText}" icon "${quiet.iconTip}"\n`,
  );
  console.log(
    `TOOLTIPS PASS · light ${shown.bg} / ${shown.fg} · dark ${dark.bg} / ${dark.fg}`,
  );
} finally {
  await app.close();
}
