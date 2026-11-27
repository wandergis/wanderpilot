#!/usr/bin/env node
/**
 * Pre-flight check for a plugin directory — run it before installing.
 *
 * Self-contained on purpose. It reads exactly two things: the plugin it is pointed
 * at, and `api-surface.json` next to this file. No repo, no `tsx`, no node_modules.
 * That matters because the skill ships this checker to people developing plugins
 * inside the app, whose working directory has no WanderPilot checkout in it.
 *
 * What it catches is the set of mistakes that only surface *after* install — as a
 * red box in the panel, several minutes of writing later:
 *
 *   · `entry` pointing at a file that isn't there
 *   · `entry` pointing at TypeScript source, which the host will not execute
 *   · calling `api.ui.<name>` / `ctx.ui.<name>` for a name that doesn't exist
 *   · a UI entry that never exports `mount`, or a main module without `activate`
 *   · `plugin.nls.json` missing keys for some locale
 *
 * It is static analysis, not a sandbox. It cannot tell you whether the logic is right.
 *
 *   node plugin-check.mjs <plugin-dir>
 *
 * Exit 1 on problems, so it can gate a build.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const target = process.argv[2];

if (!target) {
  console.error("usage: node plugin-check.mjs <plugin-dir>");
  process.exit(2);
}

const dir = resolve(target);
const problems = [];
const fail = (msg) => problems.push(msg);

// ---------------------------------------------------------------- api surface

/**
 * The member-name snapshot, generated from types.ts by
 * `scripts/gen-plugin-api-surface.mjs` in the host repo and committed beside this
 * file. Reading it instead of the TypeScript source is what lets this script run
 * anywhere with plain `node`.
 */
let surface;
try {
  surface = JSON.parse(readFileSync(join(here, "api-surface.json"), "utf8"));
} catch {
  console.error("✗ api-surface.json is missing next to this script — the install is broken.");
  process.exit(2);
}
if (surface.version !== 1) {
  console.error(`✗ api-surface.json is version ${surface.version}; this script reads version 1.`);
  process.exit(2);
}

// ---------------------------------------------------------------- manifest

const manifestPath = join(dir, "plugin.json");
if (!existsSync(manifestPath)) {
  console.error(`✗ ${dir} has no plugin.json`);
  process.exit(1);
}

let manifest;
try {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
} catch (error) {
  console.error(`✗ plugin.json is not valid JSON: ${error.message}`);
  process.exit(1);
}

/**
 * The manifest rules that matter before install, restated here rather than imported.
 *
 * The host runs the real `validateManifest()` on load, and that stays the source of
 * truth for schema; duplicating it would drift. These are only the checks whose
 * failure mode is silent or confusing enough to be worth catching early, and each one
 * is spelled out so the reason is visible at the point of the rule.
 */
if (typeof manifest.id !== "string" || !/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/.test(manifest.id)) {
  fail(
    `plugin.json: id must be lowercase, dot/dash separated, and start+end alphanumeric ` +
      `(got ${JSON.stringify(manifest.id)}) — the host rejects the whole manifest otherwise`,
  );
}
if (typeof manifest.version !== "string" || !/^\d+\.\d+\.\d+/.test(manifest.version)) {
  fail(`plugin.json: version must be semver-ish (got ${JSON.stringify(manifest.version)})`);
}
if (typeof manifest.apiVersion !== "string") {
  fail("plugin.json: apiVersion is required");
}

const contributions = manifest.contributes ?? {};

// Commands: a duplicate id silently shadows the first handler.
const seenCommands = new Set();
for (const [i, command] of (contributions.commands ?? []).entries()) {
  if (!command?.id) {
    fail(`contributes.commands[${i}] has no id`);
    continue;
  }
  if (seenCommands.has(command.id)) fail(`contributes.commands[${i}]: duplicate id "${command.id}"`);
  seenCommands.add(command.id);
}

// ---------------------------------------------------------------- paths

/**
 * Every place the manifest names a shipped file. One rule, applied uniformly: the
 * path is relative, stays inside the plugin, and the thing it names exists.
 */
function checkPath(label, value, { mustBeJs = false, allowDir = false } = {}) {
  if (typeof value !== "string" || value.length === 0) {
    fail(`${label} is missing`);
    return null;
  }
  if (isAbsolute(value) || value.startsWith("\\") || value.split(/[\\/]/).includes("..")) {
    fail(`${label} must be a relative path inside the plugin: ${value}`);
    return null;
  }
  const full = resolve(dir, value);
  const rootWithSep = dir.endsWith("/") ? dir : `${dir}/`;
  if (!full.startsWith(rootWithSep)) {
    fail(`${label} escapes the plugin directory: ${value}`);
    return null;
  }
  if (!existsSync(full)) {
    fail(`${label} points at a file that does not exist: ${value}`);
    return null;
  }
  const stat = statSync(full);
  // `skills` and `themes` accept a directory; every entry inside is loaded.
  if (allowDir && stat.isDirectory()) return full;
  if (!stat.isFile()) {
    fail(`${label} is not a file: ${value}`);
    return null;
  }
  if (mustBeJs) {
    const ext = extname(value);
    if (ext !== ".js" && ext !== ".mjs" && ext !== ".cjs") {
      // The plugin protocol picks content-type from the extension. `.tsx` resolves to
      // application/octet-stream and the browser refuses to execute it — the panel
      // shows "Failed to fetch dynamically imported module" instead of your UI.
      fail(
        `${label} is ${ext}, which the host will not execute — point it at built JS ` +
          `(.mjs / .js), or build the sources first: ${value}`,
      );
      return null;
    }
  }
  return full;
}

