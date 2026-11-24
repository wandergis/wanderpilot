/**
 * Writing a dsh package out as a workbench plugin.
 *
 * The other half of import: dsh-import.ts reads a package and decides what it
 * is; this file lays it down on disk — copies skills, writes theme JSON, stages
 * the client bundle, generates and bundles the shell, and reports the theme ids
 * it produced so the caller can put one in effect.
 *
 * Separated because the two halves have nothing in common but the package. The
 * read half answers "what will happen if I install this"; the write half builds
 * the thing that happens. Reading this file no longer means scrolling past 400
 * lines of scanner.
 */

import { existsSync } from "node:fs";
import { copyFile, cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { clientShellModule } from "./dsh-shell";
import { dshPluginId } from "./dsh-shared";
import { installHostDependencies, writeDependencyRecord } from "./dsh-host-deps";

/** Directories never worth copying out of a package. */
const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", ".cache"]);
import type { DshImportItem } from "./dsh-import-types";

export interface StagedDshPlugin {
  dir: string;
  pluginId: string;
  kind: "skill" | "theme" | "plugin";
  /**
   * Themes this package contributed, by id.
   *
   * A theme lands on disk as a JSON file, which is not the same as being in
   * effect — the user still has to find it in the theme picker. Reporting the
   * ids back is what lets the import switch to one and say so.
   */
  themeIds?: string[];
  /**
   * Why a host half's dependencies did not install, when that happened.
   *
   * Empty when there was nothing to install or the install succeeded. Reported
   * rather than thrown: the plugin still installs, its UI still renders, and
   * only the host half is inert.
   */
  hostDeps?: string;
}

/**
 * Writes the host shell that runs a dsh client bundle inside a workbench slot.
 *
 * The shell is deliberately thin. All the compatibility logic — module loader,
 * `ctx`, slots, services — lives in `@wanderpilot/plugin-api`, because that is a
 * tested module and this is a string emitted at import time. Anything the shell
 * did itself would be untested code running third-party bundles.
 *
 * `mount(root, api)` is the workbench's own contract; the shell bridges it to
 * dsh's `apply(ctx)` and keeps the returned disposer.
 */
export async function stageDshPlugin(
  item: DshImportItem,
  stagingRoot: string,
  /** Repository root, used to resolve the plugin-api sources when bundling. */
  options: { root?: string } = {},
): Promise<StagedDshPlugin> {
  if (item.kind === "mcp") throw new Error("MCP entries are merged into mcp.json, not staged as plugins.");
  if (item.kind !== "skill" && item.kind !== "theme" && item.kind !== "plugin") {
    throw new Error("Only skill, theme and client plugin items can be staged.");
  }
  const pluginId = item.pluginId ?? dshPluginId(item.packageName ?? item.name);
  const dir = join(stagingRoot, pluginId);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  // Filled in below by whichever branch writes theme files; returned so the
  // caller can put one into effect instead of leaving it on disk unapplied.
  const stage: { themeIds?: string[]; hostDeps?: string } = {};
  const manifest: Record<string, unknown> = {
    id: pluginId,
    name: item.packageName ?? item.name,
    version: "0.1.0",
    apiVersion: "1.0",
    description: item.description || `Imported from dsh: ${item.packageName ?? item.name}`,
    author: "dsh import",
    main: "main.mjs",
  };
  if (item.kind === "skill") {
    const skills = item.skills ?? [];
    if (skills.length === 0) throw new Error("No skills to import.");
    await mkdir(join(dir, "skills"), { recursive: true });
    for (const skill of skills) {
      const target = join(dir, "skills", skill.name);
      await copyFiltered(dirname(skill.path), target);
      for (const asset of skill.assets) {
        const source = join(item.path, asset);
        if (!existsSync(source)) continue;
        const destination = join(target, asset);
        await mkdir(dirname(destination), { recursive: true });
        await copyFiltered(source, destination);
      }
    }
    // A package can ship skills *and* a browser bundle. Treating those as
    // exclusive dropped tiny-aquarium's entire UI and installed only its six
    // skills — the plugin looked imported and did nothing visible.
    manifest.contributes = { skills: ["skills"] };
    const ui = await writeClientShell(item, dir, pluginId);
    if (ui) {
      manifest.contributes = { skills: ["skills"], ui: [ui] };
    }
  } else if (item.kind === "plugin" && item.clientBundle) {
    const bundlePath = item.clientBundle;
    if (!bundlePath || !existsSync(bundlePath)) {
      throw new Error("No client bundle to import.");
    }
    // The bundle is evaluated, not rewritten, so it is copied verbatim into a
    // subdirectory and the shell references it by relative path.
    await mkdir(join(dir, "client"), { recursive: true });
    await mkdir(join(dir, "ui"), { recursive: true });
    // The entry file is not the whole plugin: dsh bundles split into sibling
    // chunks (dsh-tiny-aquarium carries a 2.4 MB client.scene.js) that are
    // pulled in later with require.async("./client.scene.js"). Copying only the
    // entry left those unresolvable, and the plugin died the first time the user
    // clicked it.
    await copyBundleDirectory(bundlePath, join(dir, "client"));
    const slot = item.clientSlot ?? "overlay.persistent";
    await writeFile(
      join(dir, "ui", "mount.mjs"),
      clientShellModule({
        slot,
        label: item.packageName ?? item.name,
        pluginId,
        bundleSource: await readFile(join(dir, "client", basename(item.clientBundle)), "utf8"),
      }),
      "utf8",
    );
    manifest.contributes = {
      ui: [
        {
          id: "dsh-ui",
          slot,
          title: item.packageName ?? item.name,
          entry: "ui/mount.mjs",
          order: 50,
        },
      ],
    };
  } else {
    const themes = item.themes ?? [];
    if (themes.length === 0) throw new Error("No themes to import.");
    await mkdir(join(dir, "themes"), { recursive: true });
    stage.themeIds = themes.map((theme) => theme.theme.id);
    for (const theme of themes) {
      await writeFile(
        join(dir, "themes", `${theme.theme.id}.json`),
        `${JSON.stringify(theme.theme, null, 2)}\n`,
        "utf8",
      );
    }
    manifest.contributes = { themes: ["themes"] };
    // A theme package can also ship a browser half — dsh-theme-holo's entire
    // visual layer lives there, injected as a stylesheet and a set of DOM
    // decorations. Classifying it as a theme and keeping only the palette threw
    // that half away, which is why it installed, reported active, and changed
    // nothing.
    const ui = await writeClientShell(item, dir, pluginId);
    if (ui) {
      manifest.contributes = { themes: ["themes"], ui: [ui] };
    }
  }
  // Host half: the Node-side `apply(ctx)` that answers HTTP for the client half.
  // Copied whole (its own files, not just the entry) because a host bundle can
  // import siblings, and activated through a wrapper that hands it our services
  // rather than dsh's.
  let hostMain = "export function activate() {}\n";
  if (item.hostBundle && existsSync(item.hostBundle)) {
    const hostDir = join(dir, "host");
    await mkdir(hostDir, { recursive: true });
    await copyBundleDirectory(item.hostBundle, hostDir);
    const entryName = basename(item.hostBundle);
    hostMain = hostWrapperModule({ entry: `./host/${entryName}` });
    // A host half imports ordinary npm packages (yaml, schemastery, dsh's own
    // modules) and the staged directory has no node_modules, so every such
    // import fails and the plugin deactivates before apply() runs. Installed
    // here, best-effort: a failure leaves the host half inert, which is where it
    // already was, rather than failing the import.
    const deps = await installHostDependencies({
      target: dir,
      source: item.path,
      registry: process.env.npm_config_registry,
      // Runs in the plugin directory, not the workspace root: that root carries
      // a .npmrc written for pnpm (node-linker, shamefully-hoist), and npm
      // reading it is what produced a protocol error on a dependency set that
      // installs cleanly on its own.
      cwd: dir,
      // process.env already carries the user's registry and proxy choices; the
      // install inherits them so a proxied network does not look like a broken
      // plugin.
      env: process.env,
    });
    await writeDependencyRecord(dir, deps);
    if (!deps.installed && deps.declared > 0) {
      stage.hostDeps = deps.reason;
    }
  }
  await writeFile(join(dir, "main.mjs"), hostMain, "utf8");
  // Bundle the shell so it resolves its imports at build time; the runtime has
  // no import map for `@wanderpilot/plugin-api`.
  const uiEntry = (manifest.contributes as { ui?: Array<{ entry: string }> } | undefined)?.ui?.[0]?.entry;
  if (uiEntry === "ui/mount.mjs") {
    try {
      await bundleShell({ dir, root: options.root ?? process.cwd() });
      (manifest.contributes as { ui: Array<{ entry: string }> }).ui[0]!.entry = "build/mount.mjs";
    } catch (error) {
      // Fail the import rather than ship a shell that cannot load: a plugin that
      // installs and then does nothing is worse than one that refuses.
      // esbuild's message alone is "Build failed with 1 error"; the location
      // lives in `errors[]`. Without it a generated-file syntax error is
      // untraceable, which cost a full round trip the first time.
      const detail =
        (error as { errors?: Array<{ text?: string; location?: { line?: number; lineText?: string } }> })
          .errors?.slice(0, 2)
          .map((e) => `${e.location?.line ?? "?"}: ${e.text ?? ""} ${e.location?.lineText ?? ""}`.trim())
          .join("; ") ?? "";
      throw new Error(
        `dsh 插件外壳打包失败：${error instanceof Error ? error.message : String(error)}${detail ? ` (${detail})` : ""}`,
      );
    }
  }
  await writeFile(join(dir, "plugin.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { dir, pluginId, kind: item.kind, themeIds: stage.themeIds, hostDeps: stage.hostDeps };
}

/**
 * The `main.mjs` that activates a dsh host half on our services.
 *
 * A dsh host half exports `{ name, inject, apply }` and expects a cordis context
 * carrying `webServer`, `settings`, `credentials` and friends. We provide the
 * services we can answer honestly (see dsh-host-context) and this wrapper is
 * where the plugin's apply meets them.
 *
 * It is generated rather than hand-written per plugin because the entry path is
 * the only thing that varies.
 */
function hostWrapperModule(input: { entry: string }): string {
  return `/**
 * Generated wrapper for a dsh host half.
 *
 * Imports nothing but the plugin itself: the plugin directory lives outside the
 * workspace, so it cannot resolve @wanderpilot packages. The workbench builds
 * the context and hands it in as api.dshHostContext.
 */
let teardown = async () => {};

export async function activate(api) {
  const context = api.dshHostContext;
  if (!context) return;
  const module = await import(${JSON.stringify(input.entry)});
  const apply = module.apply ?? module.default?.apply;
  if (typeof apply !== "function") return;
  // dsh runs apply inside a guard: a host half that throws must not take the
  // workbench down, and many of them throw when a service they want is absent.
  try {
    await apply(context.ctx);
  } catch (error) {
    console.error("[dsh-host] " + (module.name ?? "plugin") + " failed to apply:", error);
  }
  teardown = async () => context.dispose();
}

export async function deactivate() {
  await teardown();
}
`;
}

/**
 * Writes the host shell for a package's client bundle, if it has one.
 *
 * Shared by the skill branch and the theme branch. Both used to be exclusive —
 * a package was skills *or* themes *or* a client plugin — and both times that
 * assumption cost a working plugin: tiny-aquarium lost its UI to its six skills,
 * and dsh-theme-holo lost its entire visual layer to its palette.
 *
 * Returns the `contributes.ui[0]` entry to publish, or undefined when there is
 * no bundle to host.
 */
async function writeClientShell(
  item: DshImportItem,
  dir: string,
  pluginId: string,
): Promise<Record<string, unknown> | undefined> {
  if (!item.clientBundle || !existsSync(item.clientBundle)) return undefined;
  await mkdir(join(dir, "client"), { recursive: true });
  await mkdir(join(dir, "ui"), { recursive: true });
  await copyBundleDirectory(item.clientBundle, join(dir, "client"));
  const slot = item.clientSlot ?? "overlay.persistent";
  await writeFile(
    join(dir, "ui", "mount.mjs"),
    clientShellModule({
      slot,
      label: item.packageName ?? item.name,
      pluginId,
      bundleSource: await readFile(join(dir, "client", basename(item.clientBundle)), "utf8"),
    }),
    "utf8",
  );
  return {
    id: "dsh-ui",
    slot,
    title: item.packageName ?? item.name,
    entry: "ui/mount.mjs",
    order: 50,
  };
}

/**
 * Re-points plugin artwork that asked for a host route.
 *
 * A dsh theme often ships its images and expects its own host half to serve
 * them: dsh-theme-holo has `const ASSET_BASE = "/holo-theme/assets/"` with a
 * comment saying so. Nothing serves that route here, so every image in an
 * otherwise perfect theme is a broken icon.
 *
 * The files are already in the package and wander-plugin:// can read them — only
 * the URL is wrong. So a failed image whose path contains /assets/ is retried
 * against the plugin's own directory.
 *
 * Written here rather than inside the shell template on purpose: a regex in
 * there crosses two escaping layers and the backslashes never survive both.
 */

/**
 * Bundles the generated shell into one self-contained file.
 *
 * Plugin UI modules are served over `wander-plugin://` with no import map, so a
 * bare `import "@wanderpilot/plugin-api"` cannot resolve at runtime — built-in
 * plugins work because the build step bundles them, and this does the same for
 * an imported one. esbuild is loaded lazily: it is only needed when someone
 * actually imports a dsh plugin, and it is a large module to pull into startup.
 */
async function bundleShell(input: { dir: string; root: string }): Promise<void> {
  const entry = join(input.dir, "ui", "mount.mjs");
  const out = join(input.dir, "build", "mount.mjs");
  const apiSrc = join(input.root, "packages", "plugin-api", "src");
  const esbuild = await import("esbuild");
  await esbuild.build({
    entryPoints: [entry],
    outfile: out,
    bundle: true,
    format: "esm",
    platform: "browser",
    // "error" prints a code frame with the offending line. "silent" only gives
    // "Build failed with 1 error", which is useless for a generated file.
    logLevel: "error",
    // The generated shell may import the runtime and the primitives shim; both
    // are workbench-owned source, so they go into the bundle. React is not
    // bundled: the renderer hands its own copy over through globalThis.
    alias: {
      "@wanderpilot/plugin-api": join(apiSrc, "index.ts"),
      "@wanderpilot/plugin-api/dsh-client-runtime": join(apiSrc, "dsh-client-runtime.ts"),
      "@wanderpilot/plugin-api/dsh-slots": join(apiSrc, "dsh-slots.ts"),
      "@wanderpilot/plugin-api/dsh-primitives": join(apiSrc, "dsh-primitives.ts"),
    },
    external: ["react", "react-dom", "react-dom/client"],
  });
}

/**
 * Copies a dsh client entry and every sibling chunk into `target`.
 *
 * The entry keeps its original basename so that relative `require.async("./x.js")`
 * calls inside the bundle resolve against the same layout they were built with.
 * Only `.js`/`.mjs` files are taken — the rest of a package directory is docs and
 * assets the runtime never asks for.
 */
/**
 * Copies everything beside the entry that a bundle might reach for.
 *
 * This used to take only `.js`/`.mjs`, so every image, font, stylesheet and
 * JSON fixture a package shipped was left behind — the plugin loaded, called
 * URL(...) on a file that was not there, and the window showed a broken image
 * (`net::ERR_FILE_NOT_FOUND`) with no other symptom.
 *
 * Source maps and TypeScript sources are excluded: they are large, useless at
 * runtime, and one package ships its whole `src/` next to `lib/`.
 */
const BUNDLE_SKIP_EXTENSIONS = /\.(map|ts|tsx|md|yml|yaml)$/i;

async function copyBundleDirectory(entry: string, target: string): Promise<void> {
  const sourceDir = dirname(entry);
  await mkdir(target, { recursive: true });
  const entries = await readdir(sourceDir, { withFileTypes: true });
  for (const entryFile of entries) {
    const from = join(sourceDir, entryFile.name);
    const to = join(target, entryFile.name);
    if (entryFile.isDirectory()) {
      await cp(from, to, {
        recursive: true,
        filter: (path) => !SKIP_DIRS.has(basename(path)) && !BUNDLE_SKIP_EXTENSIONS.test(path),
      });
      continue;
    }
    if (!entryFile.isFile()) continue;
    if (BUNDLE_SKIP_EXTENSIONS.test(entryFile.name)) continue;
    await copyFile(from, to);
  }
}

async function copyFiltered(source: string, target: string): Promise<void> {
  const info = await stat(source);
  if (info.isDirectory()) {
    await cp(source, target, {
      recursive: true,
      filter: (path) => !SKIP_DIRS.has(basename(path)),
    });
    return;
  }
  await mkdir(dirname(target), { recursive: true });
  await cp(source, target);
}

/**
 * Merges MCP entries into the workbench profile. Existing names are kept
 * unless `overwrite` is set, so importing a profile twice cannot silently
 * replace credentials the user edited here.
 */
