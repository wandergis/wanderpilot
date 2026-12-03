#!/usr/bin/env node
/**
 * 检查每个 `plugin.nls.json` 的 locale 键名。
 *
 * ## 为什么需要这个
 *
 * 占位符解析是 `nls[locale] ?? nls.en ?? key`。写成 `"default"` 而不是
 * `"en"` 的话，`nls.en` 是 undefined，于是退回 **key 本身** —— 界面上直接
 * 显示 `%plugin.name%`。
 *
 * 这个 bug 特别隐蔽：文件语法正确、翻译也在、插件正常加载、功能全都好 ——
 * 只有名字显示成一串占位符。而且只有非英文 locale 的人能看到（英文走 en），
 * 所以作者自己测的时候往往发现不了。
 *
 * gis-studio 就是这么写的，一直到用户看见「已安装」列表里的
 * `%plugin.name%` 才暴露。
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const KNOWN = new Set(["en", "zh-CN"]);
const root = resolve(import.meta.dirname, "..");
const problems = [];

/** 扫 plugins/ 下所有 plugin.nls.json。 */
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name === "plugin.nls.json") out.push(full);
  }
  return out;
}

for (const file of walk(join(root, "plugins"))) {
  const rel = file.slice(root.length + 1);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    problems.push(`${rel}: 不是合法 JSON（${error.message}）`);
    continue;
  }
  const locales = Object.keys(parsed);
  // 除了 locale 块之外不该有顶层键 —— 那说明有人把文案加到了根上。
  for (const key of locales) {
    if (!KNOWN.has(key)) {
      problems.push(
        `${rel}: 顶层键 "${key}" 不是 locale。应该是 ${[...KNOWN].join(" / ")}` +
          (key === "default" ? "（`default` 不会被读到，会显示成 %占位符%）" : ""),
      );
    }
  }
  for (const locale of locales) {
    if (!KNOWN.has(locale)) continue;
    const block = parsed[locale];
    if (!block || typeof block !== "object") {
      problems.push(`${rel}: "${locale}" 不是一个对象`);
    }
  }
}

if (problems.length === 0) {
  console.log("[plugin-nls] ✓ locale 键名都正确");
  process.exit(0);
}
console.error(`[plugin-nls] ✗ ${problems.length} 个问题：\n`);
for (const p of problems) console.error("  " + p);
process.exit(1);
