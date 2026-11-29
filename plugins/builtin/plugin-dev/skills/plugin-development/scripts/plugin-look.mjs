#!/usr/bin/env node
/**
 * Screenshots (or evaluates in) the running WanderPilot window, over CDP.
 *
 * Why this ships with the skill instead of living in the docs as a snippet: the CDP
 * handshake is about forty lines of protocol plumbing — connect, match message ids,
 * await the reply — and every plugin author would rewrite it slightly wrong. The
 * docs used to carry a partial version that could take a screenshot and nothing else.
 *
 * No dependencies. `fetch`, `WebSocket` and `Buffer` are Node built-ins; Playwright is
 * not needed and is not assumed to be installed.
 *
 * The app opens a debug port on 9333 by default — no setup. Not 9222 or 9229: those
 * belong to Chrome and Node, and a debug port that resolves to the wrong process is
 * worse than none. Override with WANDERPILOT_CDP_PORT, or disable with
 * WANDERPILOT_CDP_PORT=0.
 *
 * Then:
 *
 *   node plugin-look.mjs --shot /tmp/my-plugin.png
 *   node plugin-look.mjs --eval 'document.querySelector("[data-plugin]")?.getBoundingClientRect().width'
 *   node plugin-look.mjs --click '[data-panel="my.panel"]' --shot after.png
 *
 * Exit codes: 0 ok, 1 the app is not reachable on that port, 2 bad usage.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};

/**
 * The app records the port it actually bound, because it no longer always takes
 * 9333 — a busy port moves the debugger to the next free one, and a tool that
 * kept knocking on 9333 would report "nothing listening" while the app sat there
 * perfectly debuggable.
 *
 * Read order: `--port` for an explicit answer, then the env var (which is also
 * what the app itself honours), then the recorded file, then the default.
 */
function recordedPort() {
  const dirs = [
    process.env.WANDERPILOT_DATA_DIR,
    // Packaged and dev runs keep app data in different places; try both rather
    // than making the caller know which one is running.
    join(homedir(), "Library/Application Support/WanderPilot/workbench"),
    join(homedir(), "Library/Application Support/wanderpilot/workbench"),
    join(homedir(), ".config/WanderPilot/workbench"),
  ].filter(Boolean);
  for (const dir of dirs) {
    try {
      const value = Number.parseInt(readFileSync(join(dir, "cdp-port"), "utf8").trim(), 10);
      if (Number.isFinite(value) && value > 0) return String(value);
    } catch {
      // Not there, or unreadable — try the next location.
    }
  }
  return undefined;
}

const port = arg("port", process.env.WANDERPILOT_CDP_PORT ?? recordedPort() ?? "9333");
const shotPath = arg("shot");
const expression = arg("eval");
const clickSelector = arg("click");
const waitMs = Number(arg("wait", "0"));

if (!shotPath && !expression && !clickSelector) {
  console.error("usage: node plugin-look.mjs --port <n> [--shot <png>] [--eval <js>] [--click <css>] [--wait <ms>]");
  process.exit(2);
}

/** The app must be started with a debug port — say so instead of hanging. */
let targets;
try {
  targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
} catch {
  console.error(`✗ nothing listening on 127.0.0.1:${port}`);
  console.error("  The app opens this by default; if it was disabled:");
  console.error(`    WANDERPILOT_CDP_PORT=${port} open -a WanderPilot`);
  process.exit(1);
}

const page = targets.find((t) => t.type === "page");
if (!page?.webSocketDebuggerUrl) {
  console.error("✗ no page target — the window may not be open yet");
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});

let nextId = 0;
/** Sends one CDP command and resolves its result. Replies are matched by id. */
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++nextId;
    const onMessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== id) return;
      ws.removeEventListener("message", onMessage);
      if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
      else resolve(msg.result);
    };
    ws.addEventListener("message", onMessage);
    ws.send(JSON.stringify({ id, method, params }));
  });

const evaluate = async (source) => {
  const result = await send("Runtime.evaluate", {
    expression: source,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text ?? "evaluation threw");
  }
  return result.result?.value;
};

try {
  if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));

  if (clickSelector) {
    // Real mouse events, not element.click() — a canvas or a drag surface only
    // responds to the pointer sequence, and dispatching it here is far more
    // reliable than driving the OS.
    const box = await evaluate(`
      (() => {
        const el = document.querySelector(${JSON.stringify(clickSelector)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()
    `);
    if (!box) throw new Error(`no element matches ${clickSelector}`);
    for (const type of ["mousePressed", "mouseReleased"]) {
      await send("Input.dispatchMouseEvent", {
        type, x: box.x, y: box.y, button: "left", clickCount: 1,
      });
    }
    console.log(`clicked ${clickSelector} at (${Math.round(box.x)}, ${Math.round(box.y)})`);
  }

  if (expression) {
    const value = await evaluate(expression);
    // An expression that already returns JSON text would come back double-escaped,
    // which is exactly the shape people paste back into a shell. Unwrap it.
    console.log(typeof value === "string" && /^[[{]/.test(value.trim())
      ? JSON.stringify(JSON.parse(value), null, 2)
      : JSON.stringify(value, null, 2));
  }

  if (shotPath) {
    const shot = await send("Page.captureScreenshot", { format: "png" });
    const bytes = Buffer.from(shot.data, "base64");
    writeFileSync(shotPath, bytes);
    console.log(`wrote ${shotPath} (${bytes.length} bytes)`);
  }
} catch (error) {
  console.error(`✗ ${error.message}`);
  process.exitCode = 1;
} finally {
  ws.close();
}