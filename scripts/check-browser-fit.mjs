import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const landing = join(root, "landing");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};
const server = createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname);
    if (path === "/wide.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(
        `<!doctype html><html><head><meta charset="utf-8"><title>Wide fixed layout</title>
<style>html,body{margin:0}main{width:1600px;height:700px;box-sizing:border-box;padding:40px;
background:#eef3f8;font-family:Georgia,serif}</style></head>
<body><main><h1>Fixed-width layout</h1><p>This page cannot reflow; the panel scales it to fit.</p></main></body></html>`,
      );
      return;
    }
    if (path === "/card.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(
        `<!doctype html><html><head><meta charset="utf-8"><title>Responsive card</title>
<style>html,body{margin:0;background:#fbf7ef;color:#241f1a;font-family:Georgia,serif}
main{max-width:640px;margin:0 auto;padding:32px}
h1{font-size:30px;margin:0 0 12px}p{line-height:1.7;margin:0}</style></head>
<body><main><h1>Responsive card</h1><p>This layout reflows into any panel width, so it should stay at 100%.</p></main></body></html>`,
      );
      return;
    }
    const file = join(landing, path === "/" ? "index.html" : path.replace(/^\/+/, ""));
    if (!file.startsWith(landing)) throw new Error("outside root");
    const body = await readFile(file);
    response.writeHead(200, { "content-type": mime[extname(file)] ?? "application/octet-stream" });
    response.end(body);
  } catch {
    response.writeHead(404).end("not found");
  }
});
await new Promise((listening) => server.listen(0, "127.0.0.1", listening));
const pageUrl = `http://127.0.0.1:${server.address().port}/index.html`;

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(join(root, ".workbench", "browser-fit")),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
  },
});

