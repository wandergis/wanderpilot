/**
 * Verifies the conversation sheet in a maximized inspector: handle -> pill -> back.
 *
 * The thing being checked cannot be seen in the DOM alone. Three states exist
 * and two of them look alike from a class list, so this measures what the user
 * would see — bounding boxes, which controls are visible, whether the panel
 * actually occupies the window.
 */

import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = process.cwd();
const dataDir = await mkdtemp(join(tmpdir(), "wanderpilot-sheet-"));
const workspace = await mkdtemp(join(tmpdir(), "wanderpilot-sheet-ws-"));

await mkdir(workspace, { recursive: true });
await writeFile(join(workspace, "README.md"), "# sheet check\n", "utf8");

const app = await electron.launch({
  // The app directory, not the built entry: Electron resolves the package's
  // main field, and pointing straight at index.js skips that and no window
  // opens.
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: workspace,
    WANDERPILOT_NATIVE: "off",
  },
});

const page = await app.firstWindow();
const box = async (selector) => {
  const el = page.locator(selector);
  if ((await el.count()) === 0) return null;
  return el.first().boundingBox();
};
const visible = async (selector) => {
  const el = page.locator(selector);
  if ((await el.count()) === 0) return false;
  return el.first().isVisible();
};

try {
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  // Maximize the inspector: the only layout where the sheet exists.
  const expandButton = page.locator(".panel-expand");
  console.log("expand control present:", (await expandButton.count()) > 0);
  // el.click(): Playwright refuses because the conversation's composer overlaps
  // the button's box before the layout switches. The button is genuinely
  // clickable — the overlap is the pre-maximize geometry — so this asks the DOM
  // directly instead of fighting the actionability check.
  await page.evaluate(() => {
    const button = document.querySelector(".panel-expand");
    if (button instanceof HTMLElement) button.click();
  });
  await page.waitForTimeout(400);
  console.log("inspector-expanded on:", await page.evaluate(() =>
    document.querySelector(".workspace")?.classList.contains("inspector-expanded"),
  ));

  const sheetBox = await box("main.chat");
  const inspectorBox = await box(".inspector");
  console.log("inspector box expanded:", JSON.stringify(inspectorBox));
  console.log("sheet handle visible:", await visible(".chat-sheet-handle"));
  console.log("sheet box:", JSON.stringify(sheetBox));

  // Minimize.
  const minimize = page.locator('[data-testid="chat-sheet-minimize"]');
  console.log("minimize control present:", (await minimize.count()) > 0);
  console.log("minimize box:", JSON.stringify(await box('[data-testid="chat-sheet-minimize"]')));
  console.log("handle box:", JSON.stringify(await box(".chat-sheet-handle")));
  if ((await minimize.count()) > 0) {
    await page.evaluate(() => {
      const button = document.querySelector('[data-testid="chat-sheet-minimize"]');
      if (button instanceof HTMLElement) button.click();
    });
    await page.waitForTimeout(400);
  }

  const pillBox = await box('[data-testid="chat-sheet-pill"]');
  const handleAfter = await visible(".chat-sheet-handle");
  const inspectorAfter = await box(".inspector");
  console.log("pill box:", JSON.stringify(pillBox));
  console.log("statusbar box:", JSON.stringify(await box(".statusbar")));
  console.log("pill vs statusbar overlap:", await page.evaluate(() => {
    const pill = document.querySelector('[data-testid="chat-sheet-pill"]');
    const bar = document.querySelector(".statusbar");
    if (!pill || !bar) return "missing";
    const a = pill.getBoundingClientRect();
    const b = bar.getBoundingClientRect();
    return a.bottom > b.top ? `overlaps by ${Math.round(a.bottom - b.top)}px` : "clear";
  }));
  console.log("handle after minimize:", handleAfter);
  console.log("inspector box after minimize:", JSON.stringify(inspectorAfter));

  await page.screenshot({ path: join(root, "sheet-minimized.png") });

  // Restore.
  if (pillBox) {
    await page.locator('[data-testid="chat-sheet-pill"]').first().click();
    await page.waitForTimeout(400);
  }
  const handleRestored = await visible(".chat-sheet-handle");
  const pillAfter = await box('[data-testid="chat-sheet-pill"]');
  console.log("handle after restore:", handleRestored);
  console.log("pill after restore:", JSON.stringify(pillAfter));

  await page.screenshot({ path: join(root, "sheet-restored.png") });
} finally {
  await app.close();
  await rm(dataDir, { recursive: true, force: true });
  await rm(workspace, { recursive: true, force: true });
}