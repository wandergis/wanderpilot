#!/usr/bin/env node
/**
 * Packs a plugin directory into a `.zip` that `plugin_install` accepts.
 *
 * Why a script and not a `zip -r` line in the docs: deciding what to leave out is the
 * whole value, and it is not one list — it is one question asked per dependency.
 *
 * The acceptance test is: **it runs on someone else's machine with nothing installed.**
 * A plugin folder in development is nowhere near that. It holds `vite` and
 * `typescript` (tens of megabytes of build tools the plugin never loads), `src/` next
 * to `dist/` (two copies that drift), a preview harness, `.git` — and, on the other
 * side, it may be missing the one thing that is genuinely required: the package
 * `main.mjs` imports at runtime.
 *
 * So the rule is not "drop node_modules". It is "drop everything the host will not
 * look for while the plugin runs, and keep everything it will". See the two helpers
 * below, which is where that question actually gets answered.
 *
 * Writes `<id>-<version>.zip` next to the plugin directory by default.
 *
 *   node plugin-pack.mjs <plugin-dir> [--out <file.zip>] [--keep-src]
 *
 * `--keep-src` includes `src/` for plugins that ship prebuilt JS and want the sources
 * alongside. Off by default: a deliverable is the thing that runs.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { readdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
// fflate ships inside the skill: a plugin author has no node_modules of their own.
import { zipSync } from "./vendor/fflate.mjs";

const args = process.argv.slice(2);
const dirArg = args.find((a) => !a.startsWith("--"));
if (!dirArg) {
  console.error("usage: node plugin-pack.mjs <plugin-dir> [--out <file.zip>] [--keep-src]");
  process.exit(2);
}

const flag = (name) => args.includes(`--${name}`);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const dir = resolve(dirArg);

/**
 * Never shipped. Each entry is a decision, not a default:
 *
 *   src           the sources, unless --keep-src; the entry points at built JS
 *   .git          history, not content
 *   .workbench    local scratch — preview harnesses, screenshots
 *
 * `node_modules` is not on this list — see below.
 */
/**
 * `node_modules` is not a blanket exclude, and getting this wrong ships a plugin that
 * installs and then dies on its first command.
 *
 * Two kinds of dependency live in one folder:
 *
 *   UI deps (react, xterm)   bundled into `dist/` by Vite — shipping the tree again
 *                            would double the archive for nothing
 *   main.mjs deps (ssh2)     resolved by Node at runtime from the plugin's own
 *                            `node_modules` — leaving them out means
 *                            ERR_MODULE_NOT_FOUND on someone else's machine
 *
 * So the tree is kept when the main module imports anything that is not a `node:`
 * builtin or a relative path, and dropped otherwise. Checked before the walk, because
 * the exclude list is what the walk reads.
 */
const EXCLUDE = new Set([".git", ".workbench", "preview", ".DS_Store"]);
if (!flag("keep-src")) EXCLUDE.add("src");

let manifest;
try {
  manifest = JSON.parse(readFileSync(join(dir, "plugin.json"), "utf8"));
} catch (error) {
  console.error(`✗ ${dir} has no readable plugin.json (${error.message})`);
  process.exit(1);
}
for (const key of ["id", "version"]) {
  if (!manifest[key]) {
    console.error(`✗ plugin.json is missing "${key}" — the archive name comes from it`);
    process.exit(1);
  }
}

/**
 * Does the main module need the dependency tree at runtime?
 *
 * Only bare specifiers count: `node:fs` is a builtin, `./x.mjs` ships with the
 * plugin, and both resolve without a `node_modules`. Anything else is a package the
 * host will look for next to the plugin.
 */
/**
 * The bare package names `main.mjs` imports.
 *
 * `node:fs` is a builtin and `./x.mjs` ships with the plugin — neither needs a
 * `node_modules`. Everything else is a package the host resolves from the plugin
 * folder at runtime.
 */
function mainImports() {
  if (!manifest.main) return [];
  const mainPath = join(dir, manifest.main);
  if (!existsSync(mainPath)) return [];
  const source = readFileSync(mainPath, "utf8");
  const found = new Set();
  for (const match of source.matchAll(/(?:^|\n)\s*import\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/g)) {
    const specifier = match[1];
    if (specifier.startsWith(".") || specifier.startsWith("node:")) continue;
    // `@scope/name/sub` → `@scope/name`; `name/sub` → `name`.
    const parts = specifier.split("/");
    found.add(specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]);
  }
  return [...found];
}

