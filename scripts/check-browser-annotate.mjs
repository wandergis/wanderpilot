import { createServer } from "node:http";
import { rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
await rm(join(root, ".workbench", "annotate-check-data"), { recursive: true, force: true });
const pageHtml = `<!doctype html><html><head><meta charset="utf-8"><title>Annotate probe</title>
<style>body{font-family:Georgia,serif;margin:0;padding:48px;background:#fbf7ef;color:#241f1a}
h1{font-size:42px;margin:0 0 18px}p{max-width:38ch;line-height:1.7}
button{margin-top:18px;padding:10px 16px;border-radius:8px;border:1px solid #241f1a;background:#fff}</style>
</head><body><main><h1 id="hero">A quieter workbench</h1>
<p class="lead">Choose a card. The paper, the plate and the ink change with it.</p>
<button type="button" id="cta">Start a session</button></main></body></html>`;

const server = createServer((request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(pageHtml);
});
await new Promise((resolveReady) => server.listen(0, "127.0.0.1", resolveReady));
const { port } = server.address();
const url = `http://127.0.0.1:${port}/card.html`;

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: join(root, ".workbench", "annotate-check-data"),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    OPENAI_BASE_URL: "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: "magpie",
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

const capture = async (name) => {
  const image = await app.evaluate(async ({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    return (await window.capturePage()).toPNG().toString("base64");
  });
  const path = join(root, "docs", "evidence", name);
  await writeFile(path, Buffer.from(image, "base64"));
  console.log("screenshot", path);
};

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
await page.locator('.panel-tab[data-panel="browser.panel"]').click();
await page.waitForSelector('[data-pw-ui="browser"]', { timeout: 15_000 });
await page.fill('[data-pw-ui="browser"] [data-role="address"]', url);
await page.press('[data-pw-ui="browser"] [data-role="address"]', "Enter");
await page.waitForTimeout(2500);
console.log("guest", await invoke("browser:evaluate", "document.querySelector('#hero').textContent"));

await page.click('[data-pw-ui="browser"] [data-action="annotate"]');
await page.waitForTimeout(600);
console.log("mode", await invoke("browser:evaluate", "window.__wanderAnnotate.snapshot()"));

console.log(
  "hover",
  await invoke(
    "browser:evaluate",
    `(() => {
      const el = document.querySelector("#hero");
      const rect = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: rect.left + 6, clientY: rect.top + 6 }));
      return "sent";
    })()`,
  ),
);
await page.waitForTimeout(300);
const label = await invoke(
  "browser:evaluate",
  "document.querySelector('[data-wander-label]').textContent",
);
console.log("label", label);
assert(String(label).includes("h1"), "hover label should describe the heading");
const barVisible = await page.locator('[data-role="annotate-bar"]').isVisible();
console.log("bar", barVisible);
assert(barVisible, "annotation bar should be visible while picking");
await capture("browser-annotate-pick.png");

const cardState = await invoke(
  "browser:evaluate",
  `(() => {
      const el = document.querySelector("#hero");
      el.click();
      const card = document.querySelector('[data-wander-card]');
      return card ? getComputedStyle(card).display : "missing";
    })()`,
);
console.log("card", cardState);
assert(cardState === "flex", "clicking an element should open the comment capsule");
const picked = await invoke(
  "browser:evaluate",
  `(() => {
      const input = document.querySelector('[data-wander-card] input');
      input.value = "Make the heading smaller and tighter";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      return window.__wanderAnnotate.snapshot();
    })()`,
);
console.log("pick", picked);
assert(picked.count === 1, "committing a comment should add one annotation");
await page.waitForTimeout(500);
const exported = await invoke("browser:evaluate", "window.__wanderAnnotate.exportJSON()");
console.log("export", exported);
assert(
  Array.isArray(exported) && exported.length === 1 && exported[0].selector === "h1#hero",
  "annotation export should keep the element selector",
);
const barText = await page.locator('[data-role="annotate-count"]').textContent();
console.log("bar text", barText);
assert(String(barText).includes("1"), "the bar should count the annotation");
await capture("browser-annotate-comment.png");

await page.click('[data-pw-ui="browser"] [data-action="annotate-send"]');
await page.waitForTimeout(1800);
const messages = await page.locator('[data-testid="user-message"]').allInnerTexts();
const landed = messages.some((text) => text.includes("annotated elements"));
console.log("prompt landed", landed);
assert(landed, "the annotation prompt should reach the conversation");
const afterSend = await invoke("browser:evaluate", "window.__wanderAnnotate.snapshot()");
console.log("mode after send", afterSend);
assert(afterSend.active === false && afterSend.count === 0, "sending should clear and exit");
const barAfterSend = await page.locator('[data-role="annotate-bar"]').isVisible();
console.log("bar after send", barAfterSend);
assert(!barAfterSend, "the annotation bar should disappear after sending");
await page.waitForTimeout(500);
await capture("browser-annotate-sent.png");

await page.click('[data-pw-ui="browser"] [data-action="annotate"]');
await page.waitForTimeout(500);
await invoke(
  "browser:evaluate",
  "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))",
);
await page.waitForTimeout(900);
const escBar = await page.locator('[data-role="annotate-bar"]').isVisible();
console.log("esc exits", !escBar);
assert(!escBar, "Escape inside the page should end the picker");

await app.close();
server.close();
