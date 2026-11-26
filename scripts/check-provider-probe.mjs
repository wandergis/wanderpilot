#!/usr/bin/env node
/**
 * Verifies the two rules the model-list probe has to obey.
 *
 * 1. **It runs once per app run.** The settings overlay is opened, closed and
 *    reopened constantly; re-probing on each visit cost a network round-trip per
 *    provider for a fact that hardly changes, and an answer landing late made the
 *    page shift under the reader. Opening settings three times in one run must
 *    therefore produce exactly one probe.
 *
 * 2. **It never writes.** A saved model list belongs to whoever typed it. A probe
 *    that answered differently once must not replace it; that is reported instead,
 *    and applying is a separate click.
 *
 * The probe verdict is module state, not something visible in the DOM, so the
 * settings module exposes `window.__wanderModelProbe()` for this script.
 */
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "provider-probe");

let failures = 0;
const check = (label, condition, detail) => {
  if (condition) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
  }
};

const launch = async () => {
  const app = await electron.launch({
    args: [join(root, "apps", "desktop")],
    cwd: root,
    env: {
      ...process.env,
      WANDERPILOT_DATA_DIR: dataDir,
      WANDERPILOT_CWD: root,
      WANDERPILOT_NATIVE: "off",
      WANDERPILOT_CONFIRM_QUIT: "off",
      WANDERPILOT_DIALOG_TIMEOUT_MS: "1500",
    },
  });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  return { app, page };
};

/** Opens settings, waits for the probe to settle, and reads the module state. */
const openSettings = async (page) => {
  await page.evaluate(() => window.workbenchBridge.invoke("commands:invoke", "settings.open", "{}"));
  // The probe is fire-and-forget; give it its round-trip before reading.
  await page.waitForTimeout(2500);
  const state = await page.evaluate(() =>
    window.__wanderModelProbe ? window.__wanderModelProbe() : "no-hook",
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  return state;
};

await seedProviders(dataDir);
const first = await launch();
let savedModels;
try {
  const before = await first.page.evaluate(() =>
    window.workbenchBridge.invoke("commands:invoke", "providers.list", "{}"),
  );
  savedModels = JSON.stringify(before?.data ?? []);

  console.log("\n1. one probe per app run");
  const one = await openSettings(first.page);
  check("the first visit probes", one?.state === "done", one);
  check("exactly one probe was sent", one?.probes === 1, one);
  const two = await openSettings(first.page);
  const three = await openSettings(first.page);
  check("a second visit does not probe again", two?.state === "done", two);
  check("a third visit does not probe again", three?.state === "done", three);
  // `done` alone would also be true if it probed again; the drift payload being
  // identical is what shows the result was reused rather than recomputed.
  check("still exactly one probe after three visits", three?.probes === 1, three);
  check(
    "the result is reused, not recomputed",
    JSON.stringify(one?.drift) === JSON.stringify(three?.drift),
    { first: one?.drift, third: three?.drift },
  );

  console.log("\n2. probing never writes the saved list");
  const after = await first.page.evaluate(() =>
    window.workbenchBridge.invoke("commands:invoke", "providers.list", "{}"),
  );
  check("the saved providers are untouched", JSON.stringify(after?.data ?? []) === savedModels);

  // And a direct probe on its own must not write either — the UI could be closed.
  const direct = await first.page.evaluate(() =>
    window.workbenchBridge.invoke("commands:invoke", "providers.refresh-models", "{}"),
  );
  const afterDirect = await first.page.evaluate(() =>
    window.workbenchBridge.invoke("commands:invoke", "providers.list", "{}"),
  );
  check("an unqualified probe reports but does not apply", direct?.data?.applied === false, direct?.data);
  check("and the store is still untouched", JSON.stringify(afterDirect?.data ?? []) === savedModels);
} finally {
  await first.app.close();
}

// A restart is a new run, so the probe is allowed — and expected — once more.
const second = await launch();
try {
  console.log("\n3. a restart counts as a new run");
  const beforeOpen = await second.page.evaluate(() =>
    window.__wanderModelProbe ? window.__wanderModelProbe() : "no-hook",
  );
  check("nothing is carried over from the previous run", beforeOpen === "no-hook", beforeOpen);
  const afterOpen = await openSettings(second.page);
  check("the first visit after a restart probes", afterOpen?.state === "done", afterOpen);
  check("and it is the first probe of that run", afterOpen?.probes === 1, afterOpen);
} finally {
  await second.app.close();
}

console.log(failures === 0 ? "\nprovider probe ok" : `\nprovider probe: ${failures} failure(s)`);
if (failures > 0) process.exitCode = 1;
