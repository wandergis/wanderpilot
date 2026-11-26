import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Two sessions in one folder that write the same file during overlapping turns
 * must raise one warning (toast + project marker), and the worktree escape
 * hatch stays one menu action away.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "conflict-data");
const target = join(root, "concurrency-check.txt");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await rm(target, { force: true });

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("PAGEERROR", error.message));
  const send = async (text) => {
    await page.fill('[data-testid="composer-input"]', text);
    await page.click('button[aria-label="Send"]');
  };

  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await send(
    "Call the write tool to create concurrency-check.txt with the exact content `alpha`. " +
      "Then call the bash tool to run exactly `sleep 12`. Then reply with exactly: alpha done.",
  );
  await page.waitForFunction(
    () => document.querySelector('.send-button.stop') !== null,
    undefined,
    { timeout: 30_000 },
  );
  await page.waitForFunction(
    () => document.querySelector('[data-testid="message-list"]')?.textContent?.includes("concurrency-check.txt"),
    undefined,
    { timeout: 60_000 },
  );
  console.log("session A wrote the shared file and is still running");

  await page.locator('[data-pw-ui="sessions-actions"] [data-action="new"]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="user-message"]').length === 0);
  await send(
    "Call the write tool to create concurrency-check.txt with the exact content `beta`. " +
      "Then reply with exactly: beta done.",
  );

  await page.waitForSelector(".toast.warning", { timeout: 90_000 });
  const toast = await page.locator(".toast.warning").first().innerText();
  assert(
    toast.includes("concurrency-check.txt"),
    `warning names the colliding file (${toast})`,
  );
  const marker = page.locator('[data-pw-ui="sessions"] .s-project-warn');
  assert.equal(await marker.count(), 1, "project header marks the concurrent session pair");
  const tip = await marker.getAttribute("title");
  assert(/worktree/i.test(tip ?? ""), `marker points at worktrees (${tip})`);
  console.log("conflict warning", { toast, markerTip: tip });

  await page.screenshot({
    path: join(evidence, "147-conflict-warning.png"),
    fullPage: true,
  });

  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 120_000,
  });
  const transcript = await page.locator('[data-testid="message-list"]').innerText();
  assert(/beta done/i.test(transcript), "second session finished its turn");
  const interrupted = await page.locator('[data-testid="interrupted-turn"]').count();
  assert.equal(interrupted, 0, "concurrent turns were not interrupted");
  console.log("CONFLICT PASS");
} finally {
  await app.close();
  await rm(target, { force: true });
}
