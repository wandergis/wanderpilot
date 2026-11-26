import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Manual panel open/close glides; dragging stays 1:1 and reduced-motion snaps.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "panel-motion");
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
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1440, 900);
  });
  await page.waitForTimeout(200);

  const width = (selector) =>
    page.locator(selector).evaluate((node) => node.getBoundingClientRect().width);
  const motion = () =>
    page.evaluate(() => {
      const workspace = document.querySelector(".workspace");
      const style = getComputedStyle(workspace);
      return {
        property: style.transitionProperty,
        duration: style.transitionDuration,
        animations: workspace.getAnimations().length,
      };
    });

  const sidebarOpen = await width(".workspace > .sidebar");
  assert.ok(sidebarOpen > 200, `sidebar starts open (${sidebarOpen}px)`);
  const base = await motion();
  assert.match(base.property, /grid-template-columns/, "panel tracks are transitionable");
  assert.notEqual(base.duration, "0s", "programmatic toggles have a duration");

  // Collapse: a frame inside the 240 ms window still shows a partial panel.
  await page.locator('[data-testid="sidebar-toggle"]').click();
  await page.waitForTimeout(70);
  const sidebarMid = await width(".workspace > .sidebar");
  const running = await motion();
  assert.ok(
    sidebarMid > 1 && sidebarMid < sidebarOpen - 1,
    `sidebar collapses gradually (${sidebarOpen} → ${sidebarMid})`,
  );
  assert.ok(running.animations > 0, "a CSS transition is running mid-toggle");
  await page.waitForTimeout(320);
  assert.ok(
    (await width(".workspace > .sidebar")) <= 1,
    "the sidebar reaches zero width",
  );

  // Expand: content fades back in while the track grows.
  await page.locator('[data-testid="sidebar-toggle"]').click();
  await page.waitForTimeout(70);
  const sidebarRestoring = await width(".workspace > .sidebar");
  assert.ok(
    sidebarRestoring > 1 && sidebarRestoring < sidebarOpen - 1,
    `sidebar expands gradually (0 → ${sidebarRestoring})`,
  );
  await page.waitForTimeout(320);
  assert.ok(
    Math.abs((await width(".workspace > .sidebar")) - sidebarOpen) <= 1,
    "the sidebar returns to its width",
  );

  // Put a real guest inside the inspector before animating it away.
  await page.locator('.panel-tab[data-panel="browser.panel"]').click();
  await page.waitForSelector('[data-pw-ui="browser"]', { timeout: 15_000 });
  await invoke(
    "commands:invoke",
    "browser.open",
    pathToFileURL(join(root, "landing", "index.html")).href,
  );
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-role="address"]')
        ?.value?.includes("landing/index.html"),
    undefined,
    { timeout: 20_000 },
  );
  const guestBefore = await page.evaluate(() => {
    const view = document.querySelector('[data-pw-ui="browser"] webview');
    return view?.getWebContentsId?.() ?? 0;
  });
  assert.ok(guestBefore > 0, "the browser guest is attached before the animation");

  const inspectorOpen = await width(".workspace > .inspector");
  assert.ok(inspectorOpen > 280, `inspector starts open (${inspectorOpen}px)`);
  await page.locator('[data-testid="inspector-toggle"]').click();
  await page.waitForTimeout(70);
  const inspectorMid = await width(".workspace > .inspector");
  assert.ok(
    inspectorMid > 1 && inspectorMid < inspectorOpen - 1,
    `inspector hides gradually (${inspectorOpen} → ${inspectorMid})`,
  );
  await page.waitForTimeout(320);
  assert.ok(
    (await page.locator(".workspace > .inspector").getAttribute("class"))?.includes("is-hidden"),
    "the inspector ends in its hidden state",
  );

  await page.locator('[data-testid="inspector-toggle"]').click();
  await page.waitForTimeout(80);
  await page.screenshot({
    path: join(evidence, "192-panel-motion-mid.png"),
    animations: "allow",
  });
  await page.waitForTimeout(320);
  assert.ok(
    Math.abs((await width(".workspace > .inspector")) - inspectorOpen) <= 1,
    "the inspector returns to its width",
  );
  assert.equal(
    await page.evaluate(() => {
      const view = document.querySelector('[data-pw-ui="browser"] webview');
      return view?.getWebContentsId?.() ?? 0;
    }),
    guestBefore,
    "the animated hide/show keeps the same webview guest",
  );

  // Dragging must opt out of the transition for a 1:1 track.
  const resizer = await page.locator('[data-testid="sidebar-resizer"]').boundingBox();
  await page.mouse.move(resizer.x + resizer.width / 2, resizer.y + 220);
  await page.mouse.down();
  const dragging = await motion();
  await page.mouse.up();
  assert.equal(dragging.duration, "0s", "dragging disables the width transition");

  // Reduced motion snaps immediately instead of gliding.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator('[data-testid="inspector-toggle"]').click();
  await page.waitForTimeout(40);
  const reduced = await motion();
  assert.equal(reduced.duration, "0s", "reduced motion removes the transition");
  assert.ok(
    (await width(".workspace > .inspector")) <= 1,
    "reduced motion hides the inspector in one step",
  );

  console.log("PANEL MOTION PASS", {
    base,
    sidebarOpen,
    sidebarMid,
    sidebarRestoring,
    inspectorOpen,
    inspectorMid,
    dragging,
    reduced,
  });
  console.log("[shot] docs/evidence/192-panel-motion-mid.png");
} finally {
  await app.close();
}
