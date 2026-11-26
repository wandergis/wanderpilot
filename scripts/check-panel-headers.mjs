import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "panel-headers");
const evidence = join(root, "docs", "evidence");
await mkdir(dataDir, { recursive: true });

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
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1240, 820);
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(1500);

  const open = async (panel, ui) => {
    await page.locator(`.panel-tab[data-panel="${panel}"]`).click();
    await page.waitForSelector(`[data-pw-ui="${ui}"]`, { timeout: 15_000 });
    await page.waitForTimeout(350);
    return page.evaluate(() => {
      const pane = document.querySelector(".panel-pane:not([hidden])");
      return { paneLeft: pane?.getBoundingClientRect().left ?? 0 };
    });
  };

  const { paneLeft } = await open("files.inspector", "files");
  const explorer = await page.evaluate(() => {
    const tabs = document.querySelector('[data-pw-ui="files"] .f-tabs').getBoundingClientRect();
    const first = document.querySelector('[data-pw-ui="files"] .f-tab');
    const range = document.createRange();
    range.selectNodeContents(first);
    const text = range.getBoundingClientRect();
    const count = document.querySelector('[data-count="artifacts"]');
    return {
      tabsLeft: tabs.left,
      textLeft: text.left,
      zeroCountHidden: Boolean(count?.hidden),
      rowHeight: tabs.height,
    };
  });
  await page.locator('[data-pw-ui="files"] .f-tabs').screenshot({
    path: join(evidence, "152-explorer-tabs.png"),
  });

  await open("git.panel", "git");
  const git = await page.evaluate(() => {
    const head = document.querySelector('[data-pw-ui="git"] .g-head').getBoundingClientRect();
    const branch = document.querySelector('[data-pw-ui="git"] .g-branch').getBoundingClientRect();
    const refresh = document.querySelector('[data-pw-ui="git"] .g-icon-btn').getBoundingClientRect();
    return { headLeft: head.left, headHeight: head.height, branchLeft: branch.left, refresh: { width: refresh.width, height: refresh.height } };
  });

  await open("browser.panel", "browser");
  const browser = await page.evaluate(() => {
    const tabs = document.querySelector('[data-pw-ui="browser"] .b-tabs').getBoundingClientRect();
    const bar = document.querySelector('[data-pw-ui="browser"] .b-bar').getBoundingClientRect();
    const add = document.querySelector('[data-pw-ui="browser"] .b-tab-new').getBoundingClientRect();
    return { tabsLeft: tabs.left, barLeft: bar.left, barHeight: bar.height, add: { width: add.width, height: add.height } };
  });
  await page.locator('[data-pw-ui="browser"] .b-reload').hover();
  const nav = await page.evaluate(() => {
    const group = document.querySelector('[data-pw-ui="browser"] .b-navgroup').getBoundingClientRect();
    const controls = [
      ...document.querySelectorAll(
        '[data-pw-ui="browser"] .b-bar > button, [data-pw-ui="browser"] .b-bar > .b-navgroup > button',
      ),
    ]
      .filter((el) => el.getBoundingClientRect().width > 0)
      .map((el) => {
        const rect = el.getBoundingClientRect();
        const svg = el.querySelector("svg")?.getBoundingClientRect();
        return {
          label: el.dataset.action ?? el.getAttribute("aria-label") ?? "",
          width: rect.width,
          height: rect.height,
          center: rect.top + rect.height / 2,
          icon: svg ? { dx: svg.left + svg.width / 2 - (rect.left + rect.width / 2), dy: svg.top + svg.height / 2 - (rect.top + rect.height / 2) } : null,
        };
      });
    return { groupHeight: group.height, controls };
  });
  await page.locator('[data-pw-ui="browser"] .b-bar').screenshot({
    path: join(evidence, "154-browser-nav.png"),
  });
  await page.screenshot({
    path: join(evidence, "153-browser-header.png"),
    clip: await page.evaluate(() => {
      const panel = document.querySelector(".inspector").getBoundingClientRect();
      return { x: panel.left, y: panel.top, width: panel.width, height: 180 };
    }),
  });

  await open("terminal.panel", "terminal");
  await page.waitForFunction(
    () => {
      const text = document.querySelector('[data-pw-ui="terminal"] [data-role="state-text"]')?.textContent;
      return text === "running" || text?.startsWith("exited");
    },
    undefined,
    { timeout: 20_000 },
  );
  const terminal = await page.evaluate(() => {
    const head = document.querySelector('[data-pw-ui="terminal"] .t-head').getBoundingClientRect();
    const cwd = document.querySelector('[data-pw-ui="terminal"] .t-cwd').getBoundingClientRect();
    const label = document.querySelector('[data-pw-ui="terminal"] [data-role="cwd"]');
    const state = document.querySelector('[data-pw-ui="terminal"] .t-state').getBoundingClientRect();
    const buttons = [...document.querySelectorAll('[data-pw-ui="terminal"] .t-icon-btn')].map((el) => {
      const rect = el.getBoundingClientRect();
      return { width: rect.width, height: rect.height, top: rect.top };
    });
    return {
      headLeft: head.left,
      headHeight: head.height,
      cwdLeft: cwd.left,
      cwdLabel: label?.textContent ?? "",
      cwdTitle: label?.title ?? "",
      stateText: document.querySelector('[data-pw-ui="terminal"] [data-role="state-text"]')?.textContent ?? "",
      stateHeight: state.height,
      buttons,
    };
  });

  const near = (a, b, label) => assert(Math.abs(a - b) <= 1, `${label}: ${a} vs ${b}`);
  near(explorer.textLeft, paneLeft + 10, "explorer tab text aligns with the pane edge");
  near(git.branchLeft, paneLeft + 10, "git branch aligns with the pane edge");
  near(terminal.cwdLeft, paneLeft + 10, "terminal cwd aligns with the pane edge");
  near(browser.tabsLeft, paneLeft + 10, "browser tabs align with the pane edge");
  assert.equal(explorer.zeroCountHidden, true, "a zero artifact count stays hidden");
  assert.equal(terminal.cwdLabel.includes("/"), false, "the terminal header shows the folder name, not the full path");
  assert(terminal.cwdTitle.includes(root), "the full path stays available as a tooltip");
  assert.equal(terminal.stateText.includes("·"), false, "the terminal state is a single short label");
  assert(terminal.stateHeight <= 16, `terminal state stays on one line (${terminal.stateHeight}px)`);
  assert.equal(terminal.buttons.length, 3, "terminal header keeps three actions");
  for (const button of terminal.buttons) {
    assert.equal(button.width, 24, `terminal action width ${button.width}`);
    assert.equal(button.height, 24, `terminal action height ${button.height}`);
    near(button.top, terminal.buttons[0].top, "terminal actions share a baseline");
  }
  near(terminal.headHeight, 32, "terminal header height");
  near(git.headHeight, 32, "git header height");
  assert.equal(git.refresh.width, 24, "git refresh button width");
  assert.equal(git.refresh.height, 24, "git refresh button height");
  assert.equal(browser.add.width, 24, "browser new-tab button width");
  assert.equal(browser.add.height, 24, "browser new-tab button height");
  near(nav.groupHeight, 24, "browser back/forward group matches the nav button height");
  for (const control of nav.controls) {
    near(control.center, nav.controls[0].center, `browser nav ${control.label} shares the row center`);
    assert.equal(control.height, 24, `browser nav ${control.label} height ${control.height}`);
    if (control.icon) {
      assert(Math.abs(control.icon.dx) <= 0.75, `browser nav ${control.label} icon dx ${control.icon.dx}`);
      assert(Math.abs(control.icon.dy) <= 0.75, `browser nav ${control.label} icon dy ${control.icon.dy}`);
    }
  }

  console.log("panel header metrics", { explorer, git, browser, terminal });
  await page.locator('[data-pw-ui="terminal"] .t-head').screenshot({ path: join(evidence, "150-terminal-header.png") });
  await page.screenshot({ path: join(evidence, "151-panel-headers.png") });
  console.log("PANEL HEADERS PASS");
} finally {
  await app.close();
}