/**
 * The packages that must ship, or `null` for "the whole tree".
 *
 * Keeping the entire `node_modules` works and is what a first pass does — measured at
 * 2853 files / 34 MB for this plugin, because it drags TypeScript (23 MB) and Vite
 * along. Those are build tools; they exist to produce `dist/`, and the plugin never
 * loads them.
 *
 * So the walk keeps only the names under `dependencies` plus their transitive
 * dependencies, read from each package's own manifest. Anything not reachable from a
 * declared runtime dependency is a dev tool and is dropped.
 */
function runtimePackages(imports) {
  const pkgPath = join(dir, "package.json");
  if (!existsSync(pkgPath)) return null;
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  } catch {
    return null;
  }
  /*
   * Start from what `main.mjs` actually imports, not from every declared dependency.
   *
   * A plugin with a React panel declares react, react-dom and xterm too — but those
   * are bundled into `dist/` by Vite and the host never resolves them from the plugin
   * folder. Shipping them again added 3 MB of files that nothing loads.
   */
  const declared = Object.keys(pkg.dependencies ?? {}).filter((name) => imports.includes(name));
  if (declared.length === 0) return new Set();

  const keep = new Set();
  const queue = [...declared];
  while (queue.length > 0) {
    const name = queue.shift();
    if (keep.has(name)) continue;
    keep.add(name);
    const manifestPath = join(dir, "node_modules", name, "package.json");
    if (!existsSync(manifestPath)) continue;
    let dep;
    try {
      dep = JSON.parse(readFileSync(manifestPath, "utf8"));
    } catch {
      continue;
    }
    queue.push(...Object.keys(dep.dependencies ?? {}));
    // Optional deps are skipped on purpose: they are platform-specific accelerators,
    // and a missing one degrades to the pure-JS path the package already has.
  }
  return keep;
}

const bareImports = mainImports();
const keepModules = bareImports.length > 0;
const runtime = keepModules ? runtimePackages(bareImports) : new Set();
if (!keepModules) EXCLUDE.add("node_modules");

/**
 * The timestamp written into every zip entry.
 *
 * 1980-01-01 is the earliest date the zip format can express, and it is built
 * from *local* fields on purpose: the header stores wall-clock components, so a
 * fixed UTC instant would still produce different bytes in different timezones.
 */
const FIXED_MTIME = new Date(1980, 0, 1).getTime();

const files = {};
let total = 0;

/**
 * Walks a `node_modules` directory, keeping only the packages the plugin loads at
 * runtime.
 *
 * Scoped packages (`@xterm/xterm`) take two segments, so the shape differs by one
 * level: `<nm>/react` versus `<nm>/@xterm/xterm`. Handling them in one recursive walk
 * needs a "am I inside a scope?" check on every step, which is where this kind of code
 * usually goes wrong. Splitting on whether the entry starts with `@` keeps each branch
 * a straight line.
 */
async function walkModules(nodeModules) {
  for (const entry of await readdir(nodeModules, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = join(nodeModules, entry.name);

    if (entry.name.startsWith("@")) {
      for (const child of await readdir(full, { withFileTypes: true })) {
        if (!child.isDirectory()) continue;
        if (runtime && !runtime.has(`${entry.name}/${child.name}`)) continue;
        await walk(join(full, child.name));
      }
      continue;
    }

    if (runtime && !runtime.has(entry.name)) continue;
    await walk(full);
  }
}

async function walk(current) {
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (EXCLUDE.has(entry.name)) continue;

    if (entry.isDirectory()) {
      if (entry.name === "node_modules") {
        if (keepModules) await walkModules(full);
        continue;
      }
      await walk(full);
      continue;
    }

    if (!entry.isFile()) continue;
    const rel = relative(dir, full).split(sep).join("/");
    const bytes = new Uint8Array(readFileSync(full));
    // Every entry carries the same timestamp, so packing the same sources twice
    // produces the same bytes.
    //
    // Without this, fflate defaults to `Date.now()` per entry and the archive
    // differs on every run — which breaks the one promise a version number
    // makes: same version, same content. `build-market` records the zip's sha256
    // in the registry, so two builds of 0.3.0 would publish two different
    // checksums for one version.
    //
    // 1980-01-01 local, not a UTC instant: the zip header stores wall-clock
    // fields, so a fixed UTC timestamp would still differ between timezones.
    // `new Date(1980, 0, 1)` is that same wall clock everywhere.
    files[rel] = [bytes, { mtime: FIXED_MTIME }];
    total += bytes.length;
  }
}

await walk(dir);

