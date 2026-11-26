import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * The file editor draws carets from `line.offsetTop + paddingTop`. A stray
 * block padding on the content pushes every caret one row upwards, so this
 * script clicks several rows and asserts the caret lands on the active line.
 */
const root = resolve(import.meta.dirname, "..");
const base = join(root, ".workbench", "editor-caret-data");
const dataDir = join(base, "data");
const workspace = join(base, "workspace");
const evidence = join(root, "docs", "evidence");
await rm(base, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(workspace, { recursive: true });
await mkdir(evidence, { recursive: true });

await writeFile(
  join(workspace, "demo.md"),
  [
    "# 美股 AI 板块日报 · 2026-11-18（盘中）",
    "",
    "> 取数：`usquote`（Yahoo × 东方财富，BABA / NVDA 等）",
    "> 时点：**2026-11-18 12:12 EST（盘中，时段 42%）**",
    "> 读完一句话：NVDA 交出 +103% YoY 的怪兽季报",
    "",
    "---",
    "",
    "## 1. 今日剧本：一条财报引发的反抽失败",
    "",
    "```mermaid",
    "timeline",
    "  title 今日剧本",
    "```",
    "",
  ].join("\n"),
  "utf8",
);
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n', "utf8");

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: workspace,
    WANDERPILOT_NATIVE: "off",
  },
});

try {
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.locator('.panel-tab[data-panel="files.inspector"]').click();
  await page.waitForSelector('[data-pw-ui="files"]', { timeout: 15_000 });
  await page.evaluate(
    (path) => window.workbenchBridge.invoke("commands:invoke", "files.open", path),
    join(workspace, "demo.md"),
  );
  await page.locator('[data-pw-ui="files"] [data-action="edit"]').click();
  await page.waitForTimeout(800);

  const lineBox = (index) =>
    page.evaluate((lineIndex) => {
      const host = document.querySelector('[data-pw-ui="files"] .f-editor diffs-container');
      const line = host.shadowRoot.querySelector(`[data-line-index="${lineIndex}"]`);
      if (!line) return null;
      const rect = line.getBoundingClientRect();
      return { x: rect.x, y: rect.y, height: rect.height };
    }, index);

  const caretState = () =>
    page.evaluate(() => {
      const host = document.querySelector('[data-pw-ui="files"] .f-editor diffs-container');
      const caret = host.shadowRoot.querySelector("[data-caret]");
      const active = host.shadowRoot.querySelector("[data-editor-active-line]");
      if (!caret || !active) return null;
      const caretRect = caret.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      return {
        caretY: caretRect.y,
        caretHeight: caretRect.height,
        activeY: activeRect.y,
        activeHeight: activeRect.height,
        activeLine: active.dataset.lineIndex,
      };
    });

  for (const index of [1, 4, 8, 11]) {
    const box = await lineBox(index);
    assert(box, `row ${index} is rendered`);
    await page.mouse.click(box.x + 120, box.y + box.height / 2);
    await page.waitForTimeout(200);
    const state = await caretState();
    assert(state, `row ${index}: caret is rendered`);
    assert.equal(state.activeLine, String(index), `row ${index}: active line follows the click`);
    assert(
      Math.abs(state.caretY - state.activeY) <= 0.5,
      `row ${index}: caret y ${state.caretY} matches active row ${state.activeY}`,
    );
    assert(
      Math.abs(state.caretHeight - state.activeHeight) <= 0.5,
      `row ${index}: caret height ${state.caretHeight} matches row ${state.activeHeight}`,
    );
  }

  const finalBox = await lineBox(8);
  await page.mouse.click(finalBox.x + 120, finalBox.y + finalBox.height / 2);
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(evidence, "299-editor-caret.png") });
  console.log("editor caret · rows 1/4/8/11 aligned with the active line");
  console.log("EDITOR CARET PASS");
} finally {
  await app.close();
}
