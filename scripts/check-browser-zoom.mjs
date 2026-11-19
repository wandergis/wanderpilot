/**
 * The panel width is the page viewport: a fixed-width page stays at 100% by
 * default, and the zoom controls only change the webview guest, never the app.
 */
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    PI_WORKBENCH_DATA_DIR: join(root, ".workbench", `browser-zoom-${Date.now()}`),
    PI_WORKBENCH_CWD: root,
    PI_WORKBENCH_NATIVE: "off",
    OPENAI_API_KEY: "magpie",
    OPENAI_BASE_URL: "http://127.0.0.1:3425/v1",
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.locator('.panel-tab[data-panel="browser.panel"]').click();
  await page.waitForSelector('[data-pw-ui="browser"]');
  const url = pathToFileURL(join(root, ".workbench", "browser-zoom.html")).href;
  await page.fill('[data-pw-ui="browser"] [data-role="address"]', url);
  await page.press('[data-pw-ui="browser"] [data-role="address"]', "Enter");
  await page.waitForTimeout(2500);

  const zoomLabel = async () => (await page.textContent('[data-role="zoom-value"]'))?.trim();
  const guestZoom = () =>
    page.evaluate(() => {
      const view = document.querySelector("webview");
      try {
        return view.getZoomFactor();
      } catch {
        return null;
      }
    });
  const appZoom = () =>
    page.evaluate(() => ({
      dpr: window.devicePixelRatio,
      composer: Math.round(document.querySelector(".composer-wrap")?.getBoundingClientRect().width ?? 0),
    }));
  const panelWidth = await page.evaluate(() =>
    Math.round(document.querySelector("webview")?.getBoundingClientRect().width ?? 0),
  );

  const initial = { label: await zoomLabel(), factor: await guestZoom(), ...(await appZoom()) };
  const fitChecked = await page.getAttribute('[data-action="fit"]', "aria-checked");

  await page.click('[data-pw-ui="browser"] [data-action="menu"]');
  await page.click('[data-pw-ui="browser"] [data-action="zoom-in"]');
  await page.click('[data-pw-ui="browser"] [data-action="zoom-in"]');
  await page.waitForTimeout(600);
  const after = { label: await zoomLabel(), factor: await guestZoom(), ...(await appZoom()) };

  await page.click('[data-pw-ui="browser"] [data-action="zoom-reset"]');
  await page.waitForTimeout(400);
  const reset = { label: await zoomLabel(), factor: await guestZoom() };

  const image = await app.evaluate(async ({ BrowserWindow }) => {
    const shot = await BrowserWindow.getAllWindows()[0].capturePage();
    return shot.toPNG().toString("base64");
  });
  await writeFile(join(root, "docs", "evidence", "182-browser-zoom-default.png"), Buffer.from(image, "base64"));

  const ok =
    initial.label === "100%" &&
    Math.abs(initial.factor - 1) < 0.01 &&
    fitChecked === "false" &&
    after.label === "120%" &&
    Math.abs(after.factor - 1.2) < 0.02 &&
    after.dpr === initial.dpr &&
    after.composer === initial.composer &&
    reset.label === "100%";
  console.log(JSON.stringify({ panelWidth, fitChecked, initial, after, reset, ok }));
  if (!ok) {
    console.error("auto-fit still active or zoom leaked outside the webview");
    process.exitCode = 1;
  }
} finally {
  await app.close();
}
