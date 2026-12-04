#!/usr/bin/env node
/**
 * Packs every market package and writes the result back into `plugins/registry.json`.
 *
 * `registry.json` is the one list. It is what the app reads at runtime
 * (`readCatalog`), so a second generated index would be a second source of truth —
 * two files naming the same packages, drifting apart the first time one is edited
 * and the other is not. The build therefore does not produce a catalog; it
 * **annotates** the existing one with the facts only a build can know:
 *
 *   source     where the package's source lives (hand-written, in the repository)
 *   download   the built zip, relative to resources/market/
 *   sha256     so a download can be verified
 *   size       so a card can say how big it is
 *
 *   plugins/market/ssh-deck/         source, in the repository
 *   resources/market/packages/*.zip  built output, gitignored
 *   plugins/registry.json            the list, updated in place
 *
 * Why the zip is not in the repository: it is a delivery artifact. Committing it
 * would put an unreviewable binary next to the code it came from, so a diff could
 * not show what changed, and the two copies would drift the moment someone edited
 * `src/` without repacking. Same rule the app already follows for `plugins/builtin`
 * (source here, `build/` generated) and `resources/runtime/bin` (fetched).
 *
 *   node scripts/build-market.mjs            # every package
 *   node scripts/build-market.mjs ssh-deck   # one, leaving the others' fields alone
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const marketSourceDir = join(root, "plugins", "market");
const registryPath = join(root, "plugins", "registry.json");
const packagesDir = join(root, "resources", "market", "packages");
/**
 * 不随包的插件 zip。
 *
 * 放在 `release/` 而不是 `resources/` —— 这是**发布产物**，跟 dmg 同级，
 * 不是应用资源。`release/` 已经在 .gitignore 里，也跟着清理逻辑走。
 */
const releasePluginsDir = join(root, "release", "plugins");

/**
 * 不随包的插件发到哪里。
 *
 * 一个**滚动的** tag，不是版本号 —— 见下面 `download` 那段。
 * `WANDERPILOT_PLUGIN_REPO` 让 fork 能指自己的仓库。
 */
const REPO = process.env.WANDERPILOT_PLUGIN_REPO?.trim() || "wandergis/wanderpilot";
const PLUGIN_RELEASE_TAG = "plugins";

/**
 * 仓库是不是公开的。
 *
 * **release asset 的下载地址在私有仓库上是 401/404 的** —— 它对匿名请求一律
 * 不返回字节。所以「把 zip 放 release 里，应用直接下载」这个方案只在公开仓库
 * 成立。我第一版没查这一条，上传成功、asset 状态 `uploaded`、`gh release view`
 * 一切都对，但 `curl` 拿到 404 —— 因为请求没有 token，而用户装插件时更不会有。
 *
 * 返回 `undefined` 表示查不到（没装 gh、没网）。查不到时按私有处理：
 * 打出一个打不开的市场，比打出一个装不上的市场更糟。
 */
function repoIsPublic() {
  try {
    const out = execFileSync("gh", ["repo", "view", REPO, "--json", "visibility", "--jq", ".visibility"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 15_000,
    }).trim();
    return out === "PUBLIC";
  } catch {
    return undefined;
  }
}

/** 只有真的要发一个 release 分发的包时才去问，别让每次构建都多一次网络往返。 */
let publicRepoCache;
function assertReleaseDistributionUsable(id) {
  if (publicRepoCache === undefined) publicRepoCache = repoIsPublic();
  if (publicRepoCache === true) return;
  console.error(
    `\n✗ ${id} 声明了 distribution: "release"，但仓库 ${REPO} 不是公开的。\n` +
      (publicRepoCache === undefined
        ? `  查不到仓库可见性（gh 没装或没登录？）—— 按私有处理。\n`
        : `  私有仓库的 release asset 匿名请求拿不到字节，应用装插件时就会 404。\n`) +
      `\n  要么把仓库开源，要么去掉 plugins/market/${id}/market.json 里的\n` +
      `  "distribution": "release" —— 让它随包一起发。\n`,
  );
  process.exit(1);
}
const packScript = join(
  root,
  "plugins/builtin/plugin-dev/skills/plugin-development/scripts/plugin-pack.mjs",
);

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/**
 * Finds the package directories to build.
 *
 * A directory without a `plugin.json` is not a package; skipping it means a stray
 * `.gitkeep` or an editor backup does not fail the build.
 */
