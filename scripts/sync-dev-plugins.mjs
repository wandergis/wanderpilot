#!/usr/bin/env node
/**
 * 把仓库里的 market 插件同步到「已安装」目录，供 dev 模式用。
 *
 * ## 为什么需要这个
 *
 * `pnpm dev` 只跑 `build:plugins`，而它只扫 `plugins/builtin/`。
 * `plugins/market/` 下的插件（gis-studio / ssh-deck / example.focus）走的是
 * **打包好的 zip**：`node scripts/build-market.mjs <name>` → `resources/market/packages/<name>.zip`。
 *
 * 而应用读的既不是源码目录、也不是那个 zip —— 是 `<dataDir>/plugins/<id>/`。
 * 安装那一刻把 zip 解压到那里，之后**再也不看 zip 一眼**（`installFromArchive`
 * 拒绝覆盖已存在的 id）。
 *
 * 于是 dev 下改完 market 插件的表现是「怎么都看不到改动」：源码改了、
 * zip 也重新打了，但应用读的还是几小时前解压的那份。
 *
 * 这个脚本把已安装目录直接换成源码构建产物。只动 market 插件里
 * **已经装过**的那些 —— 没装的不该因为跑一次 dev 就被塞进来。
 *
 * ## 用法
 *
 *   node scripts/sync-dev-plugins.mjs            # 同步全部已装的 market 插件
 *   node scripts/sync-dev-plugins.mjs gis-studio # 只同步一个
 */

import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const marketSource = join(root, "plugins", "market");

/** 已安装插件的目录。跟 `apps/desktop` 的默认 appDataDir 一致。 */
const installedRoot = join(
  homedir(),
  "Library",
  "Application Support",
  "WanderPilot",
  "workbench",
  "plugins",
);

const only = process.argv[2];

if (!existsSync(marketSource)) {
  console.log("[sync-dev-plugins] 没有 plugins/market，跳过");
  process.exit(0);
}

if (!existsSync(installedRoot)) {
  console.log(`[sync-dev-plugins] 没找到已安装目录：${installedRoot}`);
  console.log("[sync-dev-plugins] 先在应用里装一次插件，之后这个脚本才有意义");
  process.exit(0);
}

const dirs = (await readdir(marketSource, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .filter((entry) => !only || entry.name === only)
  .filter((entry) => existsSync(join(marketSource, entry.name, "plugin.json")));

let synced = 0;
for (const dir of dirs) {
  const source = join(marketSource, dir.name);
  const manifest = JSON.parse(await readFile(join(source, "plugin.json"), "utf8"));
  const id = manifest.id ?? dir.name;
  const target = join(installedRoot, id);

  if (!existsSync(target)) {
    // 没装过就不塞进去 —— 装插件是用户的动作，不该被一次 dev 悄悄改变。
    console.log(`[sync-dev-plugins] ${id}：未安装，跳过`);
    continue;
  }

  /*
   * 先构建。
   *
   * market 插件的 dist 是 `npm run build` 产出的，不构建就等于把旧的 dist
   * 拷过去 —— 那正是这次要修的那个问题，不能自己再犯一遍。
   */
  const packageJson = join(source, "package.json");
  if (existsSync(packageJson)) {
    const build = spawnSync("npm", ["run", "build"], { cwd: source, stdio: "inherit" });
    if (build.status !== 0) {
      console.error(`[sync-dev-plugins] ${id}：构建失败，跳过`);
      continue;
    }
  }

  const dist = join(source, "dist");
  if (!existsSync(dist)) {
    console.error(`[sync-dev-plugins] ${id}：没有 dist，跳过`);
    continue;
  }

  /*
   * 原地替换 dist，其余文件跟着更新。
   *
   * 不清空整个目录，因为应用可能往里写过东西（比如插件自己的数据目录）。
   * 只替换 dist + 清单 + 文档。
   */
  await rm(join(target, "dist"), { recursive: true, force: true });
  await cp(dist, join(target, "dist"), { recursive: true });
  await cp(join(source, "plugin.json"), join(target, "plugin.json"));

  /*
   * `plugin.nls.json` 必须一起过去。
   *
   * manifest 里的 `title` 写的是 `%ui.panel%` 这种 key，翻译在这个文件里 ——
   * 漏了它，界面上直接显示 `%ui.panel%`。
   */
  for (const extra of ["README.md", "DESIGN.md", "ROADMAP.md", "demo", "plugin.nls.json"]) {
    const from = join(source, extra);
    if (!existsSync(from)) continue;
    const info = await stat(from);
    if (info.isDirectory()) {
      await rm(join(target, extra), { recursive: true, force: true });
      await cp(from, join(target, extra), { recursive: true });
    } else {
      await cp(from, join(target, extra));
    }
  }

  synced += 1;
  console.log(`[sync-dev-plugins] ${id}：已更新到 ${manifest.version ?? "?"}`);
}

if (synced === 0) {
  console.log("[sync-dev-plugins] 没有需要同步的插件");
} else {
  console.log(`[sync-dev-plugins] 完成，${synced} 个插件已更新 —— 重启应用生效`);
}