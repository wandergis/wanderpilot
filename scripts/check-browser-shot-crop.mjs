import assert from "node:assert/strict";
import { copyFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "browser-shot-crop-data");
await rm(dataDir, { recursive: true, force: true });

// A deliberately tall page with one small centered card: the old full-viewport
// capture was mostly background, which is exactly the case this check guards.
const pageHtml = `<!doctype html><html><head><meta charset="utf-8">
<title>Shot crop probe</title>
<style>
  html, body { margin: 0; background: #0e1013; }
  body { min-width: 1500px; min-height: 100dvh; display: grid; place-items: center; }
  main { width: 520px; height: 320px; box-sizing: border-box; padding: 32px;
    background: #efe9dc; color: #1b1a17; border: 2px solid #1b1a17; }
  h1 { margin: 0 0 12px; font: 600 28px/1.1 Georgia, serif; }
  p { margin: 0; font: 15px/1.6 Georgia, serif; }
</style></head><body><main><h1>Content, not canvas.</h1>
<p>The screenshot should trim the empty page around this card.</p></main></body></html>`;

const server = createServer((_request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(pageHtml);
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const { port } = server.address();
const url = `http://127.0.0.1:${port}/card.html`;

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

const page = await app.firstWindow();
page.on("pageerror", (error) => console.log("[pageerror]", error.message));
page.on("console", (message) => {
  if (message.type() === "error") console.log("[console:error]", message.text());
});

try {
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(1200);
  await page.locator('.panel-tab[data-panel="browser.panel"]').click();
  await page.waitForSelector('[data-pw-ui="browser"]', { timeout: 15_000 });
  await page.fill('[data-pw-ui="browser"] [data-role="address"]', url);
  await page.press('[data-pw-ui="browser"] [data-role="address"]', "Enter");

  let metrics = null;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    metrics = await page.evaluate(async () => {
      const view = document.querySelector("webview");
      if (!view) return null;
      try {
        if (view.clientWidth <= 0 || view.getZoomFactor() >= 1) return null;
        return await view.executeJavaScript(`(() => {
          const main = document.querySelector("main");
          if (!main) return null;
          const rect = main.getBoundingClientRect();
          return {
            zoom: 1,
            innerWidth,
            innerHeight,
            main: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          };
        })()`);
      } catch {
        return null;
      }
    });
    if (metrics) break;
    await page.waitForTimeout(500);
  }
  assert(metrics, "the probe page should report a fit-to-width layout");
  await page.waitForTimeout(500);
  const zoom = await page.evaluate(() => {
    const view = document.querySelector("webview");
    try {
      return view.getZoomFactor();
    } catch {
      return 1;
    }
  });
  console.log("page", { ...metrics, zoom });

  const invoke = (method, ...args) =>
    page.evaluate(
      ([name, values]) => window.workbenchBridge.invoke(name, ...values),
      [method, args],
    );
  const inspect = (path) =>
    app.evaluate(({ nativeImage }, file) => {
      const image = nativeImage.createFromPath(file);
      const size = image.getSize();
      const bitmap = image.toBitmap();
      let sum = 0;
      let samples = 0;
      for (let y = 16; y < Math.min(36, size.height); y += 1) {
        for (let x = 16; x < Math.min(36, size.width); x += 1) {
          const offset = (y * size.width + x) * 4;
          sum += bitmap[offset] + bitmap[offset + 1] + bitmap[offset + 2];
          samples += 1;
        }
      }
      return { size, brightness: sum / Math.max(1, samples) / 3 };
    }, path);

  const contentShot = await invoke("browser:screenshot");
  const content = await inspect(contentShot.path);
  console.log("content shot", contentShot.path, content);
  const expectedWidth = Math.round((metrics.main.width + 48) * zoom * 2);
  const expectedHeight = Math.round((metrics.main.height + 48) * zoom * 2);
  assert(
    Math.abs(content.size.width - expectedWidth) <= 8,
    `content width ${content.size.width} should track the card (${expectedWidth})`,
  );
  assert(
    Math.abs(content.size.height - expectedHeight) <= 8,
    `content height ${content.size.height} should track the card (${expectedHeight})`,
  );
  assert(content.size.height < 400, "the capture must not keep the tall empty viewport");
  assert(content.brightness > 150, "the crop centers on the light card content");
  await copyFile(contentShot.path, join(root, "docs", "evidence", "125-browser-shot-content.png"));

  const viewportShot = await invoke("browser:screenshot", undefined, { mode: "viewport" });
  const viewport = await inspect(viewportShot.path);
  console.log("viewport shot", viewportShot.path, viewport);
  assert(viewport.size.width > 400, "viewport mode keeps the panel width");
  assert(viewport.size.height > 1000, "viewport mode keeps the full panel height");

  console.log(
    "browser shot crop passed · content",
    content.size,
    "viewport",
    viewport.size,
  );
  console.log("[shot] docs/evidence/125-browser-shot-content.png");
} finally {
  await app.close();
  server.close();
}
