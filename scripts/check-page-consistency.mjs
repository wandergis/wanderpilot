import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "page-consistency-data");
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

const errors = [];
let page;

const readPage = () =>
  page.evaluate(() => {
    const pageEl = document.querySelector('[data-testid="app-page"]');
    const mount = pageEl.querySelector(".plugin-mount");
    const rootEl = pageEl.querySelector("[data-pw-ui]");
    const head = rootEl.querySelector(".pw-page-head");
    const title = rootEl.querySelector(".pw-page-title");
    const sub = rootEl.querySelector(".pw-page-sub");
    const close = head?.querySelector('[data-action="close"]');
    const body =
      rootEl.querySelector(".set-grid") ??
      rootEl.querySelector(".cu-shell") ??
      rootEl.querySelector(".pv-list") ??
      rootEl.querySelector(".mw-toolbar") ??
      rootEl.querySelector(".au-scroll");
    const box = (node) => {
      if (!node) return null;
      const rect = node.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom };
    };
    const style = (node, props) => {
      if (!node) return null;
      const computed = getComputedStyle(node);
      return Object.fromEntries(props.map((prop) => [prop, computed[prop]]));
    };
    return {
      page: box(pageEl),
      mount: box(mount),
      head: box(head),
      headPadding: style(head, ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"]),
      title: {
        text: title?.textContent?.trim() ?? "",
        box: box(title),
        style: style(title, ["fontSize", "fontWeight", "lineHeight", "letterSpacing", "fontFamily", "color"]),
      },
      sub: {
        box: box(sub),
        style: style(sub, ["fontSize", "lineHeight", "color", "maxWidth"]),
      },
      close: box(close),
      body: box(body),
      bodyPaddingLeft: body ? getComputedStyle(body).paddingLeft : null,
      hasKicker: Boolean(rootEl.querySelector(".pw-page-kicker")),
      errors: [...document.querySelectorAll(".plugin-fallback")].map((node) => node.textContent),
    };
  });

const openPage = async (command, { section, screenshot, expectTitle }) => {
  await page.evaluate((id) => window.workbenchBridge.invoke("commands:invoke", id), command);
  await page.waitForSelector('[data-testid="app-page"]', { timeout: 15_000 });
  if (section) {
    await page.locator(`[data-pw-ui="customize"] [data-section="${section}"]`).click();
  }
  await page.waitForTimeout(300);
  const metrics = await readPage();
  const extra =
    command === "memory.open"
      ? await page.evaluate(() => {
          const left = (selector) => document.querySelector(selector)?.getBoundingClientRect().x ?? null;
          return {
            auto: left('[data-pw-ui="memory"] .mw-auto-icon'),
            instructions: left('[data-pw-ui="memory"] .mw-instr-head'),
            search: left('[data-pw-ui="memory"] .mw-search'),
            group: left('[data-pw-ui="memory"] .mw-group-title'),
            item: left('[data-pw-ui="memory"] .mw-item-title'),
          };
        })
      : null;
  if (expectTitle) assert.equal(metrics.title.text, expectTitle, `${command}: page title`);
  assert.deepEqual(metrics.errors, [], `${command}: no plugin fallback errors`);
  if (screenshot) {
    await page.screenshot({ path: join(evidence, screenshot), fullPage: true });
  }
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached", timeout: 15_000 });
  return { ...metrics, extra };
};

