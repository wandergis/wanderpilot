import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * The context-window popover opens upward over the conversation, where the
 * "jump to latest" pill lives at z-index 6. The composer must form a stacking
 * context above it, otherwise the pill cuts through the thinking-level row.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "context-popover");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
  },
});

try {
  const page = await app.firstWindow();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  await page.locator('[data-pw-ui="models-context"] .cx-pill').click();
  const pop = page.locator('[data-pw-ui="models-context"] .cx-pop');
  await pop.waitFor({ timeout: 10_000 });
  assert.ok((await pop.locator(".cx-level").count()) > 0, "thinking levels render");

  const covered = await page.evaluate(() => {
    const composer = document.querySelector(".composer");
    const shell = document.querySelector(".conversation-shell");
    const level = document.querySelector(".cx-level");
    if (!composer || !shell || !level) return { missing: true };
    const target = level.getBoundingClientRect();
    const pill = document.createElement("div");
    pill.className = "jump-latest";
    pill.dataset.testid = "fake-jump";
    pill.textContent = "Jump to latest";
    shell.append(pill);
    const shellBox = shell.getBoundingClientRect();
    pill.style.left = `${target.left - shellBox.left}px`;
    pill.style.top = `${target.top - shellBox.top}px`;
    pill.style.bottom = "auto";
    pill.style.transform = "none";
    const hit = document.elementFromPoint(target.left + target.width / 2, target.top + target.height / 2);
    const result = {
      composerZ: getComputedStyle(composer).zIndex,
      popped: Boolean(hit?.closest(".cx-pop")),
      hitTag: hit?.className ?? null,
    };
    pill.remove();
    return result;
  });

  assert.ok(!covered.missing, "chat shell and composer exist");
  assert.equal(covered.composerZ, "7");
  assert.equal(covered.popped, true, `the popover stays on top (hit ${covered.hitTag})`);
  await page.screenshot({ path: join(evidence, "248-context-popover.png") });

  await page.keyboard.press("Escape");
  await page.evaluate(() =>
    window.workbenchBridge.invoke("commands:invoke", "customize.plugins"),
  );
  await page.locator('[data-pw-ui="customize"]').waitFor({ timeout: 20_000 });
  await page.waitForTimeout(400);
  const pageCover = await page.evaluate(() => {
    const composer = document.querySelector(".composer");
    if (!composer) return { missing: true };
    const box = composer.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return { inPage: Boolean(hit?.closest(".app-page")), hit: hit?.className ?? null };
  });
  assert.ok(!pageCover.missing, "composer still exists behind the page");
  assert.equal(
    pageCover.inPage,
    true,
    `the plugin page covers the composer (hit ${pageCover.hit})`,
  );
  await page.screenshot({ path: join(evidence, "251-page-covers-composer.png") });

  assert.deepEqual(errors, []);
  console.log("context popover ok:", covered.composerZ);
} finally {
  await app.close();
}