try {
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win?.setSize(1150, 900);
  });
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  page.on("console", (message) => {
    if (message.type() === "error") console.log("[console]", message.text());
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  // 1150 keeps both side panels open; below 1040 the inspector folds.
  await page.locator('.panel-tab[data-panel="browser.panel"]').click();
  await page.waitForSelector('[data-pw-ui="browser"]', { timeout: 15_000 });
  const expand = page.locator('[data-testid="panel-expand"]');
  const barGeometry = await page.evaluate(() => {
    const tabs = document.querySelector(".panel-tabs").getBoundingClientRect();
    const button = document.querySelector('[data-testid="panel-expand"]').getBoundingClientRect();
    const strip = document.querySelector(".panel-tabs");
    return {
      tabsRight: tabs.right,
      buttonLeft: button.left,
      overflow: strip.dataset.overflow,
      scrollWidth: strip.scrollWidth,
      clientWidth: strip.clientWidth,
      scrollLeft: strip.scrollLeft,
      mask: getComputedStyle(strip).maskImage,
    };
  });
  console.log("panel tabs", JSON.stringify(barGeometry));
  assert(
    barGeometry.buttonLeft >= barGeometry.tabsRight - 0.5,
    `the panel action sits outside the scrolling tab strip (${JSON.stringify(barGeometry)})`,
  );
  const bar = await page.locator(".panel-bar").boundingBox();
  await page.screenshot({
    path: join(root, "docs", "evidence", "148-panel-tabs.png"),
    clip: { x: bar.x - 4, y: bar.y - 4, width: bar.width + 8, height: bar.height + 8 },
  });
  console.log("[shot] docs/evidence/148-panel-tabs.png");
  if ((await expand.getAttribute("aria-pressed")) !== "true") await expand.click();
  await page.waitForTimeout(400);
  const expanded = await page.evaluate(() => {
    const workspace = document.querySelector(".workspace").getBoundingClientRect();
    const inspector = document.querySelector(".inspector").getBoundingClientRect();
    return {
      workspace: { x: workspace.x, width: workspace.width },
      inspector: { x: inspector.x, width: inspector.width },
    };
  });
  assert(
    Math.abs(expanded.inspector.x - expanded.workspace.x) <= 1 &&
      Math.abs(expanded.inspector.width - expanded.workspace.width) <= 1,
    "the expanded inspector fills the workspace instead of leaving implicit grid columns",
  );
  const measure = () =>
    page.evaluate(async () => {
      const view = document.querySelector("webview");
      if (!view) return null;
      try {
        const zoom = view.getZoomFactor();
        if (view.clientWidth <= 0) return null;
        const innerWidth = await view.executeJavaScript("window.innerWidth");
        const scrollWidth = await view.executeJavaScript("document.documentElement.scrollWidth");
        return { zoom, width: view.clientWidth, innerWidth, scrollWidth };
      } catch {
        return null;
      }
    });
  const open = async (url) => {
    await page.fill('[data-pw-ui="browser"] [data-role="address"]', url);
    await page.press('[data-pw-ui="browser"] [data-role="address"]', "Enter");
  };

  // The real landing page is responsive: it must render at 100% in the panel.
  await open(pageUrl);
  let value = null;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    value = await measure();
    if (value && value.innerWidth > 0 && value.scrollWidth > 0) break;
    await page.waitForTimeout(300);
  }
  assert(value, "the embedded page reports layout metrics");
  await page.waitForTimeout(900);
  value = await measure();
  console.log("landing", value);
  assert(Math.abs(value.zoom - 1) < 0.01, `landing page stays at 100%, got ${value.zoom}`);
  assert(
    Math.abs(value.innerWidth - value.width) < 16,
    `the landing lays out at the panel width (inner ${value.innerWidth}, panel ${value.width})`,
  );
  assert(
    value.scrollWidth <= value.innerWidth + 2,
    `the landing has no horizontal overflow (${value.scrollWidth} <= ${value.innerWidth})`,
  );
  await page.screenshot({ path: join(root, "docs", "evidence", "browser-fit-width.png") });
  console.log("[shot] docs/evidence/browser-fit-width.png");

  // A simple single-column card also stays at 100%.
  await open(new URL("card.html", pageUrl).toString());
  let card = null;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    card = await measure();
    if (card && card.innerWidth > 0 && card.scrollWidth > 0) break;
    await page.waitForTimeout(300);
  }
  assert(card, "the card page reports layout metrics");
  await page.waitForTimeout(700);
  card = await measure();
  console.log("card", card);
  assert(Math.abs(card.zoom - 1) < 0.01, `card page stays at 100%, got ${card.zoom}`);

  // A fixed-width layout cannot reflow. Fit is opt-in since the panel defaults
  // to 100%, so turn it on and expect just enough scaling to fit.
  await open(new URL("wide.html", pageUrl).toString());
  await page.click('[data-pw-ui="browser"] [data-action="menu"]');
  // The checkable item carries a check glyph; it must not push its label right of the
  // plain items above it.
  const labelLeft = await page.evaluate(() => {
    const scope = document.querySelector('[data-pw-ui="browser"]');
    const left = (selector) => {
      const el = scope.querySelector(selector);
      const text = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
      if (!text) return null;
      const range = document.createRange();
      range.selectNodeContents(text);
      return range.getBoundingClientRect().left;
    };
    return { print: left('[data-action="print"]'), fit: left('[data-action="fit"]') };
  });
  assert(
    labelLeft.print !== null && Math.abs(labelLeft.print - labelLeft.fit) < 1,
    `checkable row aligns with plain rows (${labelLeft.print} vs ${labelLeft.fit})`,
  );
  await page.screenshot({ path: join(root, "docs", "evidence", "163-browser-menu.png") });
  console.log("[shot] docs/evidence/163-browser-menu.png");
  await page.click('[data-pw-ui="browser"] [data-action="fit"]');
  let scaled = null;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    scaled = await measure();
    if (scaled && scaled.zoom < 1) break;
    await page.waitForTimeout(300);
  }
  assert(scaled, "the wide page reports layout metrics");
  await page.waitForTimeout(400);
  scaled = await measure();
  console.log("fixed width", scaled);
  const expected = Math.max(0.25, Math.floor((scaled.width / 1600) * 100) / 100);
  assert(
    Math.abs(scaled.zoom - expected) < 0.02,
    `fixed-width page scales to fit (${scaled.zoom} vs ${expected})`,
  );
  assert(
    scaled.scrollWidth <= scaled.innerWidth + 2,
    `the scaled page has no horizontal overflow (${scaled.scrollWidth} <= ${scaled.innerWidth})`,
  );
  await page.click('[data-pw-ui="browser"] [data-action="menu"]');
  await page.screenshot({ path: join(root, "docs", "evidence", "browser-fit-scaled.png") });
  console.log("[shot] docs/evidence/browser-fit-scaled.png");

  console.log("BROWSER FIT PASS");
} finally {
  await app.close();
  server.close();
}
