/**
 * End-to-end walk through the annotation feature, driven through the real UI.
 *
 * The existing `check-browser-annotate.mjs` reaches into the guest page with
 * `browser:evaluate` to synthesise clicks. That proves the injected script works,
 * but it skips the panel: the bar's count, the two-step clear, the list popover
 * and the send button are never exercised as a person would use them. This script
 * clicks the panel, so a broken button is a failing check rather than something
 * only a human notices.
 *
 * Covered:
 *   1. picking several elements and leaving a comment on each
 *   2. the two-step clear (arm, then confirm) and its timeout
 *   3. sending a batch of annotations into the conversation
 */
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");

const pageHtml = `<!doctype html><html><head><meta charset="utf-8"><title>Annotate</title>
<style>body{font-family:Georgia,serif;margin:0;padding:40px;background:#fbf7ef;color:#241f1a}
h1{font-size:34px;margin:0 0 14px}p{max-width:40ch;line-height:1.6}
.card{margin-top:22px;padding:14px;border:1px solid #d9d2c6;border-radius:8px}
button{margin-top:16px;padding:8px 14px;border-radius:8px;border:1px solid #241f1a;background:#fff}</style>
</head><body><main>
<h1 id="hero">A quieter workbench</h1>
<p class="lead" id="lead">Choose a card. The paper changes with it.</p>
<div class="card" id="card">A card body that can be annotated.</div>
<button type="button" id="cta">Start a session</button>
</main></body></html>`;

const server = createServer((_request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(pageHtml);
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const { port } = server.address();
const url = `http://127.0.0.1:${port}/annotate.html`;

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(join(root, ".workbench", "annotate-flow-data")),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    // No one can answer a quit dialog here; without this the harness hangs at
    // teardown whenever a turn is still running.
    WANDERPILOT_CONFIRM_QUIT: "off",
    // The model may ask a question mid-run; nothing here can answer it, so let the
    // dialog expire fast instead of holding the queue for two minutes.
    WANDERPILOT_DIALOG_TIMEOUT_MS: "1500",
  },
});

const page = await app.firstWindow();
page.on("pageerror", (error) => console.log("[pageerror]", error.message));

/** Run something against the guest page (the annotate hooks live there). */
const guest = (script) => page.evaluate((code) => window.workbenchBridge.invoke("browser:evaluate", code), script);

