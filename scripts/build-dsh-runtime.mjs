/**
 * Bundles the dsh client runtime into a file the app can hand to plugins.
 *
 * Why this exists
 * ---------------
 * A generated dsh shell is an ES module served over `wander-plugin://`, and that
 * scheme has no import map — `import "@wanderpilot/plugin-api"` cannot resolve at
 * runtime. The old answer was to call esbuild on the user's machine while
 * importing a plugin, which fails in a packaged build for two independent
 * reasons: esbuild is not in the app bundle, and `packages/plugin-api/src` does
 * not exist either. The result was "dsh 插件外壳打包失败" on every shipped copy.
 *
 * So the bundling moves to build time. This script emits one file that the shell
 * imports by absolute path; staging then only writes text and copies files.
 *
 * What goes in it: only the workbench-owned runtime the shell needs. React is
 * not included — the renderer hands its own copy over through `globalThis`,
 * because two Reacts in one window is a class of bug this avoids by design.
 *
 * Usage: node scripts/build-dsh-runtime.mjs
 */
import { build } from "esbuild";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const apiSrc = join(root, "packages", "plugin-api", "src");
const outDir = join(root, "resources", "runtime", "dsh");
const outFile = join(outDir, "runtime.mjs");

// Re-exported surface; the shell imports these by name.
const ENTRY = `
export {
  DSH_PRIMITIVES_MODULE,
  assertDshReact,
  applyDshClient,
  createDshConfigFormsService,
  createDshContext,
  createDshEventsService,
  createDshLocaleService,
  createDshRightTabsService,
  createDshPrimitives,
  createDshSessionsService,
  createDshSlotsService,
  createDshThemeService,
  ClientModuleSystem,
  dshThemeBridgeCss,
  hasDshTokens,
  installAssetRetry,
  installHostFetch,
  summarizeDshTrace,
} from "@wanderpilot/plugin-api";
`;

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const entryFile = join(outDir, "entry.mjs");
await writeFile(entryFile, ENTRY, "utf8");

await build({
  entryPoints: [entryFile],
  outfile: outFile,
  bundle: true,
  format: "esm",
  platform: "browser",
  logLevel: "error",
  // Matches what the runtime bundling in dsh-stage used to alias: the shell may
  // pull these subpaths directly, and they are workbench source.
  alias: {
    "@wanderpilot/plugin-api": join(apiSrc, "index.ts"),
    "@wanderpilot/plugin-api/dsh-client-runtime": join(apiSrc, "dsh-client-runtime.ts"),
    "@wanderpilot/plugin-api/dsh-slots": join(apiSrc, "dsh-slots.ts"),
    "@wanderpilot/plugin-api/dsh-primitives": join(apiSrc, "dsh-primitives.ts"),
  },
  // React stays out: the renderer supplies it through globalThis.
  external: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
});

// The entry is scaffolding, not part of the deliverable.
await rm(entryFile, { force: true });

const { statSync } = await import("node:fs");
const size = Math.round(statSync(outFile).size / 1024);
console.log(`dsh runtime: ${outFile.replace(root + "/", "")} (${size} kB)`);
void dirname;