try {
  page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(error.stack ?? String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1440, 900);
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(900);

  const settings = await openPage("settings.open", {
    screenshot: "160-page-settings.png",
    expectTitle: "Settings",
  });
  const customize = await openPage("customize.open", {
    screenshot: "161-page-customize-plugins.png",
    expectTitle: "Plugins",
  });
  const mcp = await openPage("customize.mcp", {
    screenshot: "162-page-customize-mcp.png",
    expectTitle: "MCP servers",
  });
  await page.evaluate(async () => {
    await window.workbenchBridge.invoke("memory:add", {
      scope: "global",
      title: "Focused commits",
      text: "Keep commits scoped to one behavior change so reviews stay small.",
    });
    await window.workbenchBridge.invoke("memory:add", {
      scope: "global",
      title: "Workspace scripts",
      text: "Use pnpm workspace scripts instead of ad-hoc package managers.",
    });
  });
  const memory = await openPage("memory.open", {
    screenshot: "163-page-memory.png",
    expectTitle: "Memory",
  });
  const automations = await openPage("automations.open", {
    screenshot: "165-page-automations.png",
    expectTitle: "Automations",
  });

  const pages = { settings, customize, mcp, memory, automations };
  const near = (a, b, label, tolerance = 1) =>
    assert(Math.abs(a - b) <= tolerance, `${label}: ${a} vs ${b}`);

  const gutter = settings.title.box.x - settings.mount.x;
  assert(gutter >= 25.5 && gutter <= 26.5, `page gutter is 26px (${gutter})`);
  const titleOffset = settings.title.box.y - settings.head.y;
  for (const [name, metrics] of Object.entries(pages)) {
    near(metrics.title.box.x - metrics.mount.x, gutter, `${name}: header gutter`);
    near(metrics.title.box.y - metrics.head.y, titleOffset, `${name}: title baseline`);
    assert.equal(metrics.headPadding.paddingTop, "20px", `${name}: header top padding`);
    assert.equal(metrics.headPadding.paddingBottom, "14px", `${name}: header bottom padding`);
    assert.equal(metrics.headPadding.paddingLeft, "26px", `${name}: header left padding`);
    assert.equal(metrics.headPadding.paddingRight, "26px", `${name}: header right padding`);
    assert(
      Math.abs(metrics.head.height - settings.head.height) <= 26,
      `${name}: header height stays within one subtitle line (${metrics.head.height} vs ${settings.head.height})`,
    );
    assert.equal(metrics.title.style.fontFamily.includes("IBM Plex Sans"), true, `${name}: UI title font`);
    near(Number.parseFloat(metrics.title.style.fontSize), 20, `${name}: title size`);
    assert.equal(metrics.title.style.fontWeight, "600", `${name}: title weight`);
    assert.equal(metrics.hasKicker, false, `${name}: no kicker above the page title`);
    assert.equal(metrics.close.width, 28, `${name}: close button width`);
    assert.equal(metrics.close.height, 28, `${name}: close button height`);
    near(metrics.close.right, metrics.head.right - 26, `${name}: close button inset`, 1.5);
    near(metrics.close.y - metrics.head.y, 20, `${name}: close button top`, 1);
    assert.notEqual(metrics.body, null, `${name}: page body exists`);
    assert.equal(metrics.bodyPaddingLeft, "26px", `${name}: body gutter`);
  }
  for (const [part, x] of Object.entries(memory.extra)) {
    near(x, memory.title.box.x, `memory ${part} aligns with the page gutter`, 1);
  }

  const titlebar = await page.evaluate(() => {
    const session = document.querySelector(".titlebar-session");
    const computed = getComputedStyle(session);
    return {
      overflow: computed.textOverflow,
      minWidth: computed.minWidth,
      whiteSpace: computed.whiteSpace,
      clientWidth: session.clientWidth,
      scrollWidth: session.scrollWidth,
    };
  });
  assert.equal(titlebar.overflow, "ellipsis", "titlebar title ellipsizes");
  assert.equal(titlebar.minWidth, "0px", "titlebar title can shrink");
  assert.equal(titlebar.whiteSpace, "nowrap", "titlebar title stays on one line");

  assert.deepEqual(errors, [], `renderer errors: ${errors.join("\n")}`);
  console.log("PAGE CONSISTENCY PASS", JSON.stringify({ titlebar, pages }, null, 2));
} finally {
  await app.close();
}
