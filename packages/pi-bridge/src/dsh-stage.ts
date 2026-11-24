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
import { copyFile, cp, link, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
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
  /**
   * Where the prebuilt plugin-api runtime lives.
   *
   * Packaged builds have no plugin-api sources on disk, so the shell cannot be
   * bundled here. `runtimePath` points at `resources/runtime/dsh/runtime.mjs`,
   * produced by scripts/build-dsh-runtime.mjs at build time. Development falls
   * back to the same file after a build, so there is one code path.
   */
  options: { runtimePath?: string } = {},
): Promise<StagedDshPlugin> {
  if (item.kind === "mcp") throw new Error("MCP entries are merged into mcp.json, not staged as plugins.");
  const runtimePath = options.runtimePath ?? defaultRuntimePath();
  if (!existsSync(runtimePath)) {
    // Fail loudly: a shell whose import cannot resolve loads as a blank slot
    // with no error the user can act on.
    throw new Error(
      `dsh 运行时缺失：${runtimePath}。运行 node scripts/build-dsh-runtime.mjs 生成。`,
    );
  }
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
    const ui = await writeClientShell(item, dir, pluginId, await placeRuntime(join(dir, "build"), runtimePath));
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
    const runtimeName = await placeRuntime(join(dir, "build"), runtimePath);
    await writeFile(
      join(dir, "build", "mount.mjs"),
      clientShellModule({
        slot,
        label: item.packageName ?? item.name,
        pluginId,
        runtimePath: runtimeName,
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
          entry: "build/mount.mjs",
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
    const ui = await writeClientShell(item, dir, pluginId, await placeRuntime(join(dir, "build"), runtimePath));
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
  // The UI entry already points at the final file: the shell template is
  // written straight to `build/mount.mjs` with the runtime path baked in, so
  // there is nothing to bundle here. It used to call esbuild — which cannot work
  // in a packaged app, because neither esbuild nor the plugin-api source it
  // aliased is shipped. Every released build failed with
  // "dsh 插件外壳打包失败：Cannot find module 'esbuild'".
  await writeFile(join(dir, "plugin.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { dir, pluginId, kind: item.kind, themeIds: stage.themeIds, hostDeps: stage.hostDeps };
}

/**
 * The repository's copy of the prebuilt runtime.
 *
 * Callers that stage from a packaged app pass the resources path explicitly.
 * Tests and scripts stage from the repository, so defaulting here keeps them
 * from having to know the layout.
 */
function defaultRuntimePath(): string {
  return join(import.meta.dirname, "..", "..", "..", "resources", "runtime", "dsh", "runtime.mjs");
}

/**
 * Puts the prebuilt runtime inside a plugin directory and returns its name.
 *
 * The shell is served over `wander-plugin://`, and that protocol resolver
 * deliberately refuses any path that escapes the plugin's own directory (a
 * symlink would be a way to read arbitrary files). So the runtime is copied in
 * rather than referenced from `resources/`.
 *
 * A hard link first: the plugin directory and the app's resources usually share
 * a volume, and 1 MB per plugin adds up. The copy is the fallback for the case
 * where they do not (a user-installed plugin on another disk).
 */
async function placeRuntime(pluginDir: string, runtimePath: string): Promise<string> {
  const name = "runtime.mjs";
  await mkdir(pluginDir, { recursive: true });
  const target = join(pluginDir, name);
  await rm(target, { force: true });
  try {
    await link(runtimePath, target);
    return name;
  } catch {
    await copyFile(runtimePath, target);
    return name;
  }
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
  runtimePath: string,
): Promise<Record<string, unknown> | undefined> {
  if (!item.clientBundle || !existsSync(item.clientBundle)) return undefined;
  await mkdir(join(dir, "client"), { recursive: true });
  // Straight to `build/`: the shell is complete as written, because the runtime
  // it imports is prebuilt rather than bundled here.
  await mkdir(join(dir, "build"), { recursive: true });
  await copyBundleDirectory(item.clientBundle, join(dir, "client"));
  const slot = item.clientSlot ?? "overlay.persistent";
  await writeFile(
    join(dir, "build", "mount.mjs"),
    clientShellModule({
      slot,
      label: item.packageName ?? item.name,
      pluginId,
      runtimePath,
      bundleSource: await readFile(join(dir, "client", basename(item.clientBundle)), "utf8"),
    }),
    "utf8",
  );
  return {
    id: "dsh-ui",
    slot,
    title: item.packageName ?? item.name,
    entry: "build/mount.mjs",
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
