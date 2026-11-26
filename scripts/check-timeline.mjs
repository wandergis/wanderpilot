import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "timeline-check");
const evidenceDir = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(evidenceDir, { recursive: true });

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
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  page.on("console", (message) => {
    if (message.type() === "error") console.log("[console:error]", message.text());
  });

  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  await page.fill(
    '[data-testid="composer-input"]',
    "Call the bash tool four times back-to-back, no prose between calls, with these exact commands in order: `sleep 3 && echo step-one`, `sleep 3 && echo step-two`, `sleep 3 && echo step-three`, `sleep 3 && echo step-four`. Then read package.json. Only after every call finishes, reply with one short summary sentence.",
  );
  await page.click('button[aria-label="Send"]');
  await page.waitForSelector(".send-button.stop", { timeout: 30_000 });

  let peak = 0;
  let flicker = false;
  let capturedThought = false;
  let capturedProgress = false;
  const started = Date.now();
  while (Date.now() - started < 240_000) {
    const state = await page.evaluate(() => {
      const expanded = [...document.querySelectorAll('[data-testid="tool-run-head"]')].map(
        (head) => head.getAttribute("aria-expanded"),
      );
      return {
        steps: document.querySelectorAll('[data-testid="run-step"]').length,
        expandedThoughts: document.querySelectorAll(
          '[data-testid="thought-row"].live .thought-body',
        ).length,
        collapsedRuns: expanded.filter((value) => value === "false").length,
        running: Boolean(document.querySelector(".send-button.stop")),
      };
    });
    peak = Math.max(peak, state.steps);
    if (state.running && state.collapsedRuns > 0) flicker = true;
    if (!capturedThought && state.expandedThoughts > 0) {
      await page.screenshot({ path: join(evidenceDir, "56-timeline-thinking.png") });
      capturedThought = true;
      console.log("live thinking panel", state);
    }
    if (!capturedProgress && state.steps >= 2) {
      await page.screenshot({ path: join(evidenceDir, "56-timeline-accumulating.png") });
      capturedProgress = true;
      console.log("accumulating steps", state);
    }
    if (!state.running) break;
    await page.waitForTimeout(600);
  }

  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 240_000,
  });
  await page.screenshot({ path: join(evidenceDir, "57-timeline-finished.png") });
  const final = await page.evaluate(() => ({
    runs: document.querySelectorAll('[data-testid="tool-run"]').length,
    rows: document.querySelectorAll('[data-testid="run-step"]').length,
    summary: document.querySelector('[data-testid="tool-run-head"]')?.textContent ?? "",
  }));

  assert(peak >= 2, `the run reveals its steps while working (peak ${peak})`);
  assert(capturedThought, "live thinking renders an expanded fixed-height panel");
  assert(!flicker, "a running execution group never collapses between tool calls");
  assert.equal(final.runs, 1, "the turn ends as one collapsed execution group");
  assert.equal(final.rows, 0, "finished rows fold back into the summary");

  const usageBefore = await page.locator('[data-testid="assistant-usage"]').count();
  await page.fill(
    '[data-testid="composer-input"]',
    "Run `echo one` with the bash tool, then write one short sentence. Then run `echo two` with bash, then write one short final sentence.",
  );
  await page.click('button[aria-label="Send"]');
  await page.waitForSelector(".send-button.stop", { timeout: 30_000 });
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 180_000,
  });
  const usageAfter = await page.locator('[data-testid="assistant-usage"]').count();
  assert.equal(
    usageAfter,
    usageBefore + 1,
    "a whole turn reports its token aggregate exactly once",
  );
  await page.evaluate(() => {
    const list = document.querySelector(".message-list");
    if (list) list.scrollTop = list.scrollHeight;
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(evidenceDir, "58-turn-usage.png") });
  console.log("turn usage lines", { before: usageBefore, after: usageAfter });

  console.log(
    "TIMELINE PASS",
    JSON.stringify({
      peak,
      flicker,
      usageAfter,
      summary: final.summary.replace(/\s+/g, " ").slice(0, 120),
    }),
  );
  console.log("[shot] docs/evidence/56-timeline-thinking.png");
  console.log("[shot] docs/evidence/56-timeline-accumulating.png");
  console.log("[shot] docs/evidence/57-timeline-finished.png");
  console.log("[shot] docs/evidence/58-turn-usage.png");
} finally {
  await app.close();
}
