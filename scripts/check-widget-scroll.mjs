import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards the two scrolling contracts of generative widgets:
 *
 * - the frame reports its full height even while scrolled, otherwise the card
 *   collapses to the visible slice and cannot be scrolled at all;
 * - streaming follows the bottom only while the reader is at the bottom, so an
 *   upward wheel gesture is never pulled back by the next chunk.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "widget-scroll-data");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });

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

try {
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  void page
    .evaluate(() =>
      window.workbenchBridge.invoke("agent:prompt", {
        text:
          "Call show_widget exactly once. Title: 'Scroll probe'. The widget_code must be a " +
          "fragment: a <style> first, then a single root div with min-height:1600px that stacks " +
          "40 rows of text (Row 01 … Row 40). No external libraries, no title inside the widget.",
      }),
    )
    .catch((error) => console.log("[prompt]", error.message));

  const card = page.locator('[data-testid="widget-card"]').last();
  await card.waitFor({ timeout: 180_000 });

  let stage = 0;
  for (let attempt = 0; attempt < 1200 && stage === 0; attempt += 1) {
    stage = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('[data-testid="widget-card"]')];
      const iframe = cards.at(-1)?.querySelector("iframe");
      if (!iframe || iframe.classList.contains("hidden")) return 0;
      return iframe.getBoundingClientRect().height;
    });
    if (stage === 0) await page.waitForTimeout(50);
  }
  assert(stage >= 179, `streaming stage should not start as a sliver, got ${stage}`);
  const frameTitle = await page.evaluate(() => {
    const cards = document.querySelectorAll('[data-testid="widget-card"]');
    return cards[cards.length - 1]?.querySelector("iframe")?.getAttribute("title") ?? null;
  });
  assert.equal(frameTitle, null, "widget frame must not carry a title tooltip");
  await card.screenshot({ path: join(root, "docs", "evidence", "224-widget-streaming-stage.png") });
  console.log("streaming stage", stage);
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
  await page.waitForTimeout(1500);

  const frame = page.frames().find((entry) => entry !== page.mainFrame());
  assert.ok(frame, "widget frame mounted");
  await frame.waitForFunction(() => Boolean(document.querySelector("#root > div")), undefined, {
    timeout: 30_000,
  });

  const metrics = await frame.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    clientHeight: window.innerHeight,
  }));
  assert(
    metrics.scrollHeight > metrics.clientHeight + 200,
    `widget should overflow internally: ${JSON.stringify(metrics)}`,
  );
  assert(metrics.clientHeight >= 400, `inline frame should stay at the 440px cap, got ${metrics.clientHeight}`);

  const html = await frame.evaluate(() => document.getElementById("root").innerHTML);
  const rerender = (tail) =>
    page.evaluate(
      ([code, extra]) => {
        document
          .querySelector('[data-testid="widget-card"] iframe')
          ?.contentWindow?.postMessage(
            { type: "wander-widget-render", html: code + extra, done: true },
            "*",
          );
      },
      [html, tail],
    );

  await frame.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
  await rerender('<div style="height:60px">stream chunk</div>');
  await page.waitForTimeout(300);
  const topAfter = await frame.evaluate(() => document.documentElement.scrollTop);
  assert(topAfter <= 2, `upward scroll must not be pulled back, got ${topAfter}`);

  await frame.evaluate(() => window.scrollTo(0, 700));
  await page.waitForTimeout(200);
  await card.screenshot({ path: join(root, "docs", "evidence", "223-widget-scroll.png") });

  await frame.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(150);
  await rerender('<div style="height:80px">more content</div>');
  await page.waitForTimeout(400);
  const pinned = await frame.evaluate(() => {
    const view = document.documentElement;
    return view.scrollHeight - view.scrollTop - window.innerHeight;
  });
  assert(pinned <= 2, `bottom pin should follow growth, gap ${pinned}`);

  await page.mouse.move(900, 700);
  await page.mouse.wheel(0, -600);
  const jump = page.locator('[data-testid="jump-latest"]');
  await jump.waitFor({ timeout: 5000 });
  const before = await page.evaluate(
    () => document.querySelector('[data-testid="message-list"]').scrollTop,
  );
  await page.waitForTimeout(200);
  const after = await page.evaluate(
    () => document.querySelector('[data-testid="message-list"]').scrollTop,
  );
  assert(Math.abs(after - before) <= 2, "outer scroll stays where the user left it");
  await jump.click();
  await page.waitForTimeout(600);
  const gap = await page.evaluate(() => {
    const node = document.querySelector('[data-testid="message-list"]');
    return node.scrollHeight - node.scrollTop - node.clientHeight;
  });
  assert(gap <= 2, `jump-to-latest returns to the end: ${gap}`);
  console.log("widget scroll evidence:", join(root, "docs", "evidence", "223-widget-scroll.png"));
} finally {
  await app.close();
}
