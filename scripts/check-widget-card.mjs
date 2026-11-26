import assert from "node:assert/strict";
import { access, mkdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "widget-card-data");
const evidence = join(root, "docs", "evidence");
const exportPath = join(root, ".workbench", "widget-card-export.html");

await rm(dataDir, { recursive: true, force: true });
await rm(exportPath, { force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});

const page = await app.firstWindow();
page.on("pageerror", (error) => console.log("[pageerror]", error.message));
page.on("console", (message) => {
  if (message.type() === "error") console.log("[console:error]", message.text());
});
const invoke = (method, ...args) =>
  page.evaluate(
    ([name, values]) => window.workbenchBridge.invoke(name, ...values),
    [method, args],
  );

try {
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const prompt = invoke("agent:prompt", {
    text:
      "Call show_widget exactly once. Title: 'Build health card'. " +
      "The widget_code must be a fragment with <style> first, then one root div whose CSS " +
      "min-height is 1200px: a compact health card at the top and intentionally tall blank " +
      "space below it. Use hand-written SVG only, no external libraries, and do not repeat " +
      "the title inside the widget.",
  });
  void prompt.catch((error) => console.log("[prompt]", error.message));

  const card = page.locator('[data-testid="widget-card"]').last();
  await card.waitFor({ timeout: 180_000 });
  await page.waitForFunction(
    () => {
      const cards = document.querySelectorAll('[data-testid="widget-card"]');
      const last = cards[cards.length - 1];
      const meta = last?.querySelector(".widget-meta")?.textContent ?? "";
      return meta && meta !== "Streaming";
    },
    undefined,
    { timeout: 180_000 },
  );
  await page.waitForTimeout(2500);

  const frame = page.frames().find((entry) => entry !== page.mainFrame());
  assert.ok(frame, "the widget iframe is mounted");
  const iframeHeight = await card
    .locator("iframe")
    .evaluate((node) => node.getBoundingClientRect().height);
  const cardWidth = await card.evaluate((node) => node.getBoundingClientRect().width);
  assert(cardWidth <= 760.5, `inline card stays within its preview width, got ${cardWidth}`);
  assert(iframeHeight <= 440.5, `inline frame is capped, got ${iframeHeight}`);
  assert(iframeHeight < 320, `declared empty height is trimmed, got ${iframeHeight}`);
  await card.screenshot({ path: join(evidence, "171-widget-compact.png") });

  await card.hover();
  await card.locator('[data-testid="widget-maximize"]').click();
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="widget-card"]')?.classList.contains("maximized"),
  );
  await page.waitForTimeout(500);
  const maximized = await card.boundingBox();
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  assert(maximized, "maximized widget has a box");
  assert(maximized.width > viewport.width * 0.8, "maximized widget fills the window width");
  assert(maximized.height > viewport.height * 0.8, "maximized widget fills the window height");
  assert(maximized.y >= 46, `maximized widget clears the titlebar, got y=${maximized.y}`);
  const titlebarCovered = await page.evaluate(() =>
    Boolean(
      document
        .elementFromPoint(30, 20)
        ?.closest('[data-testid="widget-card"], [data-testid="widget-backdrop"]'),
    ),
  );
  assert.equal(titlebarCovered, false, "maximized widget leaves the traffic-light strip uncovered");
  await page.screenshot({ path: join(evidence, "172-widget-maximized.png") });

  await card.locator('[data-testid="widget-screenshot"]').click();
  await page.waitForTimeout(500);
  const copiedImage = await app.evaluate(({ clipboard }) => {
    const image = clipboard.readImage();
    const size = image.getSize();
    return { empty: image.isEmpty(), width: size.width, height: size.height };
  });
  assert.equal(copiedImage.empty, false, "widget screenshot reached the clipboard");
  assert(
    copiedImage.width > 200 && copiedImage.height > 200,
    "copied screenshot has pixels",
  );

  await app.evaluate(
    ({ dialog }, target) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    },
    exportPath,
  );
  await card.locator('[data-testid="widget-export"]').click();
  const exportDeadline = Date.now() + 5000;
  while (Date.now() < exportDeadline) {
    try {
      await access(exportPath);
      break;
    } catch {
      await new Promise((resolveWait) => setTimeout(resolveWait, 50));
    }
  }
  const source = await readFile(exportPath, "utf8");
  assert(source.startsWith("<!doctype html>"), "exported source is a standalone HTML document");
  assert(source.includes("<title>Build health card</title>"), "title survives export");
  assert(source.includes("--color-text:"), "active theme tokens are materialized");

  await card.locator('[data-testid="widget-maximize"]').click();
  await page.waitForTimeout(300);
  const restored = await card
    .locator("iframe")
    .evaluate((node) => node.getBoundingClientRect().height);
  assert(restored <= 440.5, `restored frame returns to the inline cap, got ${restored}`);

  // Grow the frame past the inline cap and verify wheel input scrolls the
  // widget itself instead of the conversation behind it.
  await card.scrollIntoViewIfNeeded();
  await frame.evaluate(() => {
    const root = document.getElementById("root");
    const doc = document.createElement("div");
    doc.style.cssText = "padding:0 24px;font:14px/1.7 sans-serif";
    doc.innerHTML = Array.from(
      { length: 24 },
      (_, index) => `<p>Paragraph ${index + 1}: inline widget scroll regression content.</p>`,
    ).join("");
    root.replaceChildren(doc);
  });
  await page.waitForFunction(
    () =>
      (document.querySelector('[data-testid="widget-card"] iframe')?.getBoundingClientRect()
        .height ?? 0) > 400,
    undefined,
    { timeout: 10_000 },
  );
  const frameBox = await card.locator("iframe").boundingBox();
  const viewportBox = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const chatTop = () =>
    page.evaluate(() => document.querySelector(".conversation-scroll")?.scrollTop ?? 0);
  const frameTop = () =>
    frame.evaluate(() =>
      Math.max(document.documentElement.scrollTop, document.body.scrollTop),
    );
  await page.mouse.move(
    frameBox.x + frameBox.width / 2,
    Math.min(frameBox.y + 120, viewportBox.height - 40),
  );
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(400);
  const scrolled = await frameTop();
  assert(scrolled > 40, `tall widget scrolls inside its frame, got ${scrolled}`);
  const chatBeforeFurtherScroll = await chatTop();
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(400);
  assert((await frameTop()) > scrolled, "further wheel keeps scrolling the widget frame");
  assert.equal(
    await chatTop(),
    chatBeforeFurtherScroll,
    "in-range widget scroll does not move the conversation",
  );

  await invoke("agent:prompt", {
    text:
      "Call show_widget exactly once. Title: 'Small centered card'. widget_code must be " +
      "a fragment whose only top-level element is <div style=\"width:320px;height:120px;" +
      "border:1px solid #d0d7de;border-radius:12px;display:flex;align-items:center;" +
      "justify-content:center\">Centered</div>. Do not add a full-width wrapper.",
  });
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="widget-card"]').length >= 2,
    undefined,
    { timeout: 180_000 },
  );
  await page.waitForFunction(
    () => {
      const cards = document.querySelectorAll('[data-testid="widget-card"]');
      const meta = cards[cards.length - 1]?.querySelector(".widget-meta")?.textContent ?? "";
      return meta && meta !== "Streaming";
    },
    undefined,
    { timeout: 180_000 },
  );
  await page.waitForTimeout(700);
  const smallCard = page.locator('[data-testid="widget-card"]').last();
  const smallFrame = smallCard.frameLocator("iframe");
  await smallFrame.locator("#root > *").first().waitFor({ timeout: 15_000 });
  const small = await smallFrame.locator("#root").evaluate((node) => {
    const child = node.firstElementChild;
    const rect = child?.getBoundingClientRect();
    return rect
      ? {
          left: rect.left,
          right: rect.right,
          width: rect.width,
          viewport: document.documentElement.clientWidth,
        }
      : undefined;
  });
  assert(small, "the small widget has a rendered root");
  assert(small.width < small.viewport - 100, "small widget is narrower than the preview");
  assert(
    Math.abs(small.left - (small.viewport - small.right)) < 4,
    `small widget is centered: ${JSON.stringify(small)}`,
  );
  await smallCard.screenshot({ path: join(evidence, "173-widget-small-centered.png") });

  console.log(
    `widget card check passed · inline ${Math.round(iframeHeight)}px · card ${Math.round(cardWidth)}px · scroll ${Math.round(scrolled)}px · clipboard ${copiedImage.width}x${copiedImage.height} · export ${source.length} chars · small centered ${Math.round(small.left)}px`,
  );
} finally {
  await app.close();
}
