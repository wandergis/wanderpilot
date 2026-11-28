#!/usr/bin/env node
/**
 * Packs a plugin directory into a `.zip` that `plugin_install` accepts.
 *
 * Why a script and not a `zip -r` line in the docs: the exclude list is the whole
 * value here. A plugin folder in development holds `node_modules`, `src`, a preview
 * harness, `.git`, and often a `dist/` that was built for the wrong platform. Zip all
 * of it and the archive is tens of megabytes of things the host will never load —
 * and worse, it ships the sources next to the build output, so the two drift.
 *
 * Writes `<id>-<version>.zip` next to the plugin directory by default.
 *
 *   node plugin-pack.mjs <plugin-dir> [--out <file.zip>] [--keep-src]
 *
 * `--keep-src` includes `src/` for plugins that ship prebuilt JS and want the sources
 * alongside. Off by default: a deliverable is the thing that runs.
 */
import { readFileSync, statSync } from "node:fs";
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
 *   node_modules  the host resolves a plugin's own deps at its install location; a
 *                 copied tree from another machine may hold the wrong platform's
 *                 native builds, and it is always the largest thing in the folder
 *   src           the sources, unless --keep-src; the entry points at built JS
 *   .git          history, not content
 *   .workbench    local scratch — preview harnesses, screenshots
 *   dist          rebuilt below from whatever the manifest actually points at, so a
 *                 stale build cannot ride along
 */
const EXCLUDE = new Set(["node_modules", ".git", ".workbench", "preview", ".DS_Store"]);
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

const files = {};
let total = 0;

async function walk(current) {
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (EXCLUDE.has(entry.name)) continue;
    if (entry.isDirectory()) {
      await walk(full);
      continue;
    }
    if (!entry.isFile()) continue;
    const rel = relative(dir, full).split(sep).join("/");
    const bytes = new Uint8Array(readFileSync(full));
    files[rel] = bytes;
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

const out = resolve(opt("out") ?? join(dirname(dir), `${manifest.id}-${manifest.version}.zip`));
await writeFile(out, Buffer.from(zipSync(files, { level: 6 })));

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`packed ${basename(dir)} → ${out}`);
console.log(`  ${Object.keys(files).length} files, ${kb(total)} raw, ${kb(statSync(out).size)} zipped`);
console.log(`  entry points present: ${referenced.length}`);