import { _electron as electron } from "playwright";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "tmp-settings");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    PI_WORKBENCH_DATA_DIR: dataDir,
    PI_WORKBENCH_CWD: root,
    PI_WORKBENCH_NATIVE: "off",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});
const page = await app.firstWindow();
page.on("console", (m) => m.type() === "error" && console.log("[console]", m.text()));
await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1500, 960));
await page.waitForTimeout(1000);
console.log("rail buttons", await page.locator('[data-pw-ui="rail"] .r-btn').count());
await page.locator('[data-pw-ui="rail"] [data-action="skills"]').click();
await page.waitForSelector('[data-pw-ui="settings"]', { timeout: 10_000 });
await page.waitForTimeout(300);
console.log("sections", await page.locator('[data-pw-ui="settings"] [data-section]').allInnerTexts());
console.log("active", await page.locator('[data-pw-ui="settings"] [data-section].active').innerText());
console.log("labels", await page.locator('[data-pw-ui="settings"] .set-label').allInnerTexts());
await page.locator('[data-pw-ui="settings"]').screenshot({ path: "/tmp/settings-skills.png" });
await page.keyboard.press('Escape');
 await page.waitForSelector('[data-testid="overlay"]', { state: 'detached' });
 await page.locator('[data-pw-ui="rail"] [data-action="mcp"]').click();
await page.waitForTimeout(300);
console.log("active after rail mcp", await page.locator('[data-pw-ui="settings"] [data-section].active').innerText());
await page.locator('[data-pw-ui="settings"]').screenshot({ path: "/tmp/settings-mcp.png" });
await page.locator('[data-pw-ui="settings"] [data-section="tools"]').click();
await page.waitForTimeout(300);
console.log("tools labels", await page.locator('[data-pw-ui="settings"] .set-label').allInnerTexts());
await page.locator('[data-pw-ui="settings"]').screenshot({ path: "/tmp/settings-tools.png" });
await page.keyboard.press("Escape");
await page.waitForTimeout(400);
await page.screenshot({ path: "/tmp/rail-full.png" });
await app.close();
