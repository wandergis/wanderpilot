import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Cross-project switching must not restart Pi. A turn keeps streaming in the
 * project you leave, the sidebar keeps its running dot, and opening a session
 * in another project is a direct engine switch rather than "switch folder,
 * then pick a conversation".
 */
const root = resolve(import.meta.dirname, "..");
const other = join(root, ".workbench", "cross-project-other");
const dataDir = join(root, ".workbench", "cross-project-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await rm(other, { recursive: true, force: true });
await mkdir(other, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(other, "README.md"), "# Other project\n\nCross-project fixture.\n");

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

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("PAGEERROR", error.message));
  const invoke = (method, ...args) =>
    page.evaluate(
      ([name, values]) => window.workbenchBridge.invoke(name, ...values),
      [method, args],
    );
  const snapshot = () => invoke("snapshot");
  const projectSessions = (path) => invoke("workspace:sessions", path);

  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const first = await snapshot();
  const a0 = first.activeSessionId;
  assert(a0, "workspace A has an active session");

  await page.fill(
    '[data-testid="composer-input"]',
    "Use the bash tool to run exactly sleep 15, then reply with exactly: slow done.",
  );
  await page.click('button[aria-label="Send"]');
  await page.waitForFunction(() => document.querySelector(".send-button.stop") !== null, undefined, {
    timeout: 30_000,
  });
  console.log("A turn running", { session: a0 });

  const toB = Date.now();
  await invoke("workspace:switch", other);
  const switchToB = Date.now() - toB;
  const stateB = await invoke("workspace:state");
  assert.equal(resolve(stateB.cwd), resolve(other), "switched to project B");

  const foreign = await projectSessions(root);
  const a0Row = foreign.find((session) => session.id === a0);
  assert(a0Row?.running === true, "project A session still reports running from project B");
  console.log("cross-project running indicator", { switchToB, running: a0Row.running });

  // Switching a session must not collapse the project we just left: its live
  // row has to stay visible with the running dot while B owns the transcript.
  const projectA = page
    .locator('[data-pw-ui="sessions"] [data-testid="project-row"]')
    .filter({ hasText: basename(root) });
  assert.equal(
    await projectA.getAttribute("data-open"),
    "true",
    "the project left behind stays expanded after the switch",
  );
  await page.waitForSelector('[data-pw-ui="sessions"] .s-live', { timeout: 10_000 });
  await page.screenshot({
    path: join(evidence, "144-cross-project-running.png"),
    fullPage: true,
  });

  await page.fill('[data-testid="composer-input"]', "Reply with exactly: ok");
  await page.click('button[aria-label="Send"]');
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 120_000,
  });
  const stateB2 = await snapshot();
  const b1 = stateB2.activeSessionId;
  assert(b1 && b1 !== a0, "project B has its own session");

  const toA = Date.now();
  await invoke("workspace:open-session", root, a0);
  const backToA = Date.now() - toA;
  const stateA = await snapshot();
  assert.equal(stateA.activeSessionId, a0, "jumped straight back to session A0");
  assert(backToA < 5000, `returning to a live session is direct (${backToA} ms)`);

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const rows = await projectSessions(root);
    if (rows.find((session) => session.id === a0)?.running === false) break;
    await wait(1000);
  }
  await wait(800);
  const interrupted = await page.locator('[data-testid="interrupted-turn"]').count();
  assert.equal(interrupted, 0, "switching away did not interrupt the running turn");
  const transcript = await page.locator('[data-testid="message-list"]').innerText();
  assert(/slow done/i.test(transcript), "the slow turn finished with its answer");

  const toBAgain = Date.now();
  await invoke("workspace:open-session", other, b1);
  const reopenB = Date.now() - toBAgain;
  const stateB3 = await snapshot();
  assert.equal(stateB3.activeSessionId, b1, "reopened project B session");
  assert(reopenB < 5000, `reopening a warm session is direct (${reopenB} ms)`);
  console.log("cross-project switches", { switchToB, backToA, reopenB });

  // The overview reloads eight services behind a 320 ms debounce; give it a
  // beat so the evidence shows the new workspace instead of the old data.
  await wait(2500);
  const overview = (await page.locator('[data-pw-ui="overview"]').innerText()).replace(
    /\n+/g,
    " | ",
  );
  assert(overview.includes("Reply with exactly: ok"), "overview follows the active project");
  console.log("overview after reopen", overview.slice(0, 220));
  await page.screenshot({
    path: join(evidence, "145-cross-project-switch.png"),
    fullPage: true,
  });
  console.log("CROSS PROJECT PASS");
} finally {
  await app.close();
}
