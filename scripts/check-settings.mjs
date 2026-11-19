import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    PI_WORKBENCH_DATA_DIR: join(root, ".workbench", "settings-check"),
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
await page.waitForTimeout(2500);
await page.keyboard.press("Meta+,");
await page.waitForSelector('[data-pw-ui="settings"]', { timeout: 15_000 });
const sections = await page.locator('[data-pw-ui="settings"] [data-section]').allInnerTexts();
console.log("sections", sections);
await page.screenshot({ path: join(root, "docs", "evidence", "15-settings-general.png"), fullPage: true });
for (const section of ["plugins", "capabilities", "shortcuts"]) {
  await page.locator(`[data-pw-ui="settings"] [data-section="${section}"]`).click();
  await page.waitForTimeout(400);
  await page.screenshot({
    path: join(root, "docs", "evidence", `16-settings-${section}.png`),
    fullPage: true,
  });
}
console.log(
  "capability counts",
  await page.locator('[data-pw-ui="settings"] .set-label').allInnerTexts(),
);
await app.close();
