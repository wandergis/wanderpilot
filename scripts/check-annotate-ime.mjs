import { createServer } from "node:http";
import { rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "annotate-ime-data");
await rm(dataDir, { recursive: true, force: true });

const html = `<!doctype html><html><head><meta charset="utf-8"><title>IME probe</title>
<style>body{font-family:Georgia,serif;margin:0;padding:48px}h1{font-size:40px}</style>
</head><body><main><h1 id="hero">A quieter workbench</h1>
<p class="lead">Choose a card.</p></main></body></html>`;
const server = createServer((_q, r) => {
  r.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  r.end(html);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/p.html`;

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    // Without this, a running agent makes teardown open the quit-confirm dialog
    // and app.close() waits on it forever.
    WANDERPILOT_CONFIRM_QUIT: "off",
  },
});
const page = await app.firstWindow();
const invoke = (m, ...a) =>
  page.evaluate(([n, v]) => window.workbenchBridge.invoke(n, ...v), [m, a]);

const problems = [];
const ok = (cond, msg) => { if (!cond) problems.push(msg); };

try {
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.locator('.panel-tab[data-panel="browser.panel"]').click();
  await page.waitForSelector('[data-pw-ui="browser"]', { timeout: 15_000 });
  await page.fill('[data-pw-ui="browser"] [data-role="address"]', url);
  await page.press('[data-pw-ui="browser"] [data-role="address"]', "Enter");
  await page.waitForTimeout(2500);

  await page.click('[data-pw-ui="browser"] [data-action="annotate"]');
  await page.waitForTimeout(600);

  // Pick the heading, which opens the comment card.
  await invoke("browser:evaluate", `(() => {
    const el = document.querySelector("#hero");
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: r.left + 6, clientY: r.top + 6 }));
    return "moved";
  })()`);
  await page.waitForTimeout(300);
  await invoke("browser:evaluate", `(() => {
    const el = document.querySelector("#hero");
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + 6, clientY: r.top + 6 }));
    return "clicked";
  })()`);
  await page.waitForTimeout(600);

  // --- Test 1: Enter during IME composition must not commit ---
  const ime = await invoke("browser:evaluate", `(() => {
    const inputs = [...document.querySelectorAll("input")].filter((i) => i.type === "text");
    const input = inputs.find((i) => i.offsetParent !== null);
    if (!input) return { found: false };
    input.focus();
    input.value = "";

    const snap = () => (window.__wanderAnnotate.snapshot?.() ?? {}).count ?? null;
    const before = snap();

    // A keydown with isComposing=true is what the IME sends when Enter accepts a
    // candidate. Simulate exactly that.
    const composing = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    Object.defineProperty(composing, "isComposing", { value: true });
    input.dispatchEvent(composing);

    const afterComposing = snap();

    // Now a real Enter: no composition, should commit.
    input.value = "looks good";
    const plain = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input.dispatchEvent(plain);
    const afterPlain = snap();

    return {
      found: true,
      beforeCount: before,
      afterComposingCount: afterComposing,
      afterPlainCount: afterPlain,
    };
  })()`);
  console.log("IME test:", JSON.stringify(ime));

  if (!ime.found) {
    problems.push("could not find the annotation comment input");
  } else {
    ok(
      ime.afterComposingCount === ime.beforeCount,
      `Enter during IME composition committed the annotation (${ime.beforeCount} -> ${ime.afterComposingCount})`,
    );
    ok(
      ime.afterPlainCount > ime.beforeCount,
      `a plain Enter did not commit (${ime.beforeCount} -> ${ime.afterPlainCount})`,
    );
  }

  // --- Test 2 (before sending): a page marker reopens the card for editing ---
  const reopen = await invoke("browser:evaluate", `(() => {
    const marker = document.querySelector("[data-wander-marker]");
    if (!marker) return { found: false, markers: 0 };
    marker.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    const input = [...document.querySelectorAll("input")]
      .find((i) => i.offsetParent !== null && i.type === "text");
    return { found: true, cardOpen: Boolean(input), value: input ? input.value : null, title: marker.title, role: marker.getAttribute("role") };
  })()`);
  console.log("reopen:", JSON.stringify(reopen));
  if (!reopen.found) {
    problems.push("no page marker rendered for a committed annotation");
  } else {
    ok(reopen.cardOpen, "clicking the page marker did not reopen the comment card");
    ok(Boolean(reopen.title), "the marker has no title, so nothing advertises that it can be edited");
    ok(reopen.role === "button", `the marker is not exposed as a button (role=${reopen.role})`);
    ok(reopen.value === "looks good", `the card opened with "${reopen.value}", not the saved comment`);

    // Edit it, then confirm the stored comment changed.
    const edited = await invoke("browser:evaluate", `(() => {
      const input = [...document.querySelectorAll("input")]
        .find((i) => i.offsetParent !== null && i.type === "text");
      input.value = "edited after the fact";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      return window.__wanderAnnotate.exportJSON();
    })()`);
    const comment = Array.isArray(edited) ? edited[0]?.comment : undefined;
    console.log("after edit:", JSON.stringify(comment));
    ok(comment === "edited after the fact", `editing did not persist: "${comment}"`);
  }

  // --- Test 3: send it, then check the bubble's alignment ---
  await page.click('[data-pw-ui="browser"] [data-action="annotate-send"]');
  await page.waitForTimeout(2500);

  // A plain user message in the same conversation, as the reference axis. The
  // annotation must sit on the same right edge as this one.
  const box = page.locator(".composer textarea, .composer [contenteditable=true]").first();
  await box.click();
  await box.fill("plain reference message");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(2500);

  const layout = await page.evaluate(() => {
    const all = [...document.querySelectorAll('[data-testid="user-message"]')];
    const plainArt = all.find((a) => a.textContent?.includes("plain reference message"));
    const plainBubble = plainArt?.querySelector(".user-bubble");
    const article = all.filter((a) => a.querySelector(".annotation-chip")).pop();
    const bubble = article?.querySelector(".user-bubble");
    const stack = article?.querySelector(".user-stack");
    if (!article || !bubble || !stack) return { found: false };
    const b = bubble.getBoundingClientRect();
    const s = stack.getBoundingClientRect();
    const art = article.getBoundingClientRect();
    const cs = getComputedStyle(bubble);
    return {
      found: true,
      rightGap: Math.round(s.right - b.right),
      articleGap: Math.round(art.right - b.right),
      stackAlign: getComputedStyle(stack).alignItems,
      bubbleW: Math.round(b.width),
      stackW: Math.round(s.width),
      border: cs.borderTopWidth,
      background: cs.backgroundColor,
      radius: cs.borderTopLeftRadius,
      hasChip: Boolean(article.querySelector(".annotation-chip")),
      plainRight: plainBubble ? Math.round(plainBubble.getBoundingClientRect().right) : null,
      annotationRight: Math.round(b.right),
      plainW: plainBubble ? Math.round(plainBubble.getBoundingClientRect().width) : null,
    };
  });
  console.log("layout:", JSON.stringify(layout));

  if (!layout.found) {
    problems.push("no user message with a bubble found after sending");
  } else {
    ok(layout.hasChip, "the annotation chip did not render");
    ok(layout.rightGap <= 1, `bubble is ${layout.rightGap}px from the stack's right edge (should be flush right)`);
    // Primary assertion: the bubble sits flush against the right edge of its own
    // row, and the row itself is right-aligned. Independent of whether a reference
    // message made it into the transcript.
    ok(layout.stackAlign === "flex-end", `.user-stack aligns ${layout.stackAlign}, not flex-end`);
    if (layout.plainRight !== null) {
      ok(
        Math.abs(layout.annotationRight - layout.plainRight) <= 2,
        `annotation bubble right edge (${layout.annotationRight}) differs from a plain user bubble (${layout.plainRight})`,
      );
    } else {
      console.log("  · no plain reference bubble (agent still running); checked the row axis instead");
    }
    ok(layout.border !== "0px", `bubble has no border (${layout.border})`);
    ok(layout.background !== "rgba(0, 0, 0, 0)", `bubble has no background (${layout.background})`);
    ok(layout.radius !== "0px", `bubble has no radius (${layout.radius})`);
  }

  // --- Test 3: expanding must still go flush left and full width ---
  await page.click(".annotation-chip");
  await page.waitForTimeout(500);
  const expanded = await page.evaluate(() => {
    const article = [...document.querySelectorAll('[data-testid="user-message"]')]
      .find((a) => a.querySelector(".annotation-chip"));
    const stack = article?.querySelector(".user-stack");
    const list = article?.querySelector(".annotation-list");
    if (!stack || !list) return { found: false };
    return {
      found: true,
      align: getComputedStyle(stack).alignItems,
      stackW: Math.round(stack.getBoundingClientRect().width),
      articleW: Math.round(article.getBoundingClientRect().width),
      bubbleW: Math.round(article.querySelector(".user-bubble")?.getBoundingClientRect().width ?? 0),
      listVisible: list.getBoundingClientRect().height > 0,
    };
  });
  console.log("expanded:", JSON.stringify(expanded));
  if (!expanded.found) {
    problems.push("the annotation list did not open");
  } else {
    ok(expanded.align === "flex-start", `expanded stack aligns ${expanded.align}, not flex-start`);
    ok(
      expanded.stackW > expanded.articleW * 0.9,
      `expanded stack is only ${expanded.stackW}px of ${expanded.articleW}px`,
    );
    ok(
      expanded.bubbleW > expanded.articleW * 0.9,
      `expanded bubble is only ${expanded.bubbleW}px of ${expanded.articleW}px`,
    );
  }

  const image = await app.evaluate(async ({ BrowserWindow }) => {
    return (await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString("base64");
  });
  await writeFile("/tmp/annotate-bubble.png", Buffer.from(image, "base64"));
  console.log("screenshot: /tmp/annotate-bubble.png");
} finally {
  await app.close();
  server.close();
}

if (problems.length > 0) {
  for (const p of problems) console.error("  ✗", p);
  process.exit(1);
}
console.log("annotate ok: IME guard holds, bubble is right-aligned inside a real bubble");
