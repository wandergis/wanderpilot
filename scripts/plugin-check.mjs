#!/usr/bin/env node
/**
 * Pre-flight check for a plugin directory, run before installing it.
 *
 * Why this exists: `validateManifest()` only checks the manifest's own shape — the
 * schema, duplicate ids, self-dependencies. Everything that actually goes wrong
 * during plugin development is outside that: an `entry` pointing at a file that
 * isn't there, an entry that is TypeScript source instead of JS, a call to an API
 * member that doesn't exist. All three pass `validateManifest` and only surface as a
 * red dashed box after the plugin is installed and the panel is opened — which is
 * several minutes of writing later, and easy to misread as "the whole thing is broken".
 *
 * This is a static check, not a sandbox. It parses the files and looks for the
 * mistakes that are cheap to detect and expensive to discover late. It cannot tell
 * you whether the logic is right.
 *
 *   node scripts/plugin-check.mjs <plugin-dir>
 *
 * Exit code 1 if anything is wrong, so it can gate a build.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = process.argv[2];

if (!target) {
  console.error("usage: node scripts/plugin-check.mjs <plugin-dir>");
  process.exit(2);
}

const dir = resolve(target);
const problems = [];

const fail = (msg) => problems.push(msg);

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
 * The validator is TypeScript, and its imports are extensionless — plain `node`
 * cannot load it, and reimplementing the rules here would drift from the real ones.
 * So this script expects to run under tsx:
 *
 *   npx tsx scripts/plugin-check.mjs <plugin-dir>
 */
let validateManifest;
try {
  ({ validateManifest } = await import(resolve(root, "packages/plugin-api/src/manifest.ts")));
} catch (error) {
  console.error("✗ cannot load the manifest validator — run this under tsx:");
  console.error("    npx tsx scripts/plugin-check.mjs <plugin-dir>");
  console.error(`  (${String(error).split("\n")[0]})`);
  process.exit(2);
}

const result = validateManifest(manifest);
if (!result.ok) {
  for (const e of result.errors) fail(`plugin.json: ${e}`);
}

// ---------------------------------------------------------------- entries

/**
 * One rule, applied everywhere a path to a shipped file appears: it must be a
 * relative path inside the plugin dir, and the file must exist.
 */
function checkPath(label, value, { mustBeJs = false, allowDir = false } = {}) {
  if (typeof value !== "string" || value.length === 0) {
    fail(`${label} is missing`);
    return;
  }
  if (value.startsWith("/") || value.startsWith("\\") || value.includes("..")) {
    fail(`${label} must be a relative path inside the plugin: ${value}`);
    return;
  }
  const full = resolve(dir, value);
  if (!full.startsWith(dir.endsWith("/") ? dir : `${dir}/`)) {
    fail(`${label} escapes the plugin directory: ${value}`);
    return;
  }
  if (!existsSync(full)) {
    fail(`${label} points at a file that does not exist: ${value}`);
    return;
  }
  const stat = statSync(full);
  // `skills` and `themes` accept a directory — every entry inside is loaded.
  if (allowDir && stat.isDirectory()) return;
  if (!stat.isFile()) {
    fail(`${label} is not a file: ${value}`);
    return;
  }
  if (mustBeJs) {
    const ext = extname(value);
    if (ext !== ".js" && ext !== ".mjs" && ext !== ".cjs") {
      // The protocol handler picks content-type from the extension; `.tsx` gets
      // application/octet-stream and the browser refuses to execute it.
      fail(
        `${label} is ${ext}, which the host will not execute — point it at built JS ` +
          `(.mjs / .js), or build the sources first: ${value}`,
      );
    }
  }
}

if (manifest.main) checkPath("main", manifest.main);

const contributions = manifest.contributes ?? {};
for (const key of [
  "ui",
  "chatBlocks",
  "context",
  "fileViewers",
  "artifactRenderers",
]) {
  const list = contributions[key];
  if (!Array.isArray(list)) continue;
  list.forEach((item, i) => checkPath(`contributes.${key}[${i}].entry`, item?.entry, { mustBeJs: true }));
}
if (Array.isArray(contributions.themes)) {
  contributions.themes.forEach((t, i) =>
    checkPath(`contributes.themes[${i}]`, t, { allowDir: true }),
  );
}
if (Array.isArray(contributions.skills)) {
  contributions.skills.forEach((s, i) => {
    const rel = typeof s === "string" ? s : s?.path;
    checkPath(`contributes.skills[${i}]`, rel, { allowDir: true });
  });
}

