import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(join(root, ".workbench", "composer-menu-check")),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});
const page = await app.firstWindow();
page.on("pageerror", (error) => console.log("[pageerror]", error.message));
await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

const chip = page.locator('[data-testid="thinking-chip"]');
await chip.click();
await page.waitForSelector('[data-testid="thinking-menu"]', { timeout: 5_000 });
assert.equal(await page.locator('[data-testid="model-menu"]').count(), 0);
const levels = (await page.locator(".thinking-option").allTextContents()).map((entry) =>
  entry.trim(),
);
assert.ok(levels.length >= 2, "thinking menu lists every level");
assert.equal(
  await page.locator(".thinking-option.active").getAttribute("data-level"),
  await chip.getAttribute("data-level"),
);
await page.screenshot({
  path: join(root, "docs", "evidence", "thinking-level-menu.png"),
  animations: "disabled",
});

await app.close();
console.log(`composer menu check passed · levels: ${levels.join(", ")}`);
