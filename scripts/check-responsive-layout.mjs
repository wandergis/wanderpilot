import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Narrow windows fold the side panels instead of crushing the conversation:
 * the sidebar folds first, the inspector follows at the next breakpoint, and
 * both come back with hysteresis. Manual toggles always win.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "responsive-data");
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
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});

try {
  const page = await app.firstWindow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  page.on("pageerror", (error) => console.log("PAGEERROR", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  const resizeWindow = (width, height = 900) =>
    app.evaluate(
      ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setSize(w, h),
      [width, height],
    );
  const state = () =>
    page.evaluate(() => {
      const workspace = document.querySelector(".workspace");
      return {
        width: window.innerWidth,
        sidebarFolded: workspace?.classList.contains("sidebar-collapsed") ?? false,
        inspectorHidden: workspace?.classList.contains("no-inspector") ?? false,
        inspectorToggle: Boolean(document.querySelector('[data-testid="inspector-toggle"]')),
        duplicateHide: Boolean(document.querySelector('[data-testid="panel-hide"]')),
      };
    });

  await resizeWindow(1440);
  await page.waitForFunction(() => window.innerWidth === 1440, undefined, { timeout: 10_000 });
  const wide = await state();
  assert.equal(wide.sidebarFolded, false, "1440 keeps the sidebar open");
  assert.equal(wide.inspectorHidden, false, "1440 keeps the inspector open");
  assert.equal(wide.inspectorToggle, true, "the titlebar exposes an inspector toggle");
  assert.equal(wide.duplicateHide, false, "the panel bar does not duplicate the hide control");

  await resizeWindow(1100);
  await page.waitForFunction(
    () => document.querySelector(".workspace")?.classList.contains("sidebar-collapsed"),
    undefined,
    { timeout: 10_000 },
  );
  const medium = await state();
  assert.equal(medium.sidebarFolded, true, "1100 folds the sidebar");
  assert.equal(medium.inspectorHidden, false, "1100 keeps the inspector");

  await resizeWindow(1000);
  await page.waitForFunction(
    () => document.querySelector(".workspace")?.classList.contains("no-inspector"),
    undefined,
    { timeout: 10_000 },
  );
  const narrow = await state();
  assert.equal(narrow.sidebarFolded, true, "1000 folds the sidebar");
  assert.equal(narrow.inspectorHidden, true, "1000 folds the inspector too");
  await page.screenshot({
    path: join(evidence, "186-responsive-folded.png"),
    fullPage: true,
  });

  await resizeWindow(1250);
  await page.waitForFunction(
    () =>
      !document.querySelector(".workspace")?.classList.contains("sidebar-collapsed") &&
      !document.querySelector(".workspace")?.classList.contains("no-inspector"),
    undefined,
    { timeout: 10_000 },
  );
  await page.screenshot({
    path: join(evidence, "187-responsive-restored.png"),
    fullPage: true,
  });

  // Manual control: the titlebar button hides and restores.
  await page.locator('[data-testid="inspector-toggle"]').click();
  await page.waitForFunction(
    () => document.querySelector(".workspace")?.classList.contains("no-inspector"),
    undefined,
    { timeout: 10_000 },
  );
  await page.locator('[data-testid="inspector-toggle"]').click();
  await page.waitForFunction(
    () => !document.querySelector(".workspace")?.classList.contains("no-inspector"),
    undefined,
    { timeout: 10_000 },
  );
  // The window refuses to shrink past the minimum.
  await resizeWindow(600, 500);
  const size = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getSize(),
  );
  assert(size[0] >= 900, `minimum width enforced (${size[0]}px)`);
  console.log("RESPONSIVE LAYOUT PASS", { wide, medium, narrow, minimum: size });
} finally {
  await app.close();
}
