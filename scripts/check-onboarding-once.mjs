#!/usr/bin/env node
/**
 * The first-run guide has to be a first-*run* guide.
 *
 * Three rules, each of which the previous implementation broke:
 *
 * 1. **A configured install never sees it.** A profile that already has a working
 *    provider is not a new user who needs to be shown where a key goes.
 * 2. **An unconfigured first launch sees it, promptly.** The old code waited for a
 *    *usable provider* to appear — which never happens on an empty profile — so the
 *    overlay arrived after a twenty-second deadline, long after the window looked
 *    ready.
 * 3. **Nothing after that.** Removing providers later, resetting a gateway or
 *    disabling one must not bring it back. Someone who has read the guide is not a
 *    new user, and a wizard appearing months later reads as a bug.
 *
 * Every launch here goes through `launchApp`, so the profile is prepared and
 * asserted before Electron starts. A check that wants no provider has to say
 * `empty: true`; that is the whole point of the helper.
 */
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { assertConfigured, launchApp } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "onboarding-once");

let failures = 0;
const check = (label, condition, detail) => {
  if (condition) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
  }
};

/** Launches and reports whether the guide opened, and how long it took. */
const probe = async (options) => {
  const { app, page } = await launchApp({
    root,
    dataDir,
    // Source launches skip the guide by default so `pnpm dev` is not blocked by it.
    env: { WANDERPILOT_ONBOARDING: "force" },
    ...options,
  });
  try {
    const started = Date.now();
    const shown = await page
      .locator('[data-pw-ui="onboarding"]')
      .first()
      .waitFor({ timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    return { shown, elapsed: Date.now() - started };
  } finally {
    await app.close();
  }
};

console.log("\n1. a configured install never sees the guide");
{
  const { shown } = await probe({ settings: {} });
  check("no guide while a usable provider exists", shown === false);
}

console.log("\n2. an unconfigured first launch sees it, promptly");
{
  const { shown, elapsed } = await probe({ empty: true });
  check("the guide appears", shown === true, { elapsed });
  // The old implementation answered a question it could not answer — "is there a
  // usable provider yet" — and always burned its full deadline first.
  check("it does not wait out the deadline", elapsed < 8000, { elapsed });
}

console.log("\n3. later launches stay quiet");
{
  // Reuse the profile from section 2 — it was shown the guide once. Clearing it
  // would make this a first launch again, which is the opposite of the question.
  // `empty` here would wipe the profile and make this a first launch again — the
  // exact opposite of the question. `seedProviders` is skipped so the profile stays
  // as section 2 left it: no provider, guide already shown.
  await assertConfigured(dataDir, { empty: true });
  const app = await electron.launch({
    args: [join(root, "apps", "desktop")],
    cwd: root,
    env: {
      ...process.env,
      WANDERPILOT_DATA_DIR: dataDir,
      WANDERPILOT_CWD: root,
      WANDERPILOT_NATIVE: "off",
      WANDERPILOT_CONFIRM_QUIT: "off",
      WANDERPILOT_ONBOARDING: "force",
    },
  });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  try {
    const shown = await page
      .locator('[data-pw-ui="onboarding"]')
      .first()
      .waitFor({ timeout: 6000 })
      .then(() => true)
      .catch(() => false);
    check("an unconfigured second launch stays quiet", shown === false);
  } finally {
    await app.close();
  }
}
{
  // Give it a provider afterwards; the flag must still keep it quiet.
  const { shown } = await probe({ settings: {} });
  check("a configured later launch stays quiet", shown === false);
}

console.log(failures === 0 ? "\nonboarding once ok" : `\nonboarding once: ${failures} failure(s)`);
if (failures > 0) process.exitCode = 1;