#!/usr/bin/env node
/**
 * 目录边界检查。
 *
 * `src/` 分三处：
 *
 *   server/  跑在插件 main 进程 —— 可以碰 node、文件和数据库
 *   web/     跑在应用的渲染进程 —— 可以碰 DOM
 *   shared/  两边都能 import —— 必须是纯逻辑，不能碰 node 也不能碰 DOM
 *
 * 混起来的代价很具体：`shared/` 里 import 了 `node:fs`，面板一加载就崩；
 * `web/` 里 import 了 duckdb，整个页面白屏。而这类错误在构建时不报 ——
 * Vite 只会「哦，这个是 external」，跑起来才炸。
 *
 * 所以用规则守着，不靠记性。
 *
 *   node scripts/check-boundaries.mjs
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";

const root = join(import.meta.dirname, "..");
const src = join(root, "src");

/** Node 内置模块。出现在 web/ 或 shared/ 里就是错的。 */
const NODE_BUILTINS = /^node:|^(fs|path|os|crypto|http|https|net|tls|child_process|worker_threads|url|stream|zlib|util)$/;

/** 只有在浏览器里才有的东西。出现在 server/ 里就是错的。 */
const DOM_GLOBALS = /\b(document|window\.|localStorage|navigator\.)|\bHTMLElement\b|querySelector/;

/**
 * 「碰 DuckDB 或其他 node 侧依赖」的标记。
 *
 * 不追求完美识别 —— 目标是把「这段代码跑在哪个进程」这件事变得显式。
 * 静态分析抓不到运行时才有的事，但 90% 的混淆是 import 层级，那就抓 import。
 */
const SERVER_ONLY_MODULES = /duckdb|child_process|node:/;

const problems = [];

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(mjs|ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.mts")) out.push(full);
  }
  return out;
}

/** 这个文件属于哪一层。 */
function layerOf(file) {
  const rel = file.slice(src.length + 1).split("/")[0];
  return rel;
}

const files = walk(src);

for (const file of files) {
  const layer = layerOf(file);
  const text = readFileSync(file, "utf8");
  const rel = file.slice(root.length + 1);

  // ---- shared/ 必须中立 ----
  if (layer === "shared") {
    const imporst = [...text.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
    for (const spec of imporst) {
      if (NODE_BUILTINS.test(spec) || SERVER_ONLY_MODULES.test(spec)) {
        problems.push(`${rel}: shared/ 不能依赖 ${spec} —— 面板加载时会崩`);
      }
      if (spec.includes("/server/") || spec.startsWith("../server")) {
        problems.push(`${rel}: shared/ 不能 import server/ —— 那是 Node 侧的`);
      }
    }
    if (DOM_GLOBALS.test(stripComments(text))) {
      problems.push(`${rel}: shared/ 里出现了 DOM 调用 —— Node 侧跑会报 document is not defined`);
    }
  }

  // ---- web/ 不能碰 node ----
  if (layer === "web") {
    const imports = [...text.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
    for (const spec of imports) {
      if (NODE_BUILTINS.test(spec) || spec === "duckdb") {
        problems.push(`${rel}: web/ 不能依赖 ${spec} —— 渲染进程里没有`);
      }
      if (spec.includes("/server/") || spec.startsWith("../server")) {
        problems.push(`${rel}: web/ 不能 import server/ —— 通过 api.rpc.invoke 走协议`);
      }
    }
  }

  // ---- server/ 不能碰 DOM ----
  if (layer === "server") {
    const body = stripComments(text);
    if (DOM_GLOBALS.test(body)) {
      problems.push(`${rel}: server/ 里出现了 DOM 调用 —— Node 进程里没有 document`);
    }
  }
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

if (problems.length === 0) {
  console.log(`[boundaries] ✓ ${files.length} 个文件，三层边界干净`);
  process.exit(0);
}

console.error(`[boundaries] ✗ ${problems.length} 个问题：\n`);
for (const problem of problems) console.error("  " + problem);
console.error("");
process.exit(1);