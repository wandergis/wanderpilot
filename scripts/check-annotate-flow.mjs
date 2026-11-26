/**
 * End-to-end walk through the annotation feature, driven through the real UI.
 *
 * `check-browser-annotate.mjs` reaches into the guest page with `browser:evaluate`
 * to synthesise clicks. That proves the injected script works, but it skips the
 * panel: the bar's count, the two-step clear, the list popover and the send button
 * are never exercised as a person would use them. This script clicks the panel, so
 * a broken button is a failing check rather than something only a human notices.
 *
 * ## One scene per run
 *
 * Every section gets its own app launch. That is slower per section but the whole
 * script is faster and, more importantly, honest: a scene that sends a prompt must
 * wait for the model's turn to finish before the next one can be judged, and
 * chaining two of those in one process is what made this file flaky — a second
 * batch sent into a live turn becomes a queued prompt, which is a different
 * scenario and failed a third of the time before any of this was rewritten.
 *
 * Scenes also cannot contaminate each other: a leftover annotation, an armed clear
 * button or a half-open card from one cannot be read as a result by another.
 *
 * Use `--scene=<name>` to run one (or several, comma separated) while iterating.
 */
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");

const pageHtml = `<!doctype html><html><head><meta charset="utf-8"><title>Annotate</title>
<style>body{font-family:Georgia,serif;margin:0;padding:40px;background:#fbf7ef;color:#241f1a}
h1{font-size:28px;margin:0 0 14px}p{max-width:34ch;line-height:1.45}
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

let failures = 0;
const check = (label, condition, detail) => {
  if (condition) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
  }
};

/**
 * Boots the app on a fresh profile, opens the fixture page in the browser panel
 * and hands back the page plus a few helpers bound to it.
 */
const openScene = async (name) => {
  const app = await electron.launch({
    args: [join(root, "apps", "desktop")],
    cwd: root,
    env: {
      ...process.env,
      // A separate data directory per scene: sharing one means a screenshot or a
      // leftover provider from the previous run can change behaviour here.
      WANDERPILOT_DATA_DIR: await seedProviders(join(root, ".workbench", `annotate-${name}`)),
      WANDERPILOT_CWD: root,
      WANDERPILOT_NATIVE: "off",
      // Nothing can answer a quit dialog here; without this the harness hangs at
      // teardown whenever a turn is still running.
      WANDERPILOT_CONFIRM_QUIT: "off",
      // The model may ask a question mid-run and nothing here can answer it, so
      // let the dialog expire fast instead of holding the queue.
      WANDERPILOT_DIALOG_TIMEOUT_MS: "1500",
    },
  });

  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));

  const guest = (script) =>
    page.evaluate((code) => window.workbenchBridge.invoke("browser:evaluate", code), script);

  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.locator('.panel-tab[data-panel="browser.panel"]').click();
  await page.waitForSelector('[data-pw-ui="browser"]', { timeout: 15_000 });
  await page.fill('[data-pw-ui="browser"] [data-role="address"]', url);
  await page.press('[data-pw-ui="browser"] [data-role="address"]', "Enter");
  await page.waitForTimeout(2500);

  const tools = {
    app,
    page,
    guest,
    /** Click an element inside the guest page at its centre. */
    click: (selector) =>
      guest(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return "missing";
        const rect = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: rect.left + 8, clientY: rect.top + 8 }));
        el.click();
        return "clicked";
      })()`),
    /** Type into the comment capsule and commit it with Enter. */
    comment: (text) =>
      guest(`(() => {
        const input = document.querySelector('[data-wander-card] input');
        if (!input) return "no-card";
        input.value = ${JSON.stringify(text)};
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        return "ok";
      })()`),
    /** Fill the capsule and press one of its two buttons: 0 = keep, 1 = send now. */
    commentVia: (text, which) =>
      guest(`(() => {
        const input = document.querySelector('[data-wander-card] input');
        if (!input) return "no-card";
        input.value = ${JSON.stringify(text)};
        const buttons = document.querySelectorAll('[data-wander-card] button');
        if (buttons.length < 2) return "buttons:" + buttons.length;
        buttons[${which}].click();
        return "ok";
      })()`),
    snapshot: () => guest("window.__wanderAnnotate.snapshot()"),
    barCount: () => page.locator('[data-role="annotate-count"]').innerText(),
    listRows: () => page.locator('[data-role="annotate-list"] .b-annotate-item').count(),
    /** Enter annotate mode and wait for the injected script to be live. */
    startAnnotating: async () => {
      await page.click('[data-pw-ui="browser"] [data-action="annotate"]');
      await page.waitForTimeout(700);
    },
    close: async () => {
      await app.close();
    },
  };
  return tools;
};

