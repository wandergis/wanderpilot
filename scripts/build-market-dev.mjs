#!/usr/bin/env node
/**
 * 构建 market 插件的 `dist/`，**不打包、不写 registry**。
 *
 * ## 为什么需要它
 *
 * market 插件平时走「`build-market.mjs` 打成 zip → 应用装 → 解压到
 * `<dataDir>/plugins/<id>/`」。开发时每改一行都要走完这条链：
 *
 *     npm run build → build-market → 装 → 重启
 *
 * 而这条链上任何一步的顺序错了，得到的都是「我明明改了却没生效」——
 * 我今天在 sha256 校验上浪费的轮次就是这么来的。
 *
 * 开发模式下应用已经会直接读 `plugins/market/*`（见 `index.ts` 的
 * `devPluginDirs`），所以这里只需要产出 `dist/`：跟 builtin 的
 * `build:plugins` 是同一件事。
 *
 * ## 用法
 *
 *   node scripts/build-market-dev.mjs          # 构建所有有 package.json 的
 *   node scripts/build-market-dev.mjs gis-studio
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const marketSource = join(root, "plugins", "market");
const only = process.argv[2];

if (!existsSync(marketSource)) {
  console.log("[build-market-dev] 没有 plugins/market，跳过");
  process.exit(0);
}

const dirs = readdirSync(marketSource, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .filter((entry) => !only || entry.name === only)
  .map((entry) => join(marketSource, entry.name))
  .filter((dir) => existsSync(join(dir, "plugin.json")));

if (dirs.length === 0) {
  console.log(`[build-market-dev] 没有可构建的插件${only ? `（${only}）` : ""}`);
  process.exit(0);
}

let built = 0;
for (const dir of dirs) {
  const pkg = join(dir, "package.json");
  if (!existsSync(pkg)) {
    // 没有构建脚本的插件（纯 ESM 手写）不用管 —— 源码就是产物。
    continue;
  }
  const name = dir.split("/").pop();
  try {
    execFileSync("npm", ["run", "build"], { cwd: dir, stdio: "inherit" });
    built += 1;
    console.log(`[build-market-dev] ${name} ✓`);
  } catch (error) {
    console.error(`[build-market-dev] ${name} 构建失败: ${error.message}`);
    process.exitCode = 1;
  }
}

console.log(`[build-market-dev] 完成，${built} 个插件已构建`);