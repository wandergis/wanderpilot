import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    PI_WORKBENCH_DATA_DIR: join(root, ".workbench", "browser-check"),
    PI_WORKBENCH_CWD: root,
    PI_WORKBENCH_NATIVE: "off",
    OPENAI_BASE_URL: "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: "magpie",
  },
});
const page = await app.firstWindow();
page.on("pageerror", (error) => console.log("[pageerror]", error.message));
page.on("console", (message) => {
  if (message.type() === "error") console.log("[console]", message.text());
});
await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
await page.waitForTimeout(1800);
console.log("tabs", await page.locator(".panel-tab").allInnerTexts());
await page.locator('.panel-tab[data-panel="browser.panel"]').click();
await page.waitForSelector('[data-pw-ui="browser"]', { timeout: 15_000 });
await page.fill('[data-pw-ui="browser"] [data-role="address"]', "example.com");
await page.press('[data-pw-ui="browser"] [data-role="address"]', "Enter");
await page.waitForTimeout(6000);
const src = await page.locator("webview").getAttribute("src");
const loaded = await page.evaluate(() => {
  const view = document.querySelector("webview");
  try {
    return view?.getURL?.() ?? "";
  } catch {
    return "";
  }
});
const title = await page.evaluate(() => {
  const view = document.querySelector("webview");
  try {
    return view?.getTitle?.() ?? "";
  } catch {
    return "";
  }
});
const text = await page.evaluate(async () => {
  const view = document.querySelector("webview");
  try {
    return await view.executeJavaScript("document.body.innerText.slice(0, 60)");
  } catch (error) {
    return String(error);
  }
});
console.log("webview src", src, "loaded", loaded, "title", title, "text", text);
const invoke = (method, ...args) =>
  page.evaluate(
    ([name, values]) => window.workbenchBridge.invoke(name, ...values),
    [method, args],
  );
console.log("browser status", await invoke("browser:status"));
console.log("evaluate title", await invoke("browser:evaluate", "document.title"));
const snapshot = await invoke("browser:snapshot", 40);
console.log("snapshot lines", snapshot.split("\n").slice(0, 6));
const shot = await invoke("browser:screenshot");
console.log("screenshot", shot);
console.log("browser status after cdp", await invoke("browser:status"));
// Playwright captures the renderer surface only; the webview guest composites
// as a white rectangle. BrowserWindow.capturePage includes the guest surface.
const browserShot = await app.evaluate(async ({ BrowserWindow }) => {
  const image = await BrowserWindow.getAllWindows()[0].capturePage();
  return image.toPNG().toString("base64");
});
await writeFile(
  join(root, "docs", "evidence", "17-browser-panel.png"),
  Buffer.from(browserShot, "base64"),
);

await page.locator('.panel-tab[data-panel="terminal.panel"]').click();
await page.waitForSelector('[data-pw-ui="terminal"]', { timeout: 15_000 });
await page.waitForSelector('[data-pw-ui="terminal"] .xterm-rows', { timeout: 15_000 });
await page.click('[data-pw-ui="terminal"] .xterm');
await page.keyboard.type("printf 'terminal ok\\n'");
await page.keyboard.press("Enter");
await page.waitForTimeout(1500);
console.log("terminal session", await invoke("terminal:session-status"));
console.log("terminal rows", await page.locator('[data-pw-ui="terminal"] .xterm-rows').innerText());
await page.keyboard.press("Meta+,");
await page.waitForSelector('[data-pw-ui="settings"]', { timeout: 15_000 });
await page.locator('[data-pw-ui="settings"] [data-section="appearance"]').click();
await page.locator('[data-pw-ui="settings"] [data-size="14"]').click();
await page.locator('[data-pw-ui="settings"] [data-action="close"]').click();
await page.waitForTimeout(500);
const fontSize = await page.evaluate(
  () => document.querySelector('[data-pw-ui="terminal"]')?.dataset.fontSize,
);
console.log("terminal font size", fontSize);
await page.waitForTimeout(500);
await page.screenshot({ path: join(root, "docs", "evidence", "18-terminal-panel.png"), fullPage: true });
await app.close();
