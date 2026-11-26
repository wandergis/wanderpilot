import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Selecting code in the Explorer must offer one action: send the selection to
 * the composer as a fenced snippet with its workspace path and line range.
 * Covers the plain-text preview rows and the diffs-backed editor.
 */
const root = resolve(import.meta.dirname, "..");
const base = join(root, ".workbench", "files-selection");
const dataDir = join(base, "data");
const workspace = join(base, "workspace");
await rm(base, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(workspace, { recursive: true });
await writeFile(
  join(workspace, "demo.ts"),
  [
    "export const first = 1;",
    "export const second = 2;",
    "export const third = 3;",
    "export function sum(a: number, b: number) {",
    "  return a + b;",
    "}",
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
  await page.locator('[data-pw-ui="files"] .f-tab[data-tab="files"]').click();
  await page.waitForTimeout(1000);

  await page.locator('file-tree-container [data-item-path="demo.ts"]').click();
  await page.waitForSelector('[data-pw-ui="files"] .f-code .f-line', { timeout: 10_000 });

  await page.evaluate(() => {
    const rows = document.querySelectorAll('[data-pw-ui="files"] .f-code .f-line');
    const start = rows[1].lastElementChild;
    const end = rows[2].lastElementChild;
    const range = document.createRange();
    range.setStart(start, 0);
    range.setEnd(end, end.childNodes.length);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
  await page.waitForTimeout(150);

  const action = page.locator('[data-pw-ui="files"] .f-sel-action:not([hidden])');
  assert.equal(await action.count(), 1, "the send action appears for a preview selection");
  const box = await action.boundingBox();
  assert.ok(box && box.width > 60, `action has a usable hit area (${box?.width}px)`);
  await page.screenshot({ path: join(root, "docs", "evidence", "285-files-selection.png") });

  await action.locator("button").click();
  await page.waitForTimeout(200);
  const draft = await page.inputValue('[data-testid="composer-input"]');
  assert.ok(draft.includes("`demo.ts:2-3`"), `draft carries the path and lines\n${draft}`);
  assert.ok(draft.includes("```typescript"), `draft carries the language fence\n${draft}`);
  assert.ok(draft.includes("export const second = 2;"), `draft carries the code\n${draft}`);
  assert.equal(await action.count(), 0, "the action closes after sending");

  await page.fill('[data-testid="composer-input"]', "");
  await page.locator('[data-pw-ui="files"] .f-preview [data-action="edit"]').click();
  await page.waitForSelector('[data-testid="file-editor"] diffs-container', { timeout: 10_000 });
  await page.waitForTimeout(600);

  const rows = await page.evaluate(() => {
    const host = document.querySelector('[data-testid="file-editor"] diffs-container');
    return [...(host?.shadowRoot?.querySelectorAll("[data-line]") ?? [])]
      .slice(0, 2)
      .map((row) => {
        const rect = row.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
      });
  });
  assert.ok(rows.length >= 2, "the editor renders line rows");

  // A real drag: Chrome retargets document.getSelection() to a collapsed range
  // for shadow content, so this is the path that used to anchor the popover at
  // a zero-size rectangle.
  await page.mouse.move(rows[0].left + 40, (rows[0].top + rows[0].bottom) / 2);
  await page.mouse.down();
  await page.mouse.move(rows[1].left + 170, (rows[1].top + rows[1].bottom) / 2, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(200);

  const editorAction = page.locator('[data-pw-ui="files"] .f-sel-action:not([hidden])');
  assert.equal(await editorAction.count(), 1, "the send action appears for a real drag");
  const anchored = await page.evaluate((rowRects) => {
    const host = document.querySelector('[data-testid="file-editor"] diffs-container');
    const selection = host?.shadowRoot?.getSelection?.();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const probe = document.createRange();
    probe.setStart(range.endContainer, range.endOffset);
    probe.collapse(true);
    const caret = probe.getBoundingClientRect();
    const box = document
      .querySelector('[data-pw-ui="files"] .f-sel-action:not([hidden])')
      ?.getBoundingClientRect();
    return {
      selection: range?.getBoundingClientRect(),
      caret,
      box,
      rows: rowRects,
    };
  }, rows);
  assert.ok(anchored.box, "the popover has a box");
  assert.ok(
    anchored.box.top >= Math.max(anchored.selection.bottom, anchored.rows[1].bottom),
    "the popover sits under the selected rows, not over them",
  );
  assert.ok(
    Math.abs((anchored.box.left + anchored.box.right) / 2 - anchored.caret.left) < 70,
    "the popover is anchored to the caret end",
  );
  await page.screenshot({ path: join(root, "docs", "evidence", "286-files-selection-editor.png") });

  await editorAction.locator("button").click();
  await page.waitForTimeout(200);
  const editorDraft = await page.inputValue('[data-testid="composer-input"]');
  assert.ok(
    editorDraft.includes("`demo.ts:2-3`") || editorDraft.includes("`demo.ts:1-2`"),
    `the editor snippet carries its line range\n${editorDraft}`,
  );
  console.log("FILES SELECTION PASS · preview + editor drag · snippet sent to composer");
} finally {
  await app.close();
}
