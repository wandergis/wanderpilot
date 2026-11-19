import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
const evidence = join(root, "docs", "evidence");
await mkdir(evidence, { recursive: true });

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    PI_WORKBENCH_DATA_DIR: join(root, ".workbench", "github-theme-data"),
    PI_WORKBENCH_CWD: root,
    PI_WORKBENCH_NATIVE: "off",
    OPENAI_BASE_URL: "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: "magpie",
  },
});

try {
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(800);
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);

  const themes = await invoke("themes:list");
  const ids = themes.map((theme) => theme.id);
  assert(ids.includes("github-light") && ids.includes("github-dark"), `themes: ${ids}`);

  const terminalTab = page.locator('[data-panel="terminal.panel"]');
  if ((await terminalTab.count()) > 0) {
    await terminalTab.click();
    await page.waitForSelector('[data-panel-pane="terminal.panel"] .xterm', { timeout: 20_000 });
    await page.waitForTimeout(1200);
  }
  const otherTab = page.locator('.panel-tab:not([data-panel="terminal.panel"])').first();
  assert((await otherTab.count()) > 0, "another panel is available to hide the terminal");

  for (const [id, canvas, terminalBg, terminalFg, file] of [
    [
      "github-light",
      "rgb(255, 255, 255)",
      "rgb(246, 248, 250)",
      "rgb(31, 35, 40)",
      "66-github-light.png",
    ],
    ["github-dark", "rgb(13, 17, 23)", "rgb(1, 4, 9)", "rgb(230, 237, 243)", "67-github-dark.png"],
  ]) {
    await otherTab.click();
    await invoke("themes:apply", id);
    await page.waitForFunction(
      (expected) => document.documentElement.dataset.theme === expected,
      id,
      { timeout: 10_000 },
    );
    await page.waitForTimeout(500);
    await terminalTab.click();
    await page.waitForTimeout(800);
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    assert.equal(background, canvas, `${id} canvas`);
    const terminal = await page.evaluate(() => {
      const host = document.querySelector(
        '[data-panel-pane="terminal.panel"] .t-term:not([hidden])',
      );
      if (!host) return null;
      const renderer = host.querySelector(".xterm-scrollable-element");
      const rows = host.querySelector(".xterm-rows");
      return {
        host: getComputedStyle(host).backgroundColor,
        renderer: renderer ? getComputedStyle(renderer).backgroundColor : null,
        rows: rows ? getComputedStyle(rows).color : null,
      };
    });
    assert(terminal, `${id} terminal mounted`);
    assert.equal(terminal.host, terminalBg, `${id} terminal host background`);
    assert.equal(terminal.renderer, terminalBg, `${id} xterm renderer background`);
    assert.equal(terminal.rows, terminalFg, `${id} xterm foreground`);
    await page.screenshot({ path: join(evidence, file), fullPage: true });
    console.log(
      `${id} applied · canvas ${background} · xterm ${terminal.renderer} / ${terminal.rows} · docs/evidence/${file}`,
    );
  }

  // Regression: switching theme while the terminal is on screen must repaint
  // xterm in place. The shell used to emit `theme` before React wrote the CSS
  // variables, so xterm read the previous palette and only a remount fixed it.
  const xtermColors = () =>
    page.evaluate(() => {
      const host = document.querySelector(
        '[data-panel-pane="terminal.panel"] .t-term:not([hidden])',
      );
      const renderer = host?.querySelector(".xterm-scrollable-element");
      const rows = host?.querySelector(".xterm-rows");
      return {
        visible: Boolean(host && host.offsetParent !== null),
        renderer: renderer ? getComputedStyle(renderer).backgroundColor : null,
        rows: rows ? getComputedStyle(rows).color : null,
      };
    });
  await terminalTab.click();
  await page.waitForTimeout(400);
  for (const [id, terminalBg, terminalFg] of [
    ["github-dark", "rgb(1, 4, 9)", "rgb(230, 237, 243)"],
    ["github-light", "rgb(246, 248, 250)", "rgb(31, 35, 40)"],
  ]) {
    await invoke("themes:apply", id);
    await page.waitForFunction(
      (expected) => document.documentElement.dataset.theme === expected,
      id,
      { timeout: 10_000 },
    );
    await page.waitForTimeout(400);
    const live = await xtermColors();
    assert(live.visible, `${id} terminal stays on screen`);
    assert.equal(live.renderer, terminalBg, `${id} repaints xterm background in place`);
    assert.equal(live.rows, terminalFg, `${id} repaints xterm foreground in place`);
    console.log(`${id} repainted while visible · xterm ${live.renderer} / ${live.rows}`);
  }
} finally {
  await app.close();
}