// The entry points have to survive the exclude list — a `dist/` that was excluded
// because it is rebuilt somewhere else would otherwise produce an archive that
// installs and then fails to mount.
const referenced = [
  manifest.main,
  ...(manifest.contributes?.ui ?? []).map((u) => u?.entry),
  ...(manifest.contributes?.chatBlocks ?? []).map((u) => u?.entry),
  ...(manifest.contributes?.context ?? []).map((u) => u?.entry),
  ...(manifest.contributes?.fileViewers ?? []).map((u) => u?.entry),
  ...(manifest.contributes?.artifactRenderers ?? []).map((u) => u?.entry),
].filter((p) => typeof p === "string" && p.length > 0);

const missing = referenced.filter((p) => !(p.split("\\").join("/") in files));
if (missing.length > 0) {
  console.error(`✗ these files the manifest points at are not in the archive:`);
  for (const m of missing) console.error(`    ${m}`);
  console.error("  Build first (npm run build), or drop the exclude that removed them.");
  process.exit(1);
}

/*
 * UI 入口里不能出现 `/assets/…` 这种绝对路径。
 *
 * 面板加载自 `wander-plugin://<id>/r<revision>/dist/panel.mjs`，绝对路径会被
 * 解析成 `wander-plugin://<id>/assets/…` —— revision 和 dist 两段全丢，运行时
 * 404。而 404 的表现只是「图不出来」「worker 不工作」，跟路径毫无关系。
 *
 * 构建器要配 `base: ""` + 相对 URL（Vite：`renderBuiltUrl`），产出的是
 * `new URL("assets/…", import.meta.url)`。这条检查就是看它有没有配。
 */
const absoluteAsset = [];
for (const entry of referenced) {
  const rel = entry.split("\\").join("/");
  const bundled = files[rel];
  if (!bundled) continue;
  /*
   * `files` 存的是 `Uint8Array`，不是 Buffer —— `Uint8Array#toString` 会给出
   * "101,120,112,…" 这种数字串，正则在上面永远不匹配，检查就变成永远绿的。
   * 必须显式用 Buffer 解码。这条是我第一版写错、反向验证才发现的。
   */
  const text = Buffer.from(bundled[0]).toString("utf8");
  // `new Worker("/assets/x.js")` / `"/assets/x.js"` / `'/assets/x.js'` 都要抓；
  // 相对形式 `"assets/x.js"` 和 `new URL(…, import.meta.url)` 不会命中。
  const hit = /["'`]\/(assets|chunks|static)\//.test(text);
  if (hit) absoluteAsset.push(rel);
}
if (absoluteAsset.length > 0) {
  console.error(`✗ these UI entries reference build assets by absolute path:`);
  for (const m of absoluteAsset) console.error(`    ${m}`);
  console.error("  The panel is served from wander-plugin://<id>/r<revision>/<entry>, so");
  console.error('  "/assets/x.js" resolves to wander-plugin://<id>/assets/x.js — the revision');
  console.error("  and entry directories are dropped, and the asset 404s at runtime.");
  console.error("  Emit relative URLs instead:");
  console.error('    base: "",');
  console.error("    experimental: { renderBuiltUrl: () => ({ relative: true }) },");
  process.exit(1);
}

/*
 * A missing README is a note, not a failure.
 *
 * It matters — once shipped, the zip is the only thing the recipient has, and a
 * plugin without one is a tab with an unclear name. But this is a recommendation, and
 * a pack step that refuses to run is the kind of rule people route around instead of
 * following, which leaves the warning unread as well.
 */
if (!("README.md" in files)) {
  // Say what is missing *and* what to write. "Add a README" alone leaves the author
  // staring at an empty file; naming the four sections is the difference between a
  // reminder that gets acted on and one that gets ignored.
  console.error("");
  console.error("· no README.md");
  console.error("  The zip is all the recipient gets — no folder to browse, no source to read.");
  console.error("  A short one answers what they will actually ask:");
  console.error("    1. 一句话是什么");
  console.error("    2. 装完在哪（哪个 slot，标签叫什么）");
  console.error("    3. 怎么用");
  console.error("    4. 它碰了什么（读哪些文件、连什么网络、存到哪）");
  console.error("  半屏以内就够。打包继续。");
  console.error("");
}

const out = resolve(opt("out") ?? join(dirname(dir), `${manifest.id}-${manifest.version}.zip`));
await writeFile(out, Buffer.from(zipSync(files, { level: 6 })));

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`packed ${basename(dir)} → ${out}`);
console.log(`  ${Object.keys(files).length} files, ${kb(total)} raw, ${kb(statSync(out).size)} zipped`);
console.log(`  entry points present: ${referenced.length}`);
console.log(`  node_modules: ${keepModules ? "included (main.mjs imports a package)" : "excluded (no runtime deps)"}`);