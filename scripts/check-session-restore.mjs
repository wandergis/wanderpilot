import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Reopening a stored conversation paints its transcript first and boots the Pi
 * session in the background. The switch must return immediately, the first
 * prompt must wait for that boot instead of failing, and the model label must
 * already be the stored one rather than "unknown".
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "session-restore-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });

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
  const invoke = (method, ...args) =>
    page.evaluate(
      ([name, values]) => window.workbenchBridge.invoke(name, ...values),
      [method, args],
    );
  const snapshot = () => invoke("snapshot");
  const send = async (text, expected) => {
    await page.fill('[data-testid="composer-input"]', text);
    await page.click('button[aria-label="Send"]');
    await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
      timeout: 120_000,
    });
    await page.waitForFunction(
      (target) => document.querySelector('[data-testid="message-list"]')?.textContent?.includes(target),
      expected,
      { timeout: 30_000 },
    );
  };

  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await send("Reply with exactly: alpha", "alpha");
  const alphaId = (await snapshot()).activeSessionId;
  assert(alphaId, "first conversation has an id");

  await page.locator('[data-pw-ui="sessions-actions"] [data-action="new"]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="user-message"]').length === 0);
  await send("Reply with exactly: beta", "beta");

  const started = Date.now();
  await invoke("sessions:select", alphaId);
  const selectMs = Date.now() - started;
  await page.waitForFunction(
    () => document.querySelector('[data-testid="message-list"]')?.textContent?.includes("alpha"),
    undefined,
    { timeout: 5_000 },
  );
  const paintMs = Date.now() - started;
  assert(selectMs < 250, `selection returns without waiting for the boot (${selectMs} ms)`);
  assert(paintMs < 400, `stored transcript paints immediately (${paintMs} ms)`);
  console.log("restore timings", { selectMs, paintMs });

  const model = await page
    .locator('[data-testid="model-button"]')
    .innerText()
    .catch(() => "");
  assert(!/unknown/i.test(model), `stored model label is known (${model})`);
  // Let the right panel's debounced reload catch up before shooting evidence.
  await page.waitForTimeout(700);
  await page.screenshot({
    path: join(evidence, "146-session-restore-transcript.png"),
    fullPage: true,
  });

  // Prompt again inside the paint window: the engine must await its boot.
  await send("Reply with exactly: gamma", "gamma");
  const interrupted = await page.locator('[data-testid="interrupted-turn"]').count();
  assert.equal(interrupted, 0, "restored conversation continues without an interrupted row");
  console.log("RESTORE PASS", { selectMs, paintMs });
} finally {
  await app.close();
}
