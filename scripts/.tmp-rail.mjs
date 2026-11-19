import { _electron as electron } from "playwright";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "tmp-rail");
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
page.on("console", (message) => message.type() === "error" && console.log("[console]", message.text()));
await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
await app.evaluate(({ BrowserWindow }) => {
  BrowserWindow.getAllWindows()[0].setSize(1600, 1000);
});
await page.waitForTimeout(1200);
const plugins = await page.evaluate(() => window.workbenchBridge.invoke("plugins:list"));
console.log(plugins.map((plugin) => `${plugin.id}:${plugin.status}:${plugin.error ?? ""}`).join("\n"));
const info = await page.evaluate(() => {
  const rail = document.querySelector(".rail")?.getBoundingClientRect();
  return {
    rail: rail ? { x: rail.x, width: rail.width, height: rail.height } : null,
    topButtons: document.querySelectorAll('[data-pw-ui="rail"] .r-btn').length,
    settingsEntry: Boolean(document.querySelector('[data-pw-ui="settings-entry"] button')),
    plugins: document.querySelectorAll(".plugin-mount").length,
  };
});
console.log(info);
await page.screenshot({ path: "/tmp/rail-default.png" });
await page.click('[data-pw-ui="rail"] [data-action="files"]');
await page.waitForSelector('[data-pw-ui="quick-open"]', { timeout: 10_000 });
console.log("rail files action opened quick open");
await page.keyboard.press("Escape");
await app.close();