// ---------------------------------------------------------------- nls

if (existsSync(join(dir, "plugin.nls.json"))) {
  try {
    const nls = JSON.parse(readFileSync(join(dir, "plugin.nls.json"), "utf8"));
    const used = [...JSON.stringify(manifest).matchAll(/%([a-zA-Z0-9_.-]+)%/g)].map((m) => m[1]);
    const langs = Object.keys(nls);
    if (langs.length === 0) fail("plugin.nls.json declares no languages");
    for (const key of new Set(used)) {
      const missing = langs.filter((lang) => !(key in (nls[lang] ?? {})));
      if (missing.length > 0) {
        // Missing keys fall back to the raw key, so the user sees `%command.start%`.
        fail(`plugin.nls.json: "${key}" is missing in ${missing.join(", ")}`);
      }
    }
  } catch (error) {
    fail(`plugin.nls.json is not valid JSON: ${error.message}`);
  }
}

// ---------------------------------------------------------------- API members

/**
 * The api surface, read out of types.ts. A plugin calling `api.ui.clipboard(text)`
 * when clipboard is an object type-checks as nothing and throws at runtime; this
 * catches the same class of mistake without needing the plugin to be TypeScript.
 */
const typesPath = join(root, "packages/plugin-api/src/types.ts");
let apiMembers = null;
if (existsSync(typesPath)) {
  const ts = readFileSync(typesPath, "utf8");
  /**
   * Members of an interface, found by brace matching. A lazy `\\{[\\s\\S]*?\\}` stops at
   * the first nested object — `i18n: { … }` — and the interface looks like it has four
   * members when it has forty.
   */
  const membersOf = (iface) => {
    const start = ts.search(new RegExp(`export interface ${iface}\\s*\\{`, "m"));
    if (start < 0) return null;
    const open = ts.indexOf("{", start);
    let depth = 0;
    let end = -1;
    for (let i = open; i < ts.length; i += 1) {
      if (ts[i] === "{") depth += 1;
      else if (ts[i] === "}") {
        depth -= 1;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end < 0) return null;
    const body = ts.slice(open + 1, end);
    // Only depth-0 members: track nesting so `t: (key) => string` inside `i18n`
    // is not mistaken for a member of the interface itself.
    const out = new Set();
    let level = 0;
    for (const line of body.split("\n")) {
      if (level === 0) {
        const m = line.match(/^\s{2}([a-zA-Z][a-zA-Z0-9]*)\s*[?:(]/);
        if (m) out.add(m[1]);
      }
      for (const ch of line) {
        if (ch === "{" || ch === "(" || ch === "[") level += 1;
        if (ch === "}" || ch === ")" || ch === "]") level -= 1;
      }
      if (level < 0) level = 0;
    }
    return out;
  };
  /** Members of a nested object field — `PluginUiApi["ui"]`. */
  const nestedMembersOf = (iface, field) => {
    const start = ts.search(new RegExp(`export interface ${iface}\\s*\\{`, "m"));
    if (start < 0) return null;
    // indexOf takes a string, not a RegExp — passing one silently searches for
    // the literal text "[object RegExp]" and always returns -1.
    const fieldAt = ts.slice(start).search(new RegExp(`\\n\\s{2}${field}\\s*:\\s*\\{`));
    const fieldAbs = fieldAt < 0 ? -1 : start + fieldAt;
    if (fieldAbs < 0) return null;
    const open = ts.indexOf("{", fieldAbs);
    let depth = 0;
    let end = -1;
    for (let i = open; i < ts.length; i += 1) {
      if (ts[i] === "{") depth += 1;
      else if (ts[i] === "}") {
        depth -= 1;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end < 0) return null;
    const body = ts.slice(open + 1, end);
    const out = new Set();
    let level = 0;
    for (const line of body.split("\n")) {
      if (level === 0) {
        const m = line.match(/^\s{4}([a-zA-Z][a-zA-Z0-9]*)\s*[?:(]/);
        if (m) out.add(m[1]);
      }
      for (const ch of line) {
        if (ch === "{" || ch === "(" || ch === "[") level += 1;
        if (ch === "}" || ch === ")" || ch === "]") level -= 1;
      }
      if (level < 0) level = 0;
    }
    return out;
  };

  apiMembers = {
    // Panel-side: what `mount(root, api)` receives.
    //
    // `api.ui.*` is a *nested* field of PluginUiApi — `ui: { toast, openFile, … }` —
    // not PluginUiApi itself. Checking the outer interface reports every real member
    // as missing: `toast`, `openFile`, `showOverlay` all live one level down. The
    // same mistake check-plugin-docs.mjs made once; it is an easy one to repeat
    // because the names look top-level at the call site.
    ui: nestedMembersOf("PluginUiApi", "ui"),
    format: membersOf("PluginFormatApi"),
    services: membersOf("PluginServicesApi"),
    // Host-side: what `activate(ctx)` receives. A different object with a
    // different surface — `ctx.ui.clipboard` exists, `api.ui.clipboard` does not,
    // and that difference is invisible unless you read both interfaces.
    ctxUi: nestedMembersOf("PluginMainContext", "ui"),
  };
}

function scanApis(file) {
  const text = readFileSync(file, "utf8");

  const report = (m, known, where) => {
    const line = text.slice(0, m.index).split("\n").length;
    fail(
      `${relative(dir, file)}:${line} — ${where} does not exist. ` +
        `Known: ${[...known].slice(0, 10).join(", ")}`,
    );
  };

  for (const m of text.matchAll(/api\.(ui|format|services)\.([a-zA-Z][a-zA-Z0-9]*)/g)) {
    const [, group, member] = m;
    const known = apiMembers?.[group];
    if (known && !known.has(member)) report(m, known, `api.${group}.${member}`);
  }

  // `ctx.ui` is the host-side primitives; `api.ui.clipboard` is the single most
  // common confusion between the two surfaces.
  for (const m of text.matchAll(/ctx\.ui\.([a-zA-Z][a-zA-Z0-9]*)/g)) {
    const known = apiMembers?.ctxUi;
    if (known && !known.has(m[1])) report(m, known, `ctx.ui.${m[1]}`);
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

/**
 * Not a parser — just enough to notice that a UI entry never exports `mount`.
 * A missing export fails at install time with "does not provide an export named",
 * which is a decent message, but it arrives after the whole plugin is written.
 */
if (Array.isArray(contributions.ui)) {
  contributions.ui.forEach((item, i) => {
    const value = item?.entry;
    if (typeof value !== "string") return;
    const full = resolve(dir, value);
    if (!existsSync(full)) return;
    const text = readFileSync(full, "utf8");
    if (!/export\s+(async\s+)?function\s+mount\b|export\s+(const|let|var)\s+mount\b|export\s*\{[^}]*\bmount\b/.test(text)) {
      fail(`contributes.ui[${i}].entry (${value}) does not export \`mount\``);
    }
  });
}

if (manifest.main) {
  const full = resolve(dir, manifest.main);
  if (existsSync(full)) {
    const text = readFileSync(full, "utf8");
    if (!/export\s+(async\s+)?function\s+activate\b|export\s+(const|let|var)\s+activate\b|export\s*\{[^}]*\bactivate\b/.test(text)) {
      fail(`${manifest.main} does not export \`activate\``);
    }
  }
}

// ---------------------------------------------------------------- report

const rel = relative(root, dir) || dir;

if (problems.length === 0) {
  console.log(`✓ ${rel} — no problems`);
  process.exit(0);
}

for (const p of problems) console.error(`  ✗ ${p}`);
console.error(`\n${rel}: ${problems.length} problem(s)`);
console.error("Fix these before installing — each one would otherwise surface only after");
console.error("the plugin is loaded, as a red box in the panel.");
process.exit(1);