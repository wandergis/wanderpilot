#!/usr/bin/env node
/**
 * Builds the bundled plugin market: one zip per package plus an index the app
 * reads at runtime.
 *
 *   plugins/market/<name>/      source, in the repository
 *   resources/market/           built output, gitignored
 *     index.json
 *     packages/<id>-<version>.zip
 *
 * Why the split: a zip is a delivery artifact, not a source file. Committing it
 * would put an unreviewable binary next to the code it was built from, so a diff
 * could not show what changed, and the two copies would drift the moment someone
 * edited `src/` without repacking. The repository keeps the source; this script
 * produces the artifact. Same rule the app already follows for `plugins/builtin`
 * (source here, `build/` generated) and `resources/runtime/bin` (fetched).
 *
 * The index is generated from each plugin's own `plugin.json`, so a version bump
 * in the manifest is the only place to edit — there is no second list to update.
 *
 *   node scripts/build-market.mjs            # build everything
 *   node scripts/build-market.mjs ssh-deck   # one package
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const sourceDir = join(root, "plugins", "market");
const outDir = join(root, "resources", "market");
const packagesDir = join(outDir, "packages");
const packScript = join(
  root,
  "plugins/builtin/plugin-dev/skills/plugin-development/scripts/plugin-pack.mjs",
);

/** The market format, bumped when the shape changes in a way readers must notice. */
const FORMAT = 2;

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/**
 * A package is a directory under `plugins/market` with a `plugin.json`.
 *
 * Anything else there is ignored rather than treated as an error — a stray
 * `.gitkeep` or an editor's backup file should not fail the build.
 */
function discover(only) {
  if (!existsSync(sourceDir)) return [];
  return readdirSync(sourceDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => !only || entry.name === only)
    .filter((entry) => existsSync(join(sourceDir, entry.name, "plugin.json")))
    .map((entry) => entry.name)
    .sort();
}

/**
 * Runs the package's own build, when it has one.
 *
 * A ui entry that points into `dist/` is a build output; shipping it without
 * running the build would ship whatever was there last, or nothing. A package
 * whose `main` is hand-written and whose ui entries sit outside `dist/` needs no
 * step, and `npm run build` would fail on a missing script.
 */
function needsBuild(dir, manifest) {
  const entries = (manifest.contributes?.ui ?? [])
    .map((item) => item.entry)
    .filter((entry) => typeof entry === "string");
  if (!entries.some((entry) => entry.startsWith("dist/"))) return false;
  const pkg = existsSync(join(dir, "package.json")) ? readJson(join(dir, "package.json")) : null;
  return typeof pkg?.scripts?.build === "string";
}

function build(dir, name) {
  const manifest = readJson(join(dir, "plugin.json"));
  if (needsBuild(dir, manifest)) {
    if (!existsSync(join(dir, "node_modules"))) {
      throw new Error(
        `${name}: needs a build but has no node_modules — run \`npm install\` in ${dir}`,
      );
    }
    process.stdout.write(`  ${name}: vite build\n`);
    execFileSync("npm", ["run", "build"], { cwd: dir, stdio: "inherit" });
  }
  return manifest;
}

/**
 * Groups the manifest's own fields into the shape the market UI reads.
 *
 * Localized names live in `plugin.nls.json` beside the manifest, keyed by locale.
 * The card shows the localized pair when it has one and the manifest's own strings
 * otherwise, so a package with no translations still reads correctly.
 */
function entryFor(manifest, dir, zipPath, zipName) {
  // Market-only metadata lives beside the plugin source in `market.json`: the
  // category, keywords and screenshots describe how the package appears in a
  // store, which is not a property of the plugin itself — the same code can be
  // listed under different categories by different markets.
  //
  // It is a separate file for the same reason: `plugin.json` is the runtime
  // contract and is validated by the host, so store fields do not belong in it.
  const marketPath = join(dir, "market.json");
  const marketMeta = existsSync(marketPath) ? readJson(marketPath) : {};
  const nlsPath = join(dir, "plugin.nls.json");
  const nls = existsSync(nlsPath) ? readJson(nlsPath) : {};
  // A localized manifest puts `%name%` in `plugin.json` and the real strings in
  // `plugin.nls.json`. Indexing the placeholder would show `%name%` on every card
  // in the market — and the manifest alone cannot tell you what it means.
  const hasNls = Object.keys(nls).length > 0;
  const fallback = hasNls ? Object.values(nls)[0] ?? {} : {};
  return {
    id: manifest.id,
    version: manifest.version,
    name: hasNls ? (fallback.name ?? manifest.name) : manifest.name,
    description: hasNls
      ? (fallback.description ?? manifest.description ?? "")
      : (manifest.description ?? ""),
    category: marketMeta.category ?? manifest.category ?? "",
    ...(Array.isArray(marketMeta.keywords) ? { keywords: marketMeta.keywords } : {}),
    ...(Array.isArray(marketMeta.screenshots) && marketMeta.screenshots.length > 0
      ? { screenshots: marketMeta.screenshots }
      : {}),
    apiVersion: manifest.apiVersion,
    ...(manifest.minAppVersion ? { minAppVersion: manifest.minAppVersion } : {}),
    ...(Array.isArray(manifest.capabilities) ? { capabilities: manifest.capabilities } : {}),
    download: `packages/${zipName}`,
    sha256: sha256(zipPath),
    size: statSync(zipPath).size,
    ...(Object.keys(nls).length > 0 ? { nls } : {}),
  };
}

const only = process.argv[2];
const names = discover(only);
if (names.length === 0) {
  console.log(`build-market: no packages found${only ? ` matching ${only}` : ""}`);
  process.exit(only ? 1 : 0);
}

rmSync(packagesDir, { recursive: true, force: true });
mkdirSync(packagesDir, { recursive: true });

const plugins = [];
for (const name of names) {
  const dir = join(sourceDir, name);
  const manifest = build(dir, name);

  // The archive name carries the version so two versions can sit side by side
  // during a rollout, and a cached download can never be mistaken for the new one.
  const zipName = `${manifest.id}-${manifest.version}.zip`;
  const zipPath = join(packagesDir, zipName);

  process.stdout.write(`  ${name}: pack\n`);
  execFileSync(process.execPath, [packScript, dir, "--out", zipPath], { stdio: "inherit" });

  plugins.push(entryFor(manifest, dir, zipPath, zipName));
}

const index = {
  format: FORMAT,
  generatedAt: new Date().toISOString(),
  plugins,
};
const indexPath = join(outDir, "index.json");
execFileSync(process.execPath, [
  "-e",
  `require("node:fs").writeFileSync(${JSON.stringify(indexPath)}, JSON.stringify(${JSON.stringify(
    index,
  )}, null, 2) + "\\n")`,
]);

const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;
console.log(
  `build-market: ${plugins.length} package(s), ${kb(
    plugins.reduce((sum, plugin) => sum + plugin.size, 0),
  )} total → ${indexPath}`,
);