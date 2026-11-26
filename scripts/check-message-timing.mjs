import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "message-timing");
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
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.fill('[data-testid="composer-input"]', "Reply with exactly: timing ok");
  await page.press('[data-testid="composer-input"]', "Enter");
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid="assistant-message"]')].some((node) =>
        (node.textContent ?? "").includes("timing ok"),
      ),
    undefined,
    { timeout: 120_000 },
  );
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 120_000,
  });

  const duration = (await page.locator('[data-testid="turn-duration"]').last().innerText()).trim();
  const time = (await page.locator('[data-testid="message-time"]').last().innerText()).trim();
  assert.match(
    duration,
    /(?:Worked for|耗时)\s*\d+(\.\d+)?\s*(ms|s|m|h)/,
    "turn footer reports total duration",
  );
  // The footer has to say when the turn landed, not only how long it took: "42s"
  // alone cannot tell you whether that answer is from just now or from before you
  // walked away.
  const finishedAt = (await page.locator('[data-testid="turn-finished-at"]').last().innerText()).trim();
  // Same format as the user's own timestamp — one date style in the transcript.
  assert.match(finishedAt, /^\d{1,2}\/\d{1,2}.*\d{1,2}:\d{2}/, "turn footer reports when it finished");
  assert.match(time, /^\d{1,2}\/\d{1,2}.*\d{1,2}:\d{2}/, "user time has date and minute");

  const message = page.locator('[data-testid="user-message"]').last();
  const actions = message.locator(".user-actions");
  const before = await actions.evaluate((node) => getComputedStyle(node).opacity);
  await message.hover();
  await page.waitForTimeout(250);
  const after = await actions.evaluate((node) => getComputedStyle(node).opacity);
  assert.equal(before, "0", "timestamp stays hidden until hover");
  assert.equal(after, "1", "timestamp appears on hover");
  assert.equal(
    await page.locator('[data-testid="message-time"]').last().isVisible(),
    true,
    "timestamp is visible while hovering",
  );

  const density = await page.evaluate(() => {
    const bubble = document.querySelector('[data-testid="user-message"] .user-bubble');
    const list = document.querySelector(".message-list");
    const send = document.querySelector(".send-button");
    const bubbleStyle = getComputedStyle(bubble);
    const sendStyle = getComputedStyle(send);
    const sendBox = send.getBoundingClientRect();
    return {
      gap: getComputedStyle(list).rowGap,
      padding: bubbleStyle.padding,
      radius: bubbleStyle.borderTopLeftRadius,
      lineHeight: bubbleStyle.lineHeight,
      send: {
        width: Math.round(sendBox.width),
        height: Math.round(sendBox.height),
        radius: sendStyle.borderTopLeftRadius,
      },
    };
  });
  assert.equal(density.gap, "14px", "messages keep the compact 14px rhythm");
  assert.equal(density.padding, "8px 12px", "user bubbles use compact padding");
  assert.equal(density.radius, "12px", "user bubbles have one uniform radius");
  assert.equal(density.lineHeight, "19.5px", "user bubble text is 13px / 1.5");
  assert.equal(density.send.width, 27, "send button stays 27px");
  assert.equal(density.send.height, 27, "send button stays square");
  console.log(
    `density · gap ${density.gap} · bubble ${density.padding}/${density.radius}/${density.lineHeight} · send ${density.send.width}×${density.send.height} r${density.send.radius}`,
  );
  assert.equal(density.send.radius, "50%", "send button renders as a circle");

  await page.screenshot({
    path: join(root, "docs", "evidence", "message-time-and-turn-duration.png"),
    animations: "disabled",
  });
  await page.locator(".composer").screenshot({
    path: join(root, "docs", "evidence", "186-composer-circle-send.png"),
    animations: "disabled",
  });
  console.log(`message timing · ${time} · ${duration}`);
  console.log("[shot] docs/evidence/message-time-and-turn-duration.png");
  console.log("[shot] docs/evidence/186-composer-circle-send.png");
} finally {
  await app.close();
}
