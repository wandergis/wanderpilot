#!/usr/bin/env node
/**
 * 检查 `plugins/registry.json` 里每个条目的源码还在不在。
 *
 * ## 为什么需要这个
 *
 * `resources/market/packages/*.zip` 是构建产物，整个 `resources/market/` 都在
 * `.gitignore` 里 —— 所以**仓库里唯一存在的只有 zip 和 registry 那两条记录，
 * 源码是它们的前提**。
 *
 * 2026-12-03 的 `6d05f48` 就是这么出事的：那次提交的标题是「插件名显示成
 * `%plugin.name%`」，改的是 nls 和安装按钮，但同一次 `git add -A` 把
 * `plugins/market/ssh-deck/`（35 个文件）和 `plugins/market/example-focus/`
 * （11 个文件）整个当成删除提交了。commit message 一个字没提。
 *
 * 而这件事**当时没有任何东西会报错**：
 *   - `build-market.mjs` 只遍历 `plugins/market/` 里存在的目录，消失的直接跳过；
 *   - registry 里那两条记录还带着 sha256，看起来一切正常；
 *   - 打出来的 dmg 里仍然有那两个 zip，装也能装。
 *
 * 于是它一直活到七天后才被发现。真正的损失是「**已经无法重新生成那个 zip**」——
 * 只能从 git 历史里捞。如果那次历史恰好被 rebase 掉，源码就永远没有了。
 *
 * 所以这条检查的目的不是「发现少了文件」，而是**保证每个发布条目都是可重建的**。
 *
 * ## 查什么
 *
 *   1. `source` 目录存在，且里面有 `plugin.json`
 *   2. 源码里的版本号跟 registry 里的一致
 *
 * 第 2 条是关键：版本号对不上说明 registry 记的是另一个产物 —— 打包从源码算
 * 版本，所以两者必然相等。不等就只有两种可能：手改了 registry，或者源码被换过。
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const registryPath = join(root, "plugins", "registry.json");
const problems = [];

let registry;
try {
  registry = JSON.parse(readFileSync(registryPath, "utf8"));
} catch (error) {
  console.error(`检查 registry 源码：读不了 ${registryPath}（${error.message}）`);
  process.exit(1);
}

const plugins = Array.isArray(registry.plugins) ? registry.plugins : [];

/*
 * `bundled` 的 zip 必须真的躺在 `resources/market/` 里。
 *
 * registry 说随包、zip 却不在 —— 装的时候才发现「找不到包」，而那时
 * 应用已经发出去了。反过来也一样：`release` 的 zip 如果还留在
 * `resources/market/packages/`，它就会被 `extraResources` 复制进 dmg，
 * 于是「不随包」只是 registry 里写了两个字。
 */
function zipPresentFor(entry) {
  if (typeof entry.download !== "string" || !entry.download.startsWith("packages/")) return null;
  return existsSync(join(root, "resources", "market", entry.download));
}

for (const entry of plugins) {
  const id = typeof entry.id === "string" ? entry.id : "(无 id)";

  const present = zipPresentFor(entry);
  if (present === false) {
    problems.push(
      `${id}: registry 说它随包，但 ${entry.download} 不存在。\n` +
        `      装的时候才会报「找不到包」—— 跑 node scripts/build-market.mjs ${id}`,
    );
  }

  if (typeof entry.source !== "string" || !entry.source) {
    problems.push(`${id}: 没有 \`source\`，不知道这个包从哪来 —— 也就没法重建`);
    continue;
  }

  const dir = join(root, entry.source);
  const manifestPath = join(dir, "plugin.json");
  if (!existsSync(manifestPath)) {
    // 说得具体一点。「文件不存在」不能让人立刻想到「那我怎么重新打包这个 zip」。
    problems.push(
      `${id}: 源码不见了 —— ${entry.source}/plugin.json 不存在。\n` +
        `      registry 里还挂着这个条目，但它的 zip 已经无法重新生成。\n` +
        `      要么从 git 历史恢复源码（git checkout <commit>~1 -- ${entry.source}），\n` +
        `      要么把这条 registry 条目一起删掉。`,
    );
    continue;
  }

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    problems.push(`${id}: ${entry.source}/plugin.json 不是合法 JSON（${error.message}）`);
    continue;
  }

  // 版本号是打包时从 manifest 读的，所以两边必然相等。不等说明记录和产物脱节了。
  if (entry.version && manifest.version && entry.version !== manifest.version) {
    problems.push(
      `${id}: registry 说 ${entry.version}，源码是 ${manifest.version}。\n` +
        `      registry 记的是另一个产物 —— 重新跑 node scripts/build-market.mjs ${id}`,
    );
  }

  /*
   * 声明了不随包，zip 就不许留在 `resources/market/packages/`。
   *
   * `extraResources` 是整个目录复制，所以「registry 里改成 release」不会
   * 把上一次构建留下的 zip 从 dmg 里拿走 —— 那一步只能靠清理。漏掉的话
   * 结果是：dmg 里仍然装着 7 MB 的 GIS，而 registry 指向网络地址，两边
   * 说的不是一回事。
   */
  if (entry.distribution === "release") {
    const name = typeof entry.download === "string" ? entry.download.split("/").pop() : "";
    const stray = join(root, "resources", "market", "packages", name);
    if (name && existsSync(stray)) {
      problems.push(
        `${id}: 声明了 distribution: "release"，但 ${name} 还在 resources/market/packages/。\n` +
          `      那个目录整个会进 dmg —— 跑 node scripts/build-market.mjs ${id} 清掉它`,
      );
    }
  }
}

if (problems.length > 0) {
  console.error("检查 registry 源码：\n");
  for (const problem of problems) console.error(`  ${problem}`);
  console.error("");
  process.exit(1);
}

console.log(`检查 registry 源码：${plugins.length} 个条目的源码都在`);