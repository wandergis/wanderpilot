import { _electron as electron } from "playwright";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "tmp-projects");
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
await page.waitForTimeout(1200);
console.log("rail", await page.locator('[data-pw-ui="rail"] .r-btn').count());
await page.evaluate(() => window.workbenchBridge.invoke("workspace:switch", "/tmp/piw-proj-b"));
await page.waitForTimeout(800);
console.log("rows", await page.locator('[data-testid="project-row"]').count());
console.log("names", await page.locator('[data-testid="project-row"] .w-project-name').allInnerTexts());
console.log("counts", await page.locator('[data-testid="project-row"] .w-project-count').allInnerTexts());
await page.screenshot({ path: "/tmp/projects.png" });
await app.close();
