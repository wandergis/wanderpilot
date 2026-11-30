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

  // The archive name carries the version, so a cached download can never be
  // mistaken for a newer one and two versions can coexist during a rollout.
  const zipName = `${manifest.id}-${manifest.version}.zip`;
  const zipPath = join(packagesDir, zipName);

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
  for (const stale of readdirSync(packagesDir)) {
    if (stale === zipName) continue;
    if (!stale.startsWith(`${manifest.id}-`)) continue;
    rmSync(join(packagesDir, stale), { force: true });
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
  entry.download = `packages/${zipName}`;
  entry.sha256 = sha256(zipPath);
  entry.size = size;
}

registry.plugins = [...byId.values()];
writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`, "utf8");

const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;
console.log(`build-market: ${packages.length} package(s), ${kb(total)} → ${registryPath}`);