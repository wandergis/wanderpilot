#!/usr/bin/env node
/**
 * z-index 必须用语义 token，不写裸数字。
 *
 * ## 为什么
 *
 * 这个文件写完时，`apps/desktop/src/renderer/styles.css` 里有 33 处硬编码
 * z-index，从 0 到 160 都有。谁能盖住谁全靠碰运气：
 *
 *   `.app-page`（设置、插件市场这种整页）  5
 *   `.composer-menu`（输入框的下拉菜单）   30   ← 会盖住整页
 *   `.workspace.inspector-expanded > .chat` 45  ← 同上
 *
 * 而插件内部的浮层（抽屉 6、热力提示 20）跟它们**一起参与全局比较** ——
 * 于是打开设置页时，GIS 的图层列表还浮在上面。
 *
 * `isolation: isolate` 能挡住「插件盖应用」，但那只是把问题关进容器；真正
 * 需要的是**一套有名字的层级**，让加新东西的人知道该放哪一层。
 *
 * 现在 scale 在 `:root` 的 `--z-*` 里（应用）和 `.gis-root` 的 `--gis-z-*`
 * 里（插件内部）。这条检查只做一件事：不许再出现裸数字。
 *
 * ## 例外
 *
 * 有几个地方必须写死：
 * - `.gis-root` 系列里的 local stacking（已经用 `isolation` 隔离了）
 * - `z-index: 0` / `z-index: -1` 这种「明确归零」的用法，语义本身就是数字
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const FILES = [
  "apps/desktop/src/renderer/styles.css",
  "plugins/market/gis-studio/src/web/styles.css",
  "plugins/market/ssh-deck/src/styles.css",
  "plugins/builtin/customize/ui/customize.mjs",
];

const problems = [];

/** 允许的「裸数字」：0 和 -1 表示重置层叠，是语义而非随手写的值。 */
const ALLOWED_LITERALS = new Set(["0", "-1", "auto"]);

/**
 * 注入到**别人的网页**里的覆盖层，必须用最大整数。
 *
 * 浏览器插件的标注层和选择框是 `position:fixed` 塞进被浏览的页面里的 ——
 * 它们要压过那个页面上自己的 z-index，而那个值域我们控制不了。
 * `2147483647`（`MAX_INT`）在这里是唯一正确的答案，不是坏味道。
 */
const HOST_PAGE_OVERLAYS = /214748364[0-9]/;

for (const rel of FILES) {
  const file = join(root, rel);
  if (!existsSync(file)) continue;
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, index) => {
    // 跳过注释行
    const trimmed = line.trim();
    if (trimmed.startsWith("*") || trimmed.startsWith("/*") || trimmed.startsWith("//")) return;
    const match = /z-index:\s*([^;]+);/.exec(line);
    if (!match) return;
    const value = match[1].trim();
    if (value.startsWith("var(")) return;
    if (ALLOWED_LITERALS.has(value)) return;
    if (HOST_PAGE_OVERLAYS.test(value)) return;
    problems.push(`${rel}:${index + 1}: z-index: ${value} —— 用 var(--z-*) 或 var(--gis-z-*)`);
  });
}

if (problems.length === 0) {
  console.log("[z-index] ✓ 没有裸数字");
  process.exit(0);
}
console.error(`[z-index] ✗ ${problems.length} 处硬编码：\n`);
for (const p of problems) console.error("  " + p);
console.error("\n层级表见 :root 的 --z-* 和 .gis-root 的 --gis-z-*。");
process.exit(1);
