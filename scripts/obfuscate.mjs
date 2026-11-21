import { copyFile, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import JavaScriptObfuscator from "javascript-obfuscator";

/**
 * Distribution-only obfuscation pass.
 *
 * The renderer runs in Chromium, so V8 bytecode (bytenode) is not available
 * there; string-array + identifier renaming is the practical barrier. It is
 * applied to the built main bundle, the preload and every shipped plugin
 * bundle. Dev builds never run this, and source maps are not shipped.
 */
const root = resolve(import.meta.dirname, "..");
const cacheDir = join(root, ".workbench", "cache", "obfuscate");

if (process.env.WANDERPILOT_SKIP_OBFUSCATE === "1") {
  console.log("obfuscation skipped (WANDERPILOT_SKIP_OBFUSCATE=1)");
  process.exit(0);
}

const OPTIONS = {
  compact: true,
  controlFlowFlattening: false,
  deadCodeInjection: false,
  debugProtection: false,
  disableConsoleOutput: false,
  identifierNamesGenerator: "hexadecimal",
  renameGlobals: false,
  selfDefending: false,
  simplify: true,
  splitStrings: false,
  stringArray: true,
  stringArrayThreshold: 0.5,
  transformObjectKeys: false,
  unicodeEscapeSequence: false,
};

/** Bump when options change so stale cache entries cannot be reused. */
const CACHE_VERSION = createHash("sha256").update(JSON.stringify(OPTIONS)).digest("hex").slice(0, 12);

/** Renderer chunks below this size are shared glue; renaming them costs more than it hides. */
const MIN_BYTES = 2048;

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

/**
 * The main bundle is deliberately NOT obfuscated.
 *
 * Two reasons, in order of weight:
 *
 * 1. It is the riskiest file to transform and the least valuable to hide. The
 *    bundle is ~1.5 MB of dense code; every property access becomes an indexed
 *    lookup through a string table, so a single mis-scoped rename is invisible
 *    until that code path runs. Nothing in this repository exercises the whole
 *    main process after obfuscation — the smoke tests start the app and open a
 *    window, which leaves most of `WorkbenchCore` untouched.
 * 2. The protection it adds is small. The code already sits inside `app.asar`,
 *    and the fuses block `--inspect`, `NODE_OPTIONS` and
 *    `ELECTRON_RUN_AS_NODE`. Renaming identifiers does not stop anyone who is
 *    willing to unpack the archive; it only slows them down.
 *
 * The plugin layer and the renderer stay obfuscated: those are what a third
 * party ships or patches, and they are small enough per file to be verified.
 */
const targets = [
  { file: join(root, "apps", "desktop", "out", "preload", "index.mjs"), min: MIN_BYTES },
];
for (const dir of [
  join(root, "apps", "desktop", "out", "renderer", "assets"),
]) {
  if (!existsSync(dir)) continue;
  for await (const file of walk(dir)) {
    if (file.endsWith(".mjs") || file.endsWith(".js")) targets.push({ file, min: MIN_BYTES });
  }
}
// Every shipped plugin main is obfuscated regardless of size: those files wire
// commands, tools and services, and are the most readable part of the plugin layer.
const pluginDir = join(root, ".workbench", "dist", "plugins", "builtin");
if (existsSync(pluginDir)) {
  for await (const file of walk(pluginDir)) {
    if (!file.endsWith(".mjs") && !file.endsWith(".js")) continue;
    targets.push({ file, min: file.endsWith("main.mjs") ? 0 : MIN_BYTES });
  }
}

let files = 0;
let bytes = 0;
let reused = 0;
const started = Date.now();
await mkdir(cacheDir, { recursive: true });
for (const { file, min } of targets) {
  if (!existsSync(file)) continue;
  const info = await stat(file);
  if (info.size < min) continue;
  const code = await readFile(file, "utf8");
  const key = createHash("sha256").update(CACHE_VERSION).update(code).digest("hex");
  const cached = join(cacheDir, `${key}.js`);
  if (existsSync(cached)) {
    await copyFile(cached, file);
    reused += 1;
    files += 1;
    bytes += info.size;
    continue;
  }
  const result = JavaScriptObfuscator.obfuscate(code, OPTIONS).getObfuscatedCode();
  await writeFile(file, result);
  const parsed = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (parsed.status !== 0) throw new Error(`obfuscated output failed to parse: ${file}\n${parsed.stderr}`);
  await writeFile(cached, result);
  files += 1;
  bytes += info.size;
}
const seconds = ((Date.now() - started) / 1000).toFixed(1);

console.log(
  `obfuscated ${files} file(s) · ${(bytes / 1024 / 1024).toFixed(1)} MiB of input · ${reused} cached · ${seconds}s`,
);
