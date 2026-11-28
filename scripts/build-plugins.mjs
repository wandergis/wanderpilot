import { build, context as esbuildContext } from "esbuild";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

/**
 * Bundles plugin UI entries that declare a `build/` entry in plugin.json.
 *
 * Plugin UI is served as plain ES modules over `wander-plugin://`, so an entry
 * that imports npm packages needs a self-contained bundle. The convention is
 * simple: a manifest entry of `build/foo.mjs` is bundled from `ui/foo.mjs`.
 * Splitting stays on so language/theme chunks load on demand.
 */
const root = resolve(import.meta.dirname, "..");
const pluginsDir = join(root, "plugins", "builtin");

/**
 * The workbench only renders through the Highlights backend, but
 * `@pierre/diffs` imports Shiki's full language/theme catalog statically as a
 * lazy map. esbuild would still emit every grammar chunk, so resolve those
 * dynamic imports to empty modules. A caller that explicitly asks for Shiki
 * would get no grammars; every workbench surface pins the Highlights backend.
 */
const trimShikiCatalog = {
  name: "trim-shiki-catalog",
  setup(build) {
    const resolveStub = () => ({ path: "empty-catalog", namespace: "shiki-stub" });
    build.onResolve({ filter: /^@shikijs\/(langs|themes)\// }, resolveStub);
    build.onResolve({ filter: /^shiki\/(langs|themes)\// }, resolveStub);
    build.onLoad({ filter: /.*/, namespace: "shiki-stub" }, () => ({
      contents: "export default {};",
      loader: "js",
    }));
  },
};

const dirs = await readdir(pluginsDir, { withFileTypes: true });
const require = createRequire(join(root, "package.json"));

/**
 * Lets a plugin inline a dependency as a source string. The widget renderer
 * ships morphdom inside its sandboxed iframe, which cannot import npm modules.
 */
const inlineText = {
  name: "inline-text",
  setup(api) {
    api.onResolve({ filter: /^inline-text:/ }, (args) => ({
      path: require.resolve(args.path.slice("inline-text:".length)),
      namespace: "inline-text",
    }));
    api.onLoad({ filter: /.*/, namespace: "inline-text" }, async (args) => ({
      contents: `export default ${JSON.stringify(await readFile(args.path, "utf8"))};`,
      loader: "js",
    }));
  },
};

/**
 * Every plugin with a buildable entry, as an esbuild config.
 *
 * Collected up front so `--watch` can hand each one to esbuild's own watcher
 * instead of re-running this script on a timer.
 */
const configs = [];
for (const dir of dirs) {
  if (!dir.isDirectory()) continue;
  const pluginDir = join(pluginsDir, dir.name);
  const manifestPath = join(pluginDir, "plugin.json");
  if (!existsSync(manifestPath)) continue;

  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const entries = [
    ...(manifest.contributes?.ui ?? []).map((item) => item.entry),
    ...(manifest.contributes?.chatBlocks ?? []).map((item) => item.entry),
    ...(manifest.contributes?.context ?? []).map((item) => item.entry),
  ].filter((entry) => typeof entry === "string" && entry.startsWith("build/"));
  if (entries.length === 0) continue;

  const entryPoints = {};
  for (const entry of new Set(entries)) {
    const name = entry.slice("build/".length).replace(/\.mjs$/, "");
    const source = join(pluginDir, "ui", `${name}.mjs`);
    if (!existsSync(source)) {
      throw new Error(`[build-plugins] ${dir.name}: missing source for ${entry} (${source})`);
    }
    entryPoints[name] = source;
  }

  configs.push({
    label: `${dir.name}: ${Object.keys(entryPoints).join(", ")}`,
    options: {
    entryPoints,
    outdir: join(pluginDir, "build"),
    bundle: true,
    alias: {
      "@wanderpilot/plugin-api/provider-brands": join(
        root,
        "packages",
        "plugin-api",
        "src",
        "provider-brands.mjs",
      ),
      "@wanderpilot/plugin-api/capability-icons": join(
        root,
        "packages",
        "plugin-api",
        "src",
        "capability-icons.mjs",
      ),
      "@wanderpilot/plugin-api/icons": join(root, "packages", "plugin-api", "src", "icons.mjs"),
      "@wanderpilot/plugin-api/selection": join(root, "packages", "plugin-api", "src", "selection.mjs"),
      "@wanderpilot/plugin-api/format": join(root, "packages", "plugin-api", "src", "format.mjs"),
    },
    splitting: true,
    format: "esm",
    platform: "browser",
    target: "chrome126",
    minify: true,
      chunkNames: "chunks/[name]-[hash]",
      outExtension: { ".js": ".mjs" },
      loader: { ".css": "text" },
      logLevel: "warning",
      plugins: [inlineText, trimShikiCatalog],
    },
  });
}

/**
 * `--watch` keeps esbuild's own watcher alive instead of rebuilding on a timer.
 *
 * Editing a plugin's `ui/*.mjs` meant running `pnpm build:plugins` and waiting for
 * the whole set to rebuild before the panel could show anything — every single
 * iteration. With this, the bundle is rebuilt the moment a file is saved, and
 * `plugin_reload` picks it up.
 *
 * It watches source, not the output, so it does not loop on its own writes.
 */
if (process.argv.includes("--watch")) {
  const contexts = await Promise.all(
    configs.map(async (config) => {
      const ctx = await esbuildContext({
        ...config.options,
        plugins: [
          ...(config.options.plugins ?? []),
          {
            name: "report-rebuild",
            setup(build) {
              build.onEnd((result) => {
                const at = new Date().toLocaleTimeString();
                if (result.errors.length > 0) {
                  console.error(`[${at}] ${config.label} — ${result.errors.length} error(s)`);
                } else {
                  console.log(`[${at}] rebuilt ${config.label}`);
                }
              });
            },
          },
        ],
      });
      await ctx.watch();
      return ctx;
    }),
  );
  console.log(
    `watching ${contexts.length} plugin bundle${contexts.length === 1 ? "" : "s"} — ` +
      "save a ui/*.mjs file, then plugin_reload the plugin",
  );
  // Stay alive until interrupted; esbuild's watcher does the rest.
  await new Promise((resolve) => {
    process.on("SIGINT", resolve);
    process.on("SIGTERM", resolve);
  });
  await Promise.all(contexts.map((ctx) => ctx.dispose()));
  process.exit(0);
}

let built = 0;
for (const config of configs) {
  await build(config.options);
  built += 1;
  console.log(`built ${config.label}`);
}

console.log(`built ${built} plugin bundle${built === 1 ? "" : "s"}`);
