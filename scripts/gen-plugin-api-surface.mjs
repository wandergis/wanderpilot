#!/usr/bin/env node
/**
 * Regenerates the API surface snapshot that `plugin-check.mjs` reads.
 *
 * Why a snapshot instead of reading `types.ts` directly: the checker ships inside
 * the plugin-development skill, which people use from their own working directory —
 * the repo is not there. Reading `types.ts` at check time made the checker unusable
 * outside this checkout, and made it need `tsx` just to parse TypeScript.
 *
 * So the surface is extracted once here, written to `api-surface.json`, and the
 * checker reads that. The snapshot can go stale, which is the acceptable trade —
 * `pnpm lint` runs this script and fails if the committed snapshot no longer matches
 * the source.
 *
 *   node scripts/gen-plugin-api-surface.mjs          # write
 *   node scripts/gen-plugin-api-surface.mjs --check  # fail if stale
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = join(root, "packages/plugin-api/src/types.ts");
const OUT = join(root, "plugins/builtin/plugin-dev/skills/plugin-development/scripts/api-surface.json");

const ts = readFileSync(TYPES, "utf8");

/** The brace-matched body of `export interface <name>`, or of a nested field in it. */
function body(iface, field) {
  const start = ts.search(new RegExp(`export interface ${iface}\\s*\\{`, "m"));
  if (start < 0) return null;
  let open;
  if (field) {
    const at = ts.slice(start).search(new RegExp(`\\n\\s{2}${field}\\s*:\\s*\\{`));
    if (at < 0) return null;
    open = ts.indexOf("{", start + at);
  } else {
    open = ts.indexOf("{", start);
  }
  let depth = 0;
  for (let i = open; i < ts.length; i += 1) {
    if (ts[i] === "{") depth += 1;
    else if (ts[i] === "}") {
      depth -= 1;
      if (depth === 0) return ts.slice(open + 1, i);
    }
  }
  return null;
}

/**
 * Top-level member names of a body at the given indent. Nested objects are skipped
 * by tracking bracket depth — `t: (key) => string` inside `i18n` belongs to i18n,
 * not to the interface around it.
 */
function members(source, indent) {
  if (!source) return [];
  const out = [];
  let level = 0;
  for (const line of source.split("\n")) {
    if (level === 0) {
      const m = line.match(new RegExp(`^\\s{${indent}}([a-zA-Z][a-zA-Z0-9]*)\\s*[?:(]`));
      if (m) out.push(m[1]);
    }
    for (const ch of line) {
      if (ch === "{" || ch === "(" || ch === "[") level += 1;
      else if (ch === "}" || ch === ")" || ch === "]") level -= 1;
    }
    if (level < 0) level = 0;
  }
  return out;
}

const surface = {
  // Bumped by hand when the shape of this file changes, so an old checker reading a
  // new snapshot can say so instead of silently checking nothing.
  version: 1,
  generatedFrom: "packages/plugin-api/src/types.ts",
  api: {
    // `mount(root, api)` — the panel side.
    plugin: [...members(body("PluginUiApi"), 2)],
    // `api.ui.*` is a nested field of PluginUiApi, not PluginUiApi itself.
    ui: [...members(body("PluginUiApi", "ui"), 4)],
    format: [...members(body("PluginUiApi", "format"), 4)],
    services: [...members(body("PluginUiApi", "services"), 4)],
  },
  ctx: {
    // `activate(ctx)` — the host side. A different object: `ctx.ui.clipboard`
    // exists, `api.ui.clipboard` does too but is a different value, and
    // `ctx.ui.toast` does not exist at all.
    ui: [...members(body("PluginMainContext", "ui"), 4)],
    commands: [...members(body("PluginMainContext", "commands"), 4)],
  },
};

// Aliases the docs and examples use interchangeably.
surface.api.panel = surface.api.plugin;

for (const [group, list] of Object.entries(surface.api)) {
  if (list.length === 0) {
    console.error(`✗ could not read api.${group} — the interface shape changed.`);
    console.error("  Check the names in this script against packages/plugin-api/src/types.ts.");
    process.exit(1);
  }
}
for (const [group, list] of Object.entries(surface.ctx)) {
  if (list.length === 0) {
    console.error(`✗ could not read ctx.${group} — the interface shape changed.`);
    process.exit(1);
  }
}

const text = `${JSON.stringify(surface, null, 2)}\n`;
const check = process.argv.includes("--check");

if (check) {
  let current = "";
  try {
    current = readFileSync(OUT, "utf8");
  } catch {
    // Missing entirely counts as stale.
  }
  if (current !== text) {
    console.error("✗ api-surface.json is stale — run: node scripts/gen-plugin-api-surface.mjs");
    process.exit(1);
  }
  console.log("api surface ok: snapshot matches types.ts");
  process.exit(0);
}

writeFileSync(OUT, text);
console.log(`wrote ${OUT.replace(`${root}/`, "")}`);
for (const [group, list] of Object.entries(surface.api)) {
  console.log(`  api.${group}: ${list.length}`);
}
for (const [group, list] of Object.entries(surface.ctx)) {
  console.log(`  ctx.${group}: ${list.length}`);
}