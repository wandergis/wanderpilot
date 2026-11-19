import { build } from "esbuild";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/**
 * Builds the distributable copy of the builtin plugins.
 *
 * The app directory ships plugin manifests, data (themes) and minified
 * bundles only: main-process code is re-bundled from main.mjs, every UI entry
 * still pointing at ui/*.mjs is bundled the same way, and the manifests are
 * rewritten to point at the bundles. Source files never leave the repo, which
 * keeps the packaged DMG from exposing the plugin layer as readable text.
 */
const root = resolve(import.meta.dirname, "..");
const source = join(root, "plugins", "builtin");
const out = join(root, ".workbench", "dist", "plugins", "builtin");

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const GROUPS = ["ui", "chatBlocks", "context"];
const entriesOf = (manifest) =>
  GROUPS.flatMap((group) => (manifest.contributes?.[group] ?? []).map((item) => ({ group, item })));

let staged = 0;
for (const dir of await readdir(source, { withFileTypes: true })) {
  if (!dir.isDirectory()) continue;
  const pluginDir = join(source, dir.name);
  const manifestPath = join(pluginDir, "plugin.json");
  if (!existsSync(manifestPath)) continue;
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const target = join(out, dir.name);
  await mkdir(target, { recursive: true });

  // Themes, skills and other data directories ship verbatim.
  for (const child of await readdir(pluginDir, { withFileTypes: true })) {
    if (!child.isDirectory()) continue;
    if (child.name === "ui" || child.name === "build") continue;
    await cp(join(pluginDir, child.name), join(target, child.name), { recursive: true });
  }

  // Manifest localization is a sibling file, not a directory; without it
  // `%name%` placeholders reach the plugin list unresolved.
  const nlsPath = join(pluginDir, "plugin.nls.json");
  if (existsSync(nlsPath)) await cp(nlsPath, join(target, "plugin.nls.json"));

  if (existsSync(join(pluginDir, "main.mjs"))) {
    await build({
      entryPoints: [join(pluginDir, "main.mjs")],
      outfile: join(target, "main.mjs"),
      bundle: true,
      alias: {
        "@pi-workbench/plugin-api/provider-brands": join(
          root,
          "packages",
          "plugin-api",
          "src",
          "provider-brands.mjs",
        ),
      },
      minify: true,
      platform: "node",
      format: "esm",
      target: "node22",
      logLevel: "warning",
    });
  }

  const rawEntries = {};
  const rewrites = new Map();
  for (const { group, item } of entriesOf(manifest)) {
    if (typeof item.entry !== "string" || !item.entry.startsWith("ui/")) continue;
    const name = item.entry.slice("ui/".length).replace(/\.mjs$/, "");
    rawEntries[`${group}-${name}`] = join(pluginDir, item.entry);
    rewrites.set(item.entry, `build/${group}-${name}.mjs`);
  }
  if (Object.keys(rawEntries).length > 0) {
    await build({
      entryPoints: rawEntries,
      outdir: join(target, "build"),
      bundle: true,
      alias: {
        "@pi-workbench/plugin-api/provider-brands": join(
          root,
          "packages",
          "plugin-api",
          "src",
          "provider-brands.mjs",
        ),
      },
      format: "esm",
      platform: "browser",
      target: "chrome126",
      minify: true,
      outExtension: { ".js": ".mjs" },
      loader: { ".css": "text" },
      logLevel: "warning",
    });
  }

  // Entries already built by scripts/build-plugins.mjs keep their chunks.
  if (existsSync(join(pluginDir, "build"))) {
    await cp(join(pluginDir, "build"), join(target, "build"), { recursive: true });
  }

  for (const { item } of entriesOf(manifest)) {
    if (rewrites.has(item.entry)) item.entry = rewrites.get(item.entry);
  }
  await writeFile(join(target, "plugin.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  staged += 1;
}

console.log(`staged ${staged} builtin plugins · ${out}`);
