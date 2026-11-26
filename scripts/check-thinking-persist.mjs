#!/usr/bin/env node
/**
 * The thinking level survives a restart.
 *
 * It did not: the composer's picker called `agent:thinking`, which reached only the
 * live session. Nothing wrote it to settings, so every launch — and every reinstall,
 * which is the same thing to this file — put the model back on `off`. A reasoning
 * model then answered without reasoning, and nothing said why.
 *
 * The check drives the real IPC and the real settings file, because the bug was in
 * the gap between them.
 */
import { join, resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { _electron as electron } from "playwright";
import { MAGPIE, makeWorkspace, seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "thinking-persist");
const workspace = await makeWorkspace("thinking");

// A model that can think: a level is meaningless on one that cannot, and the picker
// would refuse to set it — which would make this check pass for the wrong reason.
const reasoning = {
  ...MAGPIE,
  models: MAGPIE.models.map((model) => ({ ...model, reasoning: true })),
};
await seedProviders(dataDir, { provider: reasoning });

let failures = 0;
const check = (label, condition, detail) => {
  if (condition) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
  }
};

const launch = () =>
  electron.launch({
    args: [join(root, "apps", "desktop")],
    cwd: workspace,
    env: {
      ...process.env,
      WANDERPILOT_DATA_DIR: dataDir,
      WANDERPILOT_CWD: workspace,
      WANDERPILOT_NATIVE: "off",
      WANDERPILOT_CONFIRM_QUIT: "off",
    },
  });

const context = (page) => page.evaluate(() => window.workbenchBridge.invoke("agent:context"));

console.log("\n1. choosing a level writes it to settings");
let app = await launch();
let page = await app.firstWindow();
try {
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const before = await context(page);
  check("a fresh profile starts with thinking off", before.thinkingLevel === "off", before);

  await page.evaluate(() => window.workbenchBridge.invoke("agent:thinking", "high"));
  await page.waitForTimeout(400);
  check("the level takes effect immediately", (await context(page)).thinkingLevel === "high");
} finally {
  await app.close();
}

const settings = JSON.parse(await readFile(join(dataDir, "settings.json"), "utf8"));
check("the level is in settings.json", settings.thinking === "high", settings.thinking);

console.log("\n2. a restart restores it");
app = await launch();
page = await app.firstWindow();
try {
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const after = await context(page);
  check("the level comes back after a restart", after.thinkingLevel === "high", after);
} finally {
  await app.close();
}

console.log(failures === 0 ? "\nthinking persists ok" : `\nthinking persists: ${failures} failure(s)`);
if (failures > 0) process.exitCode = 1;
