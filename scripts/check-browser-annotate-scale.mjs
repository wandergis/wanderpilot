import { createServer } from "node:http";
import { rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

// The picker is drawn inside the zoomed page. Before the inverse-scale fix a
// narrow inspector shrank the comment capsule and its input along with the
// page, so this run measures on-screen pixels at two very different zoom
// factors and expects the picker to stay the same size.

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "annotate-scale-data");
await rm(dataDir, { recursive: true, force: true });

const pageHtml = `<!doctype html><html><head><meta charset="utf-8"><title>Annotate scale probe</title>
<style>body{font-family:Georgia,serif;margin:0;padding:48px;background:#fbf7ef;color:#241f1a}
main{width:1500px}
h1{font-size:42px;margin:0 0 18px}p{max-width:38ch;line-height:1.7}
button{margin-top:18px;padding:10px 16px;border-radius:8px;border:1px solid #241f1a;background:#fff}</style>
</head><body><main><h1 id="hero">A quieter workbench</h1>
<p class="lead">Choose a card. The paper, the plate and the ink change with it.</p>
<button type="button" id="cta">Start a session</button></main></body></html>`;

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

const invoke = (method, ...args) =>
  page.evaluate(
    ([name, values]) => window.workbenchBridge.invoke(name, ...values),
    [method, args],
  );

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const probe = async () => {
  const zoomLabel = await page.locator('[data-role="zoom-value"]').textContent();
  const reported = Number(String(zoomLabel).replace("%", "")) / 100;
  const hostWidth = await page.evaluate(() => {
    const view = document.querySelector('[data-pw-ui="browser"] webview');
    return view?.getBoundingClientRect().width ?? 0;
  });
  const guest = await invoke(
    "browser:evaluate",
    `(() => {
      const card = document.querySelector('[data-wander-card]');
      const input = card?.querySelector('input');
      const rect = card?.getBoundingClientRect();
      const inputRect = input?.getBoundingClientRect();
      return {
        innerWidth: window.innerWidth,
        card: rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null,
        inputWidth: inputRect?.width ?? 0,
        inputHeight: inputRect?.height ?? 0,
        font: input ? parseFloat(getComputedStyle(input).fontSize) : 0,
      };
    })()`,
  );
  assert(guest?.card, "the comment capsule should stay open during the resize");
  assert(reported > 0 && reported <= 2, "the panel should report its zoom factor");
  // The guest's layout width is ground truth for what the page really rendered
  // at, while the label is the factor the panel asked for.
  const zoom = hostWidth / guest.innerWidth;
  assert(
    Math.abs(zoom - reported) < 0.02,
    `reported zoom ${reported} should match the rendered ${zoom.toFixed(2)}`,
  );
  return {
    zoom: Math.round(zoom * 100) / 100,
    hostWidth: Math.round(hostWidth),
    cssViewport: guest.innerWidth,
    cardCss: Math.round(guest.card.width),
    cardScreen: Math.round(guest.card.width * zoom),
    inputScreen: Math.round(guest.inputWidth * zoom),
    fontScreen: Math.round(guest.font * zoom * 10) / 10,
  };
};

const dragInspector = async (deltaX) => {
  const handle = page.locator('[data-testid="inspector-resizer"]');
  const box = await handle.boundingBox();
  assert(box, "the inspector resizer should be visible");
  await page.mouse.move(box.x + box.width / 2, box.y + 160);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + deltaX, box.y + 160, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(1600);
};

await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
await page.locator('.panel-tab[data-panel="browser.panel"]').click();
await page.waitForSelector('[data-pw-ui="browser"]', { timeout: 15_000 });
await page.fill('[data-pw-ui="browser"] [data-role="address"]', url);
await page.press('[data-pw-ui="browser"] [data-role="address"]', "Enter");
await page.waitForTimeout(2600);

await page.click('[data-pw-ui="browser"] [data-action="annotate"]');
await page.waitForTimeout(500);
await invoke(
  "browser:evaluate",
  "document.querySelector('#hero').click(); true",
);
await page.waitForTimeout(500);

const narrow = await probe();
console.log("narrow inspector", JSON.stringify(narrow));

// Evidence shot at the narrow state: the page is at its smallest, yet the
// comment capsule keeps a readable size.
const image = await app.evaluate(async ({ BrowserWindow }) => {
  const window = BrowserWindow.getAllWindows()[0];
  return (await window.capturePage()).toPNG().toString("base64");
});
const shot = join(root, "docs", "evidence", "83-annotate-scaled.png");
await writeFile(shot, Buffer.from(image, "base64"));
console.log("screenshot", shot);

// Widen the inspector so the same page renders at a much larger zoom factor.
await dragInspector(-320);
const wide = await probe();
console.log("wide inspector", JSON.stringify(wide));
assert(wide.zoom > narrow.zoom + 0.1, "the two states should use different zoom factors");

const drift = Math.abs(wide.inputScreen - narrow.inputScreen) / narrow.inputScreen;
const fontDrift = Math.abs(wide.fontScreen - narrow.fontScreen) / narrow.fontScreen;
console.log("drift", JSON.stringify({ input: drift.toFixed(3), font: fontDrift.toFixed(3) }));
assert(drift < 0.1, "the comment input should keep its on-screen width across zoom levels");
assert(fontDrift < 0.15, "the comment text should keep its on-screen size across zoom levels");

await app.close();
server.close();