function discover(only) {
  if (!existsSync(marketSourceDir)) return [];
  return readdirSync(marketSourceDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => !only || entry.name === only)
    .filter((entry) => existsSync(join(marketSourceDir, entry.name, "plugin.json")))
    .map((entry) => ({ name: entry.name, dir: join(marketSourceDir, entry.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Runs the package's own build when it has one.
 *
 * A ui entry pointing into `dist/` is a build output; shipping it without running
 * the build would ship whatever happened to be there. A package whose `main` is
 * hand-written and whose ui entries sit outside `dist/` needs no step, and
 * `npm run build` would fail on a missing script.
 */
function needsBuild(dir, manifest) {
  const entries = (manifest.contributes?.ui ?? [])
    .map((item) => item.entry)
    .filter((entry) => typeof entry === "string");
  if (!entries.some((entry) => entry.startsWith("dist/"))) return false;
  const pkg = existsSync(join(dir, "package.json")) ? readJson(join(dir, "package.json")) : null;
  return typeof pkg?.scripts?.build === "string";
}

const only = process.argv[2];
const packages = discover(only);
if (packages.length === 0) {
  console.log(`build-market: no packages found${only ? ` matching ${only}` : ""}`);
  process.exit(only ? 1 : 0);
}

const registry = readJson(registryPath);
const byId = new Map(registry.plugins.map((plugin) => [plugin.id, plugin]));

mkdirSync(packagesDir, { recursive: true });

let total = 0;
for (const { name, dir } of packages) {
  const manifest = readJson(join(dir, "plugin.json"));

  // Market-only metadata lives in `market.json` beside the source: category,
  // keywords and screenshots describe how the package is listed, which is not a
  // property of the plugin — the same code can be filed differently by different
  // markets. `plugin.json` is the runtime contract and is validated by the host.
  const marketPath = join(dir, "market.json");
  const marketMeta = existsSync(marketPath) ? readJson(marketPath) : {};

  // `node_modules` is gitignored, so a fresh clone (and CI) has none. Installing
  // here rather than telling the reader to do it keeps the build one command —
  // and a build that stops to explain itself mid-run is a build people run by
  // hand and get wrong. `npm ci` when a lockfile exists: it installs exactly the
  // locked tree, so a package cannot drift between one machine and another.
  // Only when the package declares dependencies. `npm install` in a folder with
  // no `package.json` walks up to the nearest one — for a package sitting inside
  // this repository that is the monorepo root, and it would try to install the
  // workbench's own tree into a plugin directory that needs nothing.
  const pkgPath = join(dir, "package.json");
  if (existsSync(pkgPath) && !existsSync(join(dir, "node_modules"))) {
    const lock = join(dir, "package-lock.json");
    const args = existsSync(lock) ? ["ci"] : ["install"];
    process.stdout.write(`  ${name}: ${args[0]} (no node_modules)\n`);
    execFileSync("npm", args, { cwd: dir, stdio: "inherit" });
  }

  if (needsBuild(dir, manifest)) {
    process.stdout.write(`  ${name}: build\n`);
    execFileSync("npm", ["run", "build"], { cwd: dir, stdio: "inherit" });
  }

  /*
   * 分发方式在这里就要定，因为**输出目录**由它决定。
   *
   * `extraResources` 把 `resources/market` 整个复制进 dmg，所以一个 zip 只要
   * 落在 `resources/market/packages/` 就必然会进包。想让某个插件不随包，唯一
   * 的办法是让它的 zip 从一开始就不在这里 —— 打完再删是自欺欺人。
   *
   *   resources/market/packages/   随包，安装是本地复制
   *   release/plugins/             随 release 上传，安装是网络下载
   */
  const distribution = marketMeta.distribution === "release" ? "release" : "bundled";
  if (distribution === "release") assertReleaseDistributionUsable(name);
  const outDir = distribution === "release" ? releasePluginsDir : packagesDir;
  mkdirSync(outDir, { recursive: true });

  // The archive name carries the version, so a cached download can never be
  // mistaken for a newer one and two versions can coexist during a rollout.
  const zipName = `${manifest.id}-${manifest.version}.zip`;
  const zipPath = join(outDir, zipName);

  /**
   * A same-version archive whose bytes change is a bug, not a rebuild.
   *
   * ssh-deck shipped 0.1.2 twice with different contents: the second one fixed a
   * download that never wrote a file. Anyone who already had 0.1.2 was never
   * offered the fix, because the market compares versions and the version said
   * nothing had changed. Packing is reproducible, so an identical source gives an
   * identical hash — a different hash here means the source moved without the
   * version doing the same.
   */
  const previousHash = existsSync(zipPath) ? sha256(zipPath) : undefined;
  // Drop this package's older archives. The filename carries the version so a
  // cached download cannot be confused for a newer one, but nothing ever removed
  // the previous one — after two releases the app shipped every version it had
  // ever built, and the market listed only the newest, so the rest was dead
  // weight in the dmg. Only this id's files: other packages are not ours to
  // delete.
  /*
   * 两个目录都要清，不只是这次的 `outDir`。
   *
   * 一个插件从「随包」改成「从网络下载」时，它的 zip 还在
   * `resources/market/packages/` 里 —— 那是**上一次构建的产物**，而
   * `extraResources` 会把它原样复制进 dmg。只清 `outDir` 的话，改完
   * `distribution` 之后打出来的包**还是带着 7 MB 的 GIS 插件**，而 registry
   * 已经改成网络地址了；两边不一致，装的时候才发现。
   */
  for (const dir of [packagesDir, releasePluginsDir]) {
    if (!existsSync(dir)) continue;
    for (const stale of readdirSync(dir)) {
      if (dir === outDir && stale === zipName) continue;
      if (!stale.startsWith(`${manifest.id}-`)) continue;
      rmSync(join(dir, stale), { force: true });
    }
  }
  process.stdout.write(`  ${name}: pack\n`);
  execFileSync(process.execPath, [packScript, dir, "--out", zipPath], { stdio: "inherit" });

  if (previousHash && previousHash !== sha256(zipPath)) {
    process.stderr.write(
      `\n✗ ${manifest.id} ${manifest.version} packed differently than the archive already here.\n` +
        `  Its contents changed without the version changing, so anyone who already\n` +
        `  installed ${manifest.version} will never be offered the update — the market\n` +
        `  compares versions. Bump ${join(relative(root, dir), "plugin.json")} instead.\n` +
        `\n  If this version was never published and you are iterating locally, delete\n` +
        `  the archive and pack again:\n` +
        `    rm ${relative(root, zipPath)}\n\n`,
    );
    process.exit(1);
  }

  const size = statSync(zipPath).size;
  total += size;

  const entry = byId.get(manifest.id) ?? { id: manifest.id };
  byId.set(manifest.id, entry);

  // Fields the build can derive are overwritten; fields a person writes (name,
  // description, changelog, nls, category) are only filled when absent, so this
  // script never clobbers an edit made by hand.
  const nlsPath = join(dir, "plugin.nls.json");
  const nls = existsSync(nlsPath) ? readJson(nlsPath) : {};
  // The manifest writes `%key%` anyway the author likes — `%name%` in one plugin,
  // `%plugin.name%` in another — and `localizeManifest` looks that key up
  // verbatim. The registry is a different shape: it only carries `name`,
  // `description`, `category` and `changelog`, flat. Copying the plugin's
  // dictionary in unchanged put its real strings under keys the catalog drops, so
  // a fully translated plugin showed up in English.
  const nlsText = (locale) => {
    const dictionary = nls[locale] ?? {};
    // The placeholder text *is* the key, verbatim — `%plugin.name%` reads
    // `dictionary["plugin.name"]`. No prefix stripping, no second name to try:
    // one rule, so a plugin that follows the convention cannot be read wrongly
    // and a plugin that does not is visibly wrong instead of quietly guessed at.
    const read = (placeholder) => {
      if (typeof placeholder !== "string") return undefined;
      return dictionary[placeholder.replace(/^%|%$/g, "")];
    };
    const text = {
      name: read(manifest.name),
      description: read(manifest.description),
    };
    const category = read(manifest.category) ?? marketMeta.category;
    if (category) text.category = category;
    return Object.fromEntries(Object.entries(text).filter(([, value]) => typeof value === "string"));
  };
  const catalogNls = Object.fromEntries(
    Object.keys(nls)
      .map((locale) => [locale, nlsText(locale)])
      .filter(([, text]) => Object.keys(text).length > 0),
  );
  const fallback = Object.values(catalogNls)[0] ?? {};
  const setIfAbsent = (key, value) => {
    if (entry[key] === undefined && value !== undefined) entry[key] = value;
  };

  setIfAbsent("name", fallback.name ?? manifest.name);
  setIfAbsent("description", fallback.description ?? manifest.description ?? "");
  setIfAbsent("category", marketMeta.category ?? manifest.category ?? "Plugins");
  // Version and apiVersion describe the artifact that was just built, so they are
  // overwritten rather than filled in — leaving a stale `version` next to a fresh
  // `download` names two different packages in one entry.
  entry.version = manifest.version;
  entry.apiVersion = manifest.apiVersion;
  setIfAbsent("minAppVersion", manifest.minAppVersion);
  setIfAbsent("capabilities", manifest.capabilities);
  if (Object.keys(catalogNls).length > 0) entry.nls = catalogNls;
  if (Array.isArray(marketMeta.keywords)) entry.keywords = marketMeta.keywords;
  if (Array.isArray(marketMeta.screenshots) && marketMeta.screenshots.length > 0) {
    entry.screenshots = marketMeta.screenshots;
  }

  // Where the source lives, relative to the repository root. Kept so a stale
  // `download` can be traced back to the package that produced it.
  entry.source = `plugins/market/${name}`;
  delete entry.path;
  entry.sha256 = sha256(zipPath);
  entry.size = size;

  /*
   * 分发方式：随包，还是从网络下载。
   *
   * `distribution: "release"` 的包**不进 dmg**，zip 作为独立 release 的
   * asset 上传，`download` 是那个 asset 的完整 https 地址。
   *
   * 用它的理由不是「省 7 MB」—— 用户要的是「按需下载安装」这个形态。所以
   * 判断标准不是「多大算大」，而是**这个插件是不是所有人都会装**。内置的
   * 才对所有人有意义；选装的从网络来。
   *
   * ## 为什么用固定的 tag，而不是当前版本号
   *
   * `v0.7.6` 这种 tag 每个版本都变，写进 registry 之后，同一个插件在
   * 0.7.6 和 0.7.7 里就是两个不同的 URL —— 于是每次发版都要重新打包上传
   * 一遍没变过的插件，而任何一个版本的 registry 只在自己那个 tag 下有效。
   *
   * `plugins` 是一个**滚动的** tag：每次发版覆盖同名 asset，URL 永远不变。
   * 代价是旧版本的应用也会装到最新版插件，所以插件必须保持向后兼容 ——
   * 而 `minAppVersion` / `apiVersion` 就是为此存在的，安装前会校验。
   */
  entry.distribution = distribution;
  entry.download =
    distribution === "release"
      ? `https://github.com/${REPO}/releases/download/${PLUGIN_RELEASE_TAG}/${zipName}`
      : `packages/${zipName}`;
}

registry.plugins = [...byId.values()];
writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`, "utf8");

const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;
console.log(`build-market: ${packages.length} package(s), ${kb(total)} → ${registryPath}`);