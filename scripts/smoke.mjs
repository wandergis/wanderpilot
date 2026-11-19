import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "smoke");
await rm(dataDir, { recursive: true, force: true });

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
page.on("console", (message) => console.log(`[console:${message.type()}]`, message.text()));
page.on("pageerror", (error) => console.error("[pageerror]", error));

await page.waitForSelector('[data-testid="app-ready"]', { timeout: 45000 });
await page.waitForTimeout(2500);
await page.screenshot({ path: join(root, ".workbench", "smoke.png"), fullPage: true });
console.log("TITLE", await page.title());
console.log("BODY", (await page.locator("body").innerText()).slice(0, 1600));
await app.close();