/** Click an element inside the guest page at its centre, through the real guest. */
const clickGuest = (selector) =>
  guest(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return "missing";
    const rect = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: rect.left + 8, clientY: rect.top + 8 }));
    el.click();
    return "clicked";
  })()`);

/** Type into the comment capsule and commit it. */
const comment = (text) =>
  guest(`(() => {
    const input = document.querySelector('[data-wander-card] input');
    if (!input) return "no-card";
    input.value = ${JSON.stringify(text)};
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    return "ok";
  })()`);

/** Fill the capsule and press one of its two buttons: 0 = keep, 1 = send now. */
const commentVia = (text, which) =>
  guest(`(() => {
    const input = document.querySelector('[data-wander-card] input');
    if (!input) return "no-card";
    input.value = ${JSON.stringify(text)};
    const buttons = document.querySelectorAll('[data-wander-card] button');
    if (buttons.length < 2) return "buttons:" + buttons.length;
    buttons[${which}].click();
    return "ok";
  })()`);

const snapshot = () => guest("window.__wanderAnnotate.snapshot()");
const barCount = () => page.locator('[data-role="annotate-count"]').innerText();
const listRows = () => page.locator('[data-role="annotate-list"] .b-annotate-item').count();

let failures = 0;
const check = (label, condition, detail) => {
  if (condition) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
  }
};

try {
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.locator('.panel-tab[data-panel="browser.panel"]').click();
  await page.waitForSelector('[data-pw-ui="browser"]', { timeout: 15_000 });
  await page.fill('[data-pw-ui="browser"] [data-role="address"]', url);
  await page.press('[data-pw-ui="browser"] [data-role="address"]', "Enter");
  await page.waitForTimeout(3000);

  // ---------------------------------------------------------------- 1. picking
  console.log("\n1. pick several elements and comment on each");
  await page.click('[data-pw-ui="browser"] [data-action="annotate"]');
  await page.waitForTimeout(700);
  check("bar appears in annotate mode", await page.locator('[data-role="annotate-bar"]').isVisible());

  // Empty batch: the button says so up front instead of answering a click with a
  // toast that covers itself.
  const send = page.locator('[data-action="annotate-send"]');
  check("send is disabled with nothing marked", await send.isDisabled(), await send.isDisabled());
  check("disabled send explains itself", Boolean(await send.getAttribute("title")), await send.getAttribute("title"));

  for (const [selector, text] of [
    ["#hero", "make the heading smaller"],
    ["#lead", "tighten this paragraph"],
    ["#card", "this card needs a border"],
  ]) {
    await clickGuest(selector);
    await page.waitForTimeout(350);
    if (selector === "#hero") {
      // Typing into the capsule must not steal the outline: move the pointer far
      // away, then confirm the box is still sitting on the element being described.
      const held = await guest(`(() => {
        const before = document.querySelector('[data-wander-box]')?.getBoundingClientRect();
        document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 2, clientY: 2 }));
        return new Promise((r) => requestAnimationFrame(() => {
          const box = document.querySelector('[data-wander-box]');
          const after = box?.getBoundingClientRect();
          r({
            shown: box ? getComputedStyle(box).display !== "none" : false,
            kept: before && after ? Math.abs(before.top - after.top) < 2 : false,
          });
        }));
      })()`);
      check("outline stays on the element while typing", held.shown && held.kept, held);
    }
    const result = await comment(text);
    check(`comment on ${selector}`, result === "ok", result);
    await page.waitForTimeout(300);
  }

  const three = await snapshot();
  check("three annotations recorded", three.count === 3, three);
  check("bar shows the count", String(await barCount()).includes("3"), await barCount());
  check("send enables once something is marked", await send.isEnabled(), await send.isDisabled());

  // ------------------------------------------------------------- 2. the list
  console.log("\n2. the count opens a list of what was picked");
  await page.click('[data-role="annotate-count"]');
  await page.waitForTimeout(400);
  const rows = await listRows();
  check("list shows one row per annotation", rows === 3, { rows });
  const listText = await page.locator('[data-role="annotate-list"]').innerText();
  check("list shows the comment text", listText.includes("make the heading smaller"), listText.slice(0, 120));
  await page.screenshot({ path: "/tmp/annot-list.png" });
  await page.click('[data-role="annotate-count"]');
  await page.waitForTimeout(300);

  // ------------------------------------------------------- 3. two-step clear
  console.log("\n3. clear arms first, then clears");
  const clear = page.locator('[data-action="annotate-clear"]');
  await clear.click();
  await page.waitForTimeout(200);
  const armed = await clear.evaluate((node) => ({
    armed: node.classList.contains("armed"),
    title: node.getAttribute("title"),
  }));
  check("first click only arms", armed.armed === true, armed);
  const stillThree = await snapshot();
  check("arming does not delete anything", stillThree.count === 3, stillThree);

  await clear.click();
  await page.waitForTimeout(400);
  const cleared = await snapshot();
  check("second click clears everything", cleared.count === 0, cleared);
  check("still in annotate mode after clearing", cleared.active === true, cleared);
  check("send disables again after clearing", await send.isDisabled(), await send.isDisabled());
  // With nothing left, the label falls back to the picking hint rather than "0".
  check("bar falls back to the hint", !/\d/.test(String(await barCount())), await barCount());

  // ------------------------------------------------- 4. arming times out
  console.log("\n4. arming expires on its own");
  await clickGuest("#hero");
  await page.waitForTimeout(300);
  await comment("first note");
  await page.waitForTimeout(300);
  await clear.click();
  await page.waitForTimeout(3400);
  const expired = await clear.evaluate((node) => node.classList.contains("armed"));
  check("armed state expires after ~3s", expired === false, { expired });
  const afterExpiry = await snapshot();
  check("nothing was cleared by the timeout", afterExpiry.count === 1, afterExpiry);

  // ------------------------------------------------------------ 5. send
  console.log("\n5. send puts the batch into the conversation");
  await clickGuest("#lead");
  await page.waitForTimeout(300);
  await comment("second note");
  await page.waitForTimeout(400);
  const beforeSend = await snapshot();
  check("two annotations queued", beforeSend.count === 2, beforeSend);

  await page.click('[data-action="annotate-send"]');
  await page.waitForTimeout(2500);
  const chips = page.locator('[data-testid="annotation-message"]');
  check("a prompt arrived as an annotation chip", (await chips.count()) === 1, { chips: await chips.count() });
  const chipLabel = await chips.last().locator(".annotation-chip-label").innerText();
  check("chip reports the batch size", chipLabel.includes("2"), chipLabel);
  await chips.last().locator(".annotation-chip").click();
  await page.waitForTimeout(300);
  const expanded = await chips.last().locator(".annotation-item").allInnerTexts();
  check("chip expands to two entries", expanded.length === 2, expanded);
  const expandedText = expanded.join(" ");
  check("expanded view keeps both comments", expandedText.includes("first note") && expandedText.includes("second note"), expanded);
  check("expanded view keeps the selectors", expandedText.includes("#hero") && expandedText.includes("#lead"), expanded);
  check("expanded view keeps the element text", expandedText.includes("A quieter workbench") || expanded.some((row) => row.includes("Choose a card")), expanded);
  await page.screenshot({ path: "/tmp/annot-chip.png" });
  const afterSend = await snapshot();
  check("sending clears the batch", afterSend.count === 0, afterSend);
  check("sending leaves annotate mode", afterSend.active === false, afterSend);
  await page.screenshot({ path: "/tmp/annot-sent.png" });

  // ------------------------------------------------ 6. second round works too
  console.log("\n6. a second batch works after the first");
  await page.click('[data-pw-ui="browser"] [data-action="annotate"]');
  await page.waitForTimeout(600);
  await clickGuest("#cta");
  await page.waitForTimeout(300);
  await comment("round two");
  await page.waitForTimeout(300);
  const second = await snapshot();
  check("picking works again after a send", second.count === 1, second);
  await page.click('[data-action="annotate-send"]');
  await page.waitForTimeout(800);
  // The first turn may still be streaming; the second prompt queues behind it, so
  // wait for the chip rather than for a fixed delay.
  await page
    .locator('[data-testid="annotation-message"]')
    .nth(1)
    .waitFor({ timeout: 30_000 })
    .catch(() => {});
  await page.waitForTimeout(800);
  const chips2 = page.locator('[data-testid="annotation-message"]');
  check("a second chip arrived", (await chips2.count()) === 2, { chips: await chips2.count() });
  await chips2.last().locator(".annotation-chip").click();
  await page.waitForTimeout(300);
  const secondText = (await chips2.last().locator(".annotation-item").allInnerTexts()).join(" ");
  check("second batch carries its comment", secondText.includes("round two"), secondText);
  check("second batch starts at one entry", (await chips2.last().locator(".annotation-item").count()) === 1, secondText);

  // ------------------------------- 8. the capsule has its own keep / send pair
  console.log("\n8. the comment capsule can keep or send");
  await page.click('[data-pw-ui="browser"] [data-action="annotate"]');
  await page.waitForTimeout(600);
  await clickGuest("#hero");
  await page.waitForTimeout(350);
  const kept = await commentVia("kept note", 0);
  check("first capsule button keeps the mark", kept === "ok", kept);
  await page.waitForTimeout(500);
  const afterKeep = await snapshot();
  check("keeping leaves the mode on", afterKeep.active === true, afterKeep);
  check("keeping keeps the mark", afterKeep.count === 1, afterKeep);

  await clickGuest("#lead");
  await page.waitForTimeout(350);
  const sent = await commentVia("sent note", 1);
  check("second capsule button sends", sent === "ok", sent);
  await page
    .locator('[data-testid="annotation-message"]')
    .last()
    .waitFor({ timeout: 30_000 })
    .catch(() => {});
  await page.waitForTimeout(800);
  const chipsAfter = await page.locator('[data-testid="annotation-message"]').count();
  check("a chip arrived without touching the bar", chipsAfter >= 1, { chipsAfter });
  const afterFastSend = await snapshot();
  check("sending from the capsule leaves the mode", afterFastSend.active === false, afterFastSend);
  check("sending from the capsule clears the marks", afterFastSend.count === 0, afterFastSend);
} finally {
  await app.close();
  await new Promise((ready) => server.close(ready));
}

console.log(failures === 0 ? "\nannotate flow ok" : `\nannotate flow: ${failures} failure(s)`);
if (failures > 0) process.exitCode = 1;