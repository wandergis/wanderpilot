#!/usr/bin/env node
/**
 * 把 market 插件直接解压到指定的数据目录，供临时测试用。
 *
 * ## 为什么不走 `catalog:install`
 *
 * 那条路要校验 `plugins/registry.json` 里的 sha256。而 registry 和 zip 之间
 * 只要有一瞬间不同步（打包顺序、并发、编辑器自动保存），安装就报
 * `Checksum mismatch` —— 校验本身是对的（防止装到半截的包），但在**开发测试**
 * 里它挡住的是「我想看看现在这版长什么样」，而不是「有人改了我的包」。
 *
 * 这里直接解压，跳过硬校验。**只给本机临时测试用**，不要拿它做发布。
 *
 * ## 用法
 *
 *   node scripts/dev-install-plugin.mjs gis-studio /tmp/testdata
 *
 * 解到 `<dataDir>/plugins/gis-studio/`，跟应用装完之后的结构一致。
 */

import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";

const [name, dataDir] = process.argv.slice(2);
if (!name || !dataDir) {
  console.error("用法: node scripts/dev-install-plugin.mjs <plugin> <dataDir>");
  process.exit(1);
}

const root = resolve(import.meta.dirname, "..");
const source = join(root, "plugins", "market", name);
if (!existsSync(join(source, "plugin.json"))) {
  console.error(`没有这个插件: ${source}`);
  process.exit(1);
}

const manifest = JSON.parse(await readFile(join(source, "plugin.json"), "utf8"));
const id = manifest.id ?? name;
const target = join(resolve(dataDir), "plugins", id);

/*
 * 先构建。
 *
 * 不构建就等于把旧 dist 拷过去 —— 那正是「改完看不到变化」的成因，
 * 不能自己再犯一遍。
 */
const pkg = join(source, "package.json");
if (existsSync(pkg)) {
  execFileSync("npm", ["run", "build"], { cwd: source, stdio: "inherit" });
}

if (!existsSync(join(source, "dist"))) {
  console.error("没有 dist，构建可能失败了");
  process.exit(1);
}

await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
await cp(join(source, "dist"), join(target, "dist"), { recursive: true });
await cp(join(source, "plugin.json"), join(target, "plugin.json"));

/*
 * 除了 dist 和清单，还有一些东西必须一起过去：
 *
 *   plugin.nls.json  语言文件。**漏了它，界面上全是 `%ui.panel%` 这种占位符** ——
 *                    manifest 里写的是 key，翻译在 nls 里
 *   demo/            示例数据，`demo.load` 要用
 *   README/DESIGN    给人看的
 *
 * 这个列表漏一个，表现就是「装上了但某处是空/是占位符」，而原因跟插件逻辑
 * 完全无关，很难往这上面想。
 */
for (const extra of ["demo", "plugin.nls.json", "README.md", "DESIGN.md", "ROADMAP.md"]) {
  const from = join(source, extra);
  if (existsSync(from)) await cp(from, join(target, extra), { recursive: true });
}

console.log(`[dev-install] ${id} → ${target}`);