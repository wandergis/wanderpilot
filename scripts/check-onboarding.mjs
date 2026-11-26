import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * A fresh profile has no model provider, so the workbench cannot chat. The
 * onboarding plugin must open once on startup, explain the three steps, and
 * hand the user straight into the provider editor.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "onboarding");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n');

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    // Development launches skip the automatic guide; force it for this check.
    WANDERPILOT_ONBOARDING: "force",
  },
});

try {
  const page = await app.firstWindow();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  const card = page.locator('[data-pw-ui="onboarding"]');
  // Startup overlays are replayed through the bootstrap payload, so the guide
  // should land with the first paint; keep a little slack for a slow boot.
  await card.waitFor({ timeout: 20_000 });
  assert.equal((await card.locator(".pw-page-title").innerText()).trim(), "连接一个模型提供商");
  assert.equal(await card.locator(".ob-step").count(), 3);
  await page.screenshot({ path: join(evidence, "252-onboarding-first-run.png") });

  await card.locator('[data-action="add"]').click();
  const settings = page.locator('[data-pw-ui="settings"]');
  await settings.waitFor({ timeout: 20_000 });
  await settings.locator("[data-pe-form]").waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(evidence, "253-onboarding-provider-editor.png") });

  assert.deepEqual(errors, []);
  console.log("onboarding ok: three steps, provider editor opened");
} finally {
  await app.close();
}