/** Marks `pairs` (selector, comment) one after another, leaving each comment open. */
const markAll = async (t, pairs) => {
  for (const [selector, text] of pairs) {
    await t.click(selector);
    await t.page.waitForTimeout(350);
    check(`comment on ${selector}`, (await t.comment(text)) === "ok");
    await t.page.waitForTimeout(300);
  }
};

const scenes = {
  // ------------------------------------------------ picking, count, list, send
  async picking() {
    const t = await openScene("picking");
    try {
      await t.startAnnotating();
      check("bar appears in annotate mode", await t.page.locator('[data-role="annotate-bar"]').isVisible());

      // Empty batch: the button says so up front instead of answering a click
      // with a toast that covers itself.
      const send = t.page.locator('[data-action="annotate-send"]');
      check("send is disabled with nothing marked", await send.isDisabled());
      check("disabled send explains itself", Boolean(await send.getAttribute("title")));

      await markAll(t, [
        ["#hero", "make the heading smaller"],
        ["#lead", "tighten this paragraph"],
        ["#card", "this card needs a border"],
      ]);

      const three = await t.snapshot();
      check("three annotations recorded", three.count === 3, three);
      // The bar mirrors the guest's count through the host poll, so it can trail
      // the snapshot by a tick — wait for it rather than reading once.
      const barShows = await t.page
        .locator('[data-role="annotate-count"]')
        .filter({ hasText: "3" })
        .waitFor({ timeout: 5000 })
        .then(() => true)
        .catch(() => false);
      check("bar shows the count", barShows, await t.barCount());
      check("send enables once something is marked", await send.isEnabled());

      // A number alone does not say which block it belongs to; every recorded mark
      // keeps a quiet outline of its own.
      const resting = await t.guest(`(() => {
        const outlines = [...document.querySelectorAll('[data-wander-annotated]')].filter(
          (node) => getComputedStyle(node).display !== "none",
        );
        const first = outlines[0];
        return {
          count: outlines.length,
          style: first ? getComputedStyle(first).borderTopStyle : null,
          width: first ? getComputedStyle(first).borderTopWidth : null,
          fill: first ? getComputedStyle(first).backgroundColor : null,
        };
      })()`);
      check("every recorded mark keeps an outline", resting.count === 3, resting);
      check("resting outlines are dashed and unfilled", resting.style === "dashed" && resting.fill === "rgba(0, 0, 0, 0)", resting);

      // The follow box and the resting outlines are different statements, so the
      // follow one must not be dashed.
      const followStyle = await t.guest(`(() => {
        const box = document.querySelector('[data-wander-box]');
        return box ? getComputedStyle(box).borderTopStyle : null;
      })()`);
      check("the following outline stays solid", followStyle !== "dashed", { followStyle });

      // The count opens a list of what was picked.
      await t.page.click('[data-role="annotate-count"]');
      await t.page.waitForTimeout(400);
      check("list shows one row per annotation", (await t.listRows()) === 3, await t.listRows());
      const listText = await t.page.locator('[data-role="annotate-list"]').innerText();
      check("list shows the comment text", listText.includes("make the heading smaller"), listText.slice(0, 120));
      await t.page.screenshot({ path: "/tmp/annot-list.png" });
      // Point at a fourth element so the follow box (blue, solid) and the resting
      // outlines (amber, dashed) are on screen together — the whole point of
      // giving them different line styles.
      await t.guest(`(() => {
        const el = document.querySelector("#cta");
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: r.left + 5, clientY: r.top + 5 }));
        return 1;
      })()`);
      await t.page.waitForTimeout(500);
      await t.page.screenshot({ path: "/tmp/annot-outlines.png" });
    } finally {
      await t.close();
    }
  },

  // ------------------------------------------------------------ two-step clear
  async clear() {
    const t = await openScene("clear");
    try {
      await t.startAnnotating();
      await markAll(t, [
        ["#hero", "first"],
        ["#lead", "second"],
      ]);

      const clear = t.page.locator('[data-action="annotate-clear"]');
      await clear.click();
      await t.page.waitForTimeout(200);
      const armed = await clear.evaluate((node) => ({
        armed: node.classList.contains("armed"),
        title: node.getAttribute("title"),
      }));
      check("first click only arms", armed.armed === true, armed);
      check("arming does not delete anything", (await t.snapshot()).count === 2, await t.snapshot());

      await clear.click();
      await t.page.waitForTimeout(400);
      const cleared = await t.snapshot();
      check("second click clears everything", cleared.count === 0, cleared);
      check("still in annotate mode after clearing", cleared.active === true, cleared);
      check("send disables again after clearing", await t.page.locator('[data-action="annotate-send"]').isDisabled());
      // With nothing left, the label falls back to the picking hint rather than "0".
      check("bar falls back to the hint", !/\d/.test(String(await t.barCount())), await t.barCount());
    } finally {
      await t.close();
    }
  },

  // --------------------------------------------------------- arming expires
  async arming() {
    const t = await openScene("arming");
    try {
      await t.startAnnotating();
      await markAll(t, [["#hero", "first note"]]);

      const clear = t.page.locator('[data-action="annotate-clear"]');
      await clear.click();
      await t.page.waitForTimeout(3400);
      const expired = await clear.evaluate((node) => node.classList.contains("armed"));
      check("armed state expires after ~3s", expired === false, { expired });
      check("nothing was cleared by the timeout", (await t.snapshot()).count === 1, await t.snapshot());
    } finally {
      await t.close();
    }
  },

  // ----------------------------------------------------- the outline's two looks
  async outline() {
    const t = await openScene("outline");
    try {
      await t.startAnnotating();
      await t.click("#hero");
      await t.page.waitForTimeout(400);

      // Typing into the capsule must not steal the outline: move the pointer far
      // away and confirm the box still sits on the element being described.
      const held = await t.guest(`(() => {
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

      // Pinned and following are different statements, so they must look
      // different — otherwise two outlines at once is unreadable.
      const looks = await t.guest(`(() => {
        const box = document.querySelector('[data-wander-box]');
        if (!box) return null;
        const pinned = getComputedStyle(box).borderTopColor;
        document.activeElement?.blur();
        return new Promise((r) => requestAnimationFrame(() => {
          document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 2, clientY: 2 }));
          requestAnimationFrame(() => {
            const now = document.querySelector('[data-wander-box]');
            r({ pinned, following: now ? getComputedStyle(now).borderTopColor : null });
          });
        }));
      })()`);
      check(
        "pinned outline is amber, following outline is blue",
        looks?.pinned === "rgb(245, 158, 11)" && looks?.following === "rgb(59, 130, 246)",
        looks,
      );

      // With the card no longer holding focus, pointing at another block has to
      // move the outline again — that is the point of narrowing the freeze.
      const resumes = await t.guest(`(() => {
        const input = document.querySelector('[data-wander-card] input');
        input?.blur();
        // The blur handler defers its own read of activeElement, so the pinned
        // state flips one task later — move the pointer after that, not before.
        return new Promise((resolve) => setTimeout(() => {
          const el = document.querySelector("#lead");
          if (!el) return resolve({ moved: false });
          const rect = el.getBoundingClientRect();
          // Dispatch on the element: the handler reads event.target, and a
          // document-level dispatch would target document.
          el.dispatchEvent(
            new MouseEvent("mousemove", { bubbles: true, clientX: rect.left + 4, clientY: rect.top + 4 }),
          );
          requestAnimationFrame(() => {
            const box = document.querySelector('[data-wander-box]');
            const after = box?.getBoundingClientRect();
            resolve({
              moved: Boolean(after) && Math.abs(after.top - rect.top) < 3,
              boxTop: after ? Math.round(after.top) : null,
              targetTop: Math.round(rect.top),
              state: window.__wanderAnnotate.state(),
            });
          });
        }, 30));
      })()`);
      check("blurring the capsule lets the outline follow the pointer again", resumes.moved, resumes);

      // The comment itself must still land after all that focus juggling.
      await t.guest(`document.querySelector('[data-wander-card] input')?.click()`);
      check("the comment still commits after the outline dance", (await t.comment("after the dance")) === "ok");
      await t.page.waitForTimeout(300);
      check("the mark was recorded", (await t.snapshot()).count === 1, await t.snapshot());
    } finally {
      await t.close();
    }
  },

  // -------------------------------------------------------------------- send
  async send() {
    const t = await openScene("send");
    try {
      await t.startAnnotating();
      await markAll(t, [
        ["#hero", "first note"],
        ["#lead", "second note"],
      ]);

      const beforeSend = await t.snapshot();
      check("two annotations queued", beforeSend.count === 2, beforeSend);

      await t.page.click('[data-action="annotate-send"]');
      const chips = t.page.locator('[data-testid="annotation-message"]');
      await chips.first().waitFor({ timeout: 30_000 }).catch(() => {});
      check("a prompt arrived as an annotation chip", (await chips.count()) === 1, await chips.count());

      const chipLabel = await chips.last().locator(".annotation-chip-label").innerText();
      check("chip reports the batch size", chipLabel.includes("2"), chipLabel);

      await chips.last().locator(".annotation-chip").click();
      await t.page.waitForTimeout(300);
      const expanded = await chips.last().locator(".annotation-item").allInnerTexts();
      check("chip expands to two entries", expanded.length === 2, expanded);
      const expandedText = expanded.join(" ");
      check(
        "expanded view keeps both comments",
        expandedText.includes("first note") && expandedText.includes("second note"),
        expanded,
      );
      check(
        "expanded view keeps the selectors",
        expandedText.includes("#hero") && expandedText.includes("#lead"),
        expanded,
      );
      check(
        "expanded view keeps the element text",
        expandedText.includes("A quieter workbench") || expanded.some((row) => row.includes("Choose a card")),
        expanded,
      );
      await t.page.screenshot({ path: "/tmp/annot-chip.png" });

      const afterSend = await t.snapshot();
      check("sending clears the batch", afterSend.count === 0, afterSend);
      check("sending leaves annotate mode", afterSend.active === false, afterSend);
    } finally {
      await t.close();
    }
  },

  // ------------------------------------------- the capsule's keep / send pair
  async capsule() {
    const t = await openScene("capsule");
    try {
      await t.startAnnotating();

      await t.click("#hero");
      await t.page.waitForTimeout(350);
      check("first capsule button keeps the mark", (await t.commentVia("kept note", 0)) === "ok");
      await t.page.waitForTimeout(500);
      const afterKeep = await t.snapshot();
      check("keeping leaves the mode on", afterKeep.active === true, afterKeep);
      check("keeping keeps the mark", afterKeep.count === 1, afterKeep);

      // The second batch sends from the capsule, without touching the bar.
      await t.click("#lead");
      await t.page.waitForTimeout(350);
      check("second capsule button sends", (await t.commentVia("sent note", 1)) === "ok");

      const chips = t.page.locator('[data-testid="annotation-message"]');
      await chips.first().waitFor({ timeout: 30_000 }).catch(() => {});
      check("a chip arrived without touching the bar", (await chips.count()) >= 1, await chips.count());

      const afterFastSend = await t.snapshot();
      check("sending from the capsule leaves the mode", afterFastSend.active === false, afterFastSend);
      check("sending from the capsule clears the marks", afterFastSend.count === 0, afterFastSend);
    } finally {
      await t.close();
    }
  },
};

const requested = process.argv.find((arg) => arg.startsWith("--scene="));
const names = requested
  ? requested.slice("--scene=".length).split(",").map((name) => name.trim())
  : Object.keys(scenes);

for (const name of names) {
  const scene = scenes[name];
  if (!scene) {
    console.log(`unknown scene: ${name} (have: ${Object.keys(scenes).join(", ")})`);
    process.exitCode = 1;
    break;
  }
  console.log(`\n${name}`);
  await scene();
}

await new Promise((ready) => server.close(ready));

console.log(failures === 0 ? "\nannotate flow ok" : `\nannotate flow: ${failures} failure(s)`);
if (failures > 0) process.exitCode = 1;