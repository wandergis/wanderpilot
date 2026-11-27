/**
 * Watches a real running turn and records which keystrokes end it.
 *
 * A unit test can cover the decision (abort-keys.test.ts does), but not the wiring:
 * whether the handler is installed at all, whether the bridge is reachable, whether
 * a keypress reaches the window listener. This drives an actual turn against a
 * deliberately slow local endpoint.
 *
 * What it caught:
 *   - Escape aborted whenever no overlay was open and nothing had called
 *     preventDefault, so dismissing a panel (git, memory, palette, processes,
 *     quick-open, search — none of which preventDefault) killed the turn too.
 *   - `window.workbenchBridge.invoke` is frozen, so counting aborts by patching it
 *     silently counted nothing; the observable status is the only honest signal.
 *
 * Run: node scripts/check-abort-keys.mjs
 */
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";
import { rm } from "node:fs/promises";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "abort-keys");
await rm(dataDir, { recursive: true, force: true });

// A deliberately slow OpenAI-compatible endpoint: enough to hold the turn in
// "running" for as long as the check needs, no model involved.
const server = createServer(async (req, res) => {
  const url = req.url ?? "";
  if (url.endsWith("/chat/completions")) {
    let body = "";
    for await (const chunk of req) body += chunk;
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const base = { id: "x", object: "chat.completion.chunk", created: 0, model: "fake" };
    res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "thinking" } }] })}\n\n`);
    // Hold the stream open; the turn stays running until it is aborted.
    await new Promise((r) => setTimeout(r, 120_000));
    res.end();
    return;
  }
  if (url.includes("/models")) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ data: [{ id: "fake-model", name: "Fake Model" }] }));
    return;
  }
  res.writeHead(404).end();
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const port = server.address().port;

const provider = {
  id: "fake",
  name: "Fake",
  icon: "generic",
  api: "openai-completions",
  baseUrl: `http://127.0.0.1:${port}/v1`,
  apiKey: "k",
  enabled: true,
  origin: "manual",
  models: [{ id: "fake-model", name: "Fake Model", contextWindow: 100000, maxTokens: 1000 }],
};

const app = await electron.launch({
  args: [join(root, "apps", "desktop")], cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir, { provider, model: { provider: "fake", id: "fake-model" } }),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    WANDERPILOT_CONFIRM_QUIT: "off",
  },
});
const page = await app.firstWindow();
const out = {};
try {
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(3000);

  const startTurn = async () => {
    const box = page.locator(".composer textarea, .composer [contenteditable=true]").first();
    await box.click();
    await box.fill("say something slowly");
    await page.keyboard.press("Enter");
    // Wait until the snapshot reports running.
    for (let i = 0; i < 40; i += 1) {
      const running = await page.evaluate(async () => {
        const s = await window.workbenchBridge.invoke("snapshot");
        return s?.status === "running";
      });
      if (running) return true;
      await page.waitForTimeout(250);
    }
    return false;
  };

  const running = await startTurn();
  if (!running) {
    console.error("  ✗ the turn never reached running; nothing was tested");
    process.exitCode = 1;
  }

  if (running) {
    const isRunning = () =>
      page.evaluate(async () => (await window.workbenchBridge.invoke("snapshot"))?.status === "running");

    const tryKey = async (label, keys, prep) => {
      if (!(await isRunning())) {
        // The previous key stopped it; restart to test the next one.
        await startTurn();
      }
      // Blur the composer first: a real user pressing Cmd+. is not typing, and the
      // editableTarget guard is deliberately absolute.
      await page.evaluate(() => document.activeElement?.blur?.());
      await page.mouse.click(400, 400);
      // prep runs after the click, or the click would clear a selection prep made.
      if (prep) await prep();
      // Record what the window saw, to tell "handler never fired" from "handler
      // fired but was blocked".
      await page.evaluate(() => {
        window.__lastKey = null;
        if (window.__keyProbe) window.removeEventListener("keydown", window.__keyProbe, true);
        window.__keyProbe = (e) => {
          window.__lastKey = {
            key: e.key, meta: e.metaKey, ctrl: e.ctrlKey, shift: e.shiftKey,
            defaultPrevented: e.defaultPrevented,
            editable: Boolean(e.target?.closest?.("input, textarea, select, [contenteditable='true']")),
            selLen: String(getSelection() ?? "").length,
            focus: document.activeElement?.tagName,
          };
        };
        window.addEventListener("keydown", window.__keyProbe, true);
      });
      await page.keyboard.press(keys);
      await page.waitForTimeout(600);
      out[label] = {
        result: (await isRunning()) ? "still-running" : "aborted",
        seen: await page.evaluate(() => window.__lastKey),
      };
    };

    await tryKey("escape", "Escape");
    await tryKey("escapeWithSelection", "Escape", () =>
      page.evaluate(() => {
        const r = document.createRange();
        r.selectNodeContents(document.querySelector(".sidebar") ?? document.body);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
      }));
    await page.evaluate(() => getSelection().removeAllRanges());
    await tryKey("ctrlCNoSelection", "Control+c");
    await tryKey("ctrlCWithSelection", "Control+c", () =>
      page.evaluate(() => {
        // Select the transcript, which always has text. A range over a container
        // with only layout children yields an empty selection, which would make
        // this case test the opposite of what it claims.
        const el =
          document.querySelector(".message-list") ??
          document.querySelector("main") ??
          document.body;
        const r = document.createRange();
        r.selectNodeContents(el);
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
        return String(sel).length;
      }));
    await page.evaluate(() => getSelection().removeAllRanges());
    await tryKey("modDot", "Meta+.");
  }
  const expect = {
    escape: "still-running",
    escapeWithSelection: "still-running",
    ctrlCNoSelection: "aborted",
    ctrlCWithSelection: "still-running",
    modDot: "aborted",
  };
  let failed = 0;
  for (const [name, want] of Object.entries(expect)) {
    const got = out[name]?.result;
    if (got !== want) {
      console.error(`  ✗ ${name}: expected ${want}, got ${got}`);
      failed += 1;
    }
  }
  if (failed > 0) process.exitCode = 1;
  else console.log("abort keys ok: Escape never aborts, mod+. and a bare Ctrl+C do, Ctrl+C with a selection copies");
} finally {
  await app.close();
  server.close();
}