if (manifest.main) checkPath("main", manifest.main);

const uiEntries = new Map();
for (const key of ["ui", "chatBlocks", "context", "fileViewers", "artifactRenderers"]) {
  const list = contributions[key];
  if (!Array.isArray(list)) continue;
  list.forEach((item, i) => {
    const full = checkPath(`contributes.${key}[${i}].entry`, item?.entry, { mustBeJs: true });
    if (full && key === "ui") uiEntries.set(i, { full, entry: item.entry });
  });
}

for (const [i, theme] of (contributions.themes ?? []).entries()) {
  checkPath(`contributes.themes[${i}]`, theme, { allowDir: true });
}
for (const [i, skill] of (contributions.skills ?? []).entries()) {
  checkPath(`contributes.skills[${i}]`, typeof skill === "string" ? skill : skill?.path, {
    allowDir: true,
  });
}

// ---------------------------------------------------------------- nls

if (existsSync(join(dir, "plugin.nls.json"))) {
  try {
    const nls = JSON.parse(readFileSync(join(dir, "plugin.nls.json"), "utf8"));
    const langs = Object.keys(nls);
    if (langs.length === 0) fail("plugin.nls.json declares no languages");
    const used = new Set(
      [...JSON.stringify(manifest).matchAll(/%([a-zA-Z0-9_.-]+)%/g)].map((m) => m[1]),
    );
    for (const key of used) {
      // A missing key falls back to the raw key, so the user sees `%command.start%`.
      const missing = langs.filter((lang) => !(key in (nls[lang] ?? {})));
      if (missing.length > 0) {
        fail(`plugin.nls.json: "${key}" is missing in ${missing.join(", ")}`);
      }
    }
  } catch (error) {
    fail(`plugin.nls.json is not valid JSON: ${error.message}`);
  }
}

// ---------------------------------------------------------------- api members

/**
 * Scans for `api.<group>.<member>` and `ctx.<group>.<member>` and checks the member
 * against the snapshot. Deliberately not a parser: a string-literal member call is
 * what goes wrong, and a regex catches it without needing the file to compile.
 */
function scanApis(file) {
  const text = readFileSync(file, "utf8");
  const where = relative(dir, file);

  const report = (index, known, path) => {
    const line = text.slice(0, index).split("\n").length;
    fail(
      `${where}:${line} — ${path} does not exist. ` +
        `Known: ${known.slice(0, 10).join(", ")}${known.length > 10 ? ", …" : ""}`,
    );
  };

  // The lookbehind matters: without it this file matches itself. A member lookup on
  // the snapshot object reads as a plain call on the api surface, and running the
  // checker over the skill that ships it reports a phantom error. Any identifier
  // character immediately before the object name means it is a property of
  // something else, not a plugin talking to the host.
  for (const m of text.matchAll(/(?<![\w.$])api\.(ui|format|services)\.([a-zA-Z][a-zA-Z0-9]*)/g)) {
    const known = surface.api[m[1]];
    if (Array.isArray(known) && !known.includes(m[2])) report(m.index, known, `api.${m[1]}.${m[2]}`);
  }
  for (const m of text.matchAll(/(?<![\w.$])ctx\.ui\.([a-zA-Z][a-zA-Z0-9]*)/g)) {
    if (!surface.ctx.ui.includes(m[1])) report(m.index, surface.ctx.ui, `ctx.ui.${m[1]}`);
  }
}

function* walk(current) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = join(current, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (/\.(mjs|js|cjs|ts|tsx|jsx)$/.test(entry.name)) yield full;
  }
}

for (const file of walk(dir)) scanApis(file);

// ---------------------------------------------------------------- exports

const hasExport = (text, name) =>
  new RegExp(
    String.raw`export\s+(async\s+)?function\s+${name}\b` +
      String.raw`|export\s+(const|let|var)\s+${name}\b` +
      String.raw`|export\s*\{[^}]*\b${name}\b`,
  ).test(text);

for (const [i, { full, entry }] of uiEntries) {
  // A missing export fails at install with "does not provide an export named 'mount'",
  // which is a good message — but it arrives after the whole plugin is written.
  if (!hasExport(readFileSync(full, "utf8"), "mount")) {
    fail(`contributes.ui[${i}].entry (${entry}) does not export \`mount\``);
  }
}

if (manifest.main) {
  const full = resolve(dir, manifest.main);
  if (existsSync(full) && !hasExport(readFileSync(full, "utf8"), "activate")) {
    // Without this the plugin loads and simply does nothing — no error anywhere.
    fail(`${manifest.main} does not export \`activate\``);
  }
}

// ---------------------------------------------------------------- report

const label = relative(process.cwd(), dir) || dir;

if (problems.length === 0) {
  console.log(`✓ ${label} — no problems`);
  process.exit(0);
}

for (const p of problems) console.error(`  ✗ ${p}`);
console.error(`\n${label}: ${problems.length} problem(s)`);
console.error("Each of these would otherwise surface only after the plugin is loaded,");
console.error("as a red box in the panel.");
process.exit(1);