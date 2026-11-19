import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

/**
 * Proves that two conversations can stream at the same time: turn A keeps
 * running in the background while turn B completes, and switching back to A
 * neither interrupts it nor loses its transcript.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "parallel-sessions-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(evidence, { recursive: true });

const logs = [];
async function launch() {
  const app = await electron.launch({
    args: [join(root, "apps", "desktop")],
    cwd: root,
    env: {
      ...process.env,
      PI_WORKBENCH_DATA_DIR: dataDir,
      PI_WORKBENCH_CWD: root,
      PI_WORKBENCH_NATIVE: "off",
      OPENAI_BASE_URL: "http://127.0.0.1:3425/v1",
      OPENAI_API_KEY: "magpie",
    },
  });
  const page = await app.firstWindow();
  page.on("console", (message) => {
    if (message.type() === "error") logs.push(message.text());
  });
  page.on("pageerror", (error) => logs.push(String(error)));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);
  return { app, page, invoke };
}

let firstId;
let secondId;
let app = await launch();
try {
  const { page, invoke } = app;
  const input = '[data-testid="composer-input"]';
  const send = async (text) => {
    await page.fill(input, text);
    await page.press(input, "Enter");
  };

  await send("Use the bash tool to run exactly: sleep 30. Then reply with just: A done.");
  await page.waitForSelector(".send-button.stop", { timeout: 60_000 });
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="sessions"] .s-item.running').length === 1,
    undefined,
    { timeout: 30_000 },
  );
  const first = (await invoke("sessions:list")).find((session) => session.running);
  assert(first?.id, "session A is marked running");
  firstId = first.id;
  console.log(`session A running · ${first.id}`);

  await invoke("sessions:create");
  const fresh = await invoke("snapshot");
  secondId = fresh.activeSessionId;
  assert(secondId && secondId !== first.id, "a new conversation became active");
  console.log(`session B active · ${secondId}`);

  await send("Reply with just: B done.");
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid="assistant-message"]')].some((node) =>
        node.textContent?.includes("B done"),
      ),
    undefined,
    { timeout: 240_000 },
  );
  console.log("session B finished while session A was still streaming");

  const during = await invoke("sessions:list");
  const stillRunning = during.find((session) => session.id === first.id);
  assert(stillRunning?.running, "session A keeps running in the background");
  assert(
    (await page.locator('[data-pw-ui="sessions"] .s-item.running').count()) === 1,
    "the sidebar still marks session A as running",
  );
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="overview"] .ov-live').length === 0,
    undefined,
    { timeout: 15_000 },
  );
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(evidence, "120-parallel-background-running.png") });

  await invoke("sessions:select", first.id);
  await page.waitForSelector(".send-button.stop", { timeout: 15_000 });
  const interrupted = await invoke("sessions:list");
  assert(
    interrupted.find((session) => session.id === first.id)?.running,
    "switching back does not stop the running turn",
  );
  console.log("switch to A kept its turn alive");

  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid="assistant-message"]')].some((node) =>
        node.textContent?.includes("A done"),
      ),
    undefined,
    { timeout: 240_000 },
  );
  assert(
    (await page.locator('[data-testid="tool-card"], [data-testid="tool-run"]').count()) > 0,
    "session A transcript keeps its tool call",
  );
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="overview"] .ov-live').length === 0,
    undefined,
    { timeout: 15_000 },
  );
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(evidence, "121-parallel-switch-back.png") });
  console.log("session A finished with its tool call transcript intact");

  await invoke("sessions:select", secondId);
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid="assistant-message"]')].some((node) =>
        node.textContent?.includes("B done"),
      ),
    undefined,
    { timeout: 30_000 },
  );
  console.log("session B transcript is intact after switching back");
} catch (error) {
  if (logs.length > 0) console.error(logs.slice(-10).join("\n"));
  throw error;
} finally {
  await app.app.close();
}

// A relaunch has no live engines: opening a conversation must boot it from the
// session file, which is the `initialSessionId` path.
app = await launch();
try {
  const { page, invoke } = app;
  await invoke("sessions:select", firstId);
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid="assistant-message"]')].some((node) =>
        node.textContent?.includes("A done"),
      ),
    undefined,
    { timeout: 60_000 },
  );
  assert(
    (await page.locator('[data-testid="tool-card"], [data-testid="tool-run"]').count()) > 0,
    "a relaunch rehydrates the tool call from the session file",
  );
  console.log("relaunch boots a cold engine from the session file");
} finally {
  await app.app.close();
}
