import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "sidebar-check-data");
await rm(dataDir, { recursive: true, force: true });

const launch = async () =>
  electron.launch({
    args: [join(root, "apps", "desktop")],
    cwd: root,
    env: {
      ...process.env,
      WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
      WANDERPILOT_CWD: root,
      WANDERPILOT_NATIVE: "off",
    },
  });

let app = await launch();
let page = await app.firstWindow();
await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

const layout = () =>
  page.evaluate(() => {
    const toggle = document.querySelector('[data-testid="sidebar-toggle"]');
    const sidebar = document.querySelector(".sidebar");
    const titlebar = document.querySelector(".titlebar");
    const chats = document.querySelector('[data-pw-ui="rail"] [data-action="chats"]');
    const rect = toggle.getBoundingClientRect();
    return {
      button: {
        left: Math.round(rect.left),
        centerY: Math.round(rect.top + rect.height / 2),
      },
      titlebarCenterY: Math.round(
        titlebar.getBoundingClientRect().top + titlebar.getBoundingClientRect().height / 2,
      ),
      sidebarWidth: Math.round(sidebar.getBoundingClientRect().width),
      chatLeft: Math.round(document.querySelector(".chat").getBoundingClientRect().left),
      chatWidth: Math.round(document.querySelector(".chat").getBoundingClientRect().width),
      collapsed: document.querySelector(".workspace").classList.contains("sidebar-collapsed"),
      chatsActive: chats.classList.contains("active"),
      chatsPressed: chats.getAttribute("aria-pressed"),
      focus: document.activeElement?.getAttribute("data-role") ?? "",
    };
  });

const chats = '[data-pw-ui="rail"] [data-action="chats"]';

try {
  const before = await layout();
  assert.ok(before.sidebarWidth > 200, "sidebar starts expanded");
  assert.equal(before.button.centerY, before.titlebarCenterY, "toggle is centered on the titlebar");
  assert.ok(before.button.left >= 80, `toggle clears the traffic lights (${before.button.left}px)`);
  assert.equal(before.chatsActive, true, "Conversations is active while the sidebar is open");
  console.log("sidebar toggle aligns with the traffic lights", before);

  await page.click(chats);
  await page.waitForSelector(".workspace.sidebar-collapsed", { timeout: 5_000 });
  assert.equal((await layout()).collapsed, true, "clicking Conversations collapses the sidebar");
  console.log("Conversations toggles the sidebar closed");

  await page.click(chats);
  await page.waitForFunction(
    () => !document.querySelector(".workspace").classList.contains("sidebar-collapsed"),
    undefined,
    { timeout: 5_000 },
  );
  assert.equal((await layout()).collapsed, false, "a second click reopens the sidebar");
  console.log("Conversations toggles the sidebar open");

  await page.locator(chats).dblclick();
  await page.waitForTimeout(400);
  assert.equal((await layout()).collapsed, false, "double-click toggles twice and changes nothing");
  console.log("double-click returns to the same state");

  await page.click('[data-testid="sidebar-toggle"]');
  await page.waitForSelector(".workspace.sidebar-collapsed", { timeout: 5_000 });
  const collapsed = await layout();
  assert.equal(collapsed.sidebarWidth, 0, "collapsed sidebar has no width");
  assert.equal(collapsed.chatsActive, false, "Conversations dims while the sidebar is hidden");
  assert.equal(collapsed.chatsPressed, "false");
  assert.ok(collapsed.chatLeft < before.chatLeft - 200, "chat reclaims the sidebar width");
  assert.ok(
    collapsed.chatWidth > before.chatWidth + 200,
    `chat grows by the sidebar width (${before.chatWidth} -> ${collapsed.chatWidth})`,
  );
  const stored = await page.evaluate(() =>
    window.workbenchBridge.invoke("settings:get").then((settings) => settings.layout),
  );
  assert.equal(stored.sidebarCollapsed, true, "collapsed state is persisted");
  await page.screenshot({
    path: join(root, "docs", "evidence", "sidebar-collapsed.png"),
  });
  console.log("sidebar collapses and persists", collapsed);

  await page.click(chats);
  await page.waitForFunction(
    () => !document.querySelector(".workspace").classList.contains("sidebar-collapsed"),
    undefined,
    { timeout: 5_000 },
  );
  await page.waitForTimeout(400);
  const revealed = await layout();
  assert.ok(revealed.sidebarWidth > 200, "Conversations restores a collapsed sidebar");
  assert.equal(revealed.chatsActive, true, "Conversations lights up again");
  console.log("Conversations restores the sidebar", {
    sidebarWidth: revealed.sidebarWidth,
  });

  await page.click('[data-testid="sidebar-toggle"]');
  await page.waitForSelector(".workspace.sidebar-collapsed", { timeout: 5_000 });
  await page.evaluate(() => window.workbenchBridge.invoke("commands:invoke", "session.search"));
  await page.waitForFunction(
    () => !document.querySelector(".workspace").classList.contains("sidebar-collapsed"),
    undefined,
    { timeout: 5_000 },
  );
  await page.waitForTimeout(400);
  const commandReveal = await layout();
  assert.equal(commandReveal.focus, "search", "session search focuses its input");
  console.log("session search command reveals the sidebar");

  await page.keyboard.press("Meta+Shift+S");
  await page.waitForSelector(".workspace.sidebar-collapsed", { timeout: 5_000 });
  await page.keyboard.press("Meta+Shift+S");
  await page.waitForFunction(
    () => !document.querySelector(".workspace").classList.contains("sidebar-collapsed"),
    undefined,
    { timeout: 5_000 },
  );
  console.log("keyboard shortcut keeps toggling the sidebar");

  await app.close();
  app = await launch();
  page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  assert.equal((await layout()).collapsed, false, "the last expanded state survives a relaunch");
  console.log("expanded sidebar survives a relaunch");

  await page.click('[data-testid="sidebar-toggle"]');
  await page.waitForSelector(".workspace.sidebar-collapsed", { timeout: 5_000 });
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const persisted = await layout();
  assert.equal(persisted.collapsed, true, "a collapsed sidebar survives a relaunch");
  assert.equal(persisted.chatsActive, false, "the rail stays dimmed after relaunching collapsed");
  console.log("collapsed rail state survives a relaunch");
} finally {
  await app.close();
}
