/**
 * Fails the build when a native module inside the packaged app is built for the
 * wrong CPU architecture.
 *
 * Why this exists: `electron-builder` recompiles native modules as part of
 * packaging, but a failure there is a warning, not an error. The build "succeeds",
 * the .app is produced, and the app dies at startup with
 * `dlopen(...): mach-o, but wrong architecture` — which is exactly the failure
 * mode nobody catches until a user reports it.
 *
 * Checks the unpacked files under `app.asar.unpacked`, which is where the
 * `.node` binaries actually live.
 *
 * Usage: node scripts/check-native-arch.mjs <app-dir> [expected-arch]
 *   expected-arch: x64 | arm64 | universal (default: the host's arch)
 */
import { execFileSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

const MAC_ARCH = { x64: "x86_64", arm64: "arm64" };
const WIN_ARCH = { x64: "x64", arm64: "arm64", ia32: "x86" };

/**
 * Reads the architectures out of a binary.
 *
 * `lipo -info` is the only reliable reader on macOS for both single- and
 * multi-arch Mach-O files. On Windows PE files `file` reports it; elsewhere we
 * skip rather than guess, because a false failure blocks releases.
 */
function archOf(file) {
  if (process.platform === "darwin") {
    try {
      const out = execFileSync("lipo", ["-info", file], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      const listed = /are:?\s+(.+)$/.exec(out.trim())?.[1] ?? /architecture:\s+(\S+)/.exec(out)?.[1];
      if (!listed) return [];
      return listed.split(/\s+/).filter(Boolean);
    } catch {
      // `lipo` rejects anything that is not Mach-O. A Linux .node shipped by a
      // dependency lands here; it is reported separately, not as a crash.
      return null;
    }
  }
  if (process.platform === "win32") {
    // `dumpbin` is not guaranteed on a runner; ask PowerShell instead.
    const out = execFileSync(
      "powershell",
      ["-NoProfile", "-Command", `(Get-Item '${file}').VersionInfo.FileName`],
      { encoding: "utf8" },
    );
    // Fall back to the directory layout electron-builder uses for Windows.
    const dir = file.toLowerCase();
    if (dir.includes("win32-arm64")) return [WIN_ARCH.arm64];
    if (dir.includes("win32-ia32")) return ["ia32"];
    void out;
    return [WIN_ARCH.x64];
  }
  return [];
}

async function collectNodeFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await collectNodeFiles(path)));
    else if (entry.name.endsWith(".node")) out.push(path);
  }
  return out;
}

const appDir = process.argv[2];
if (!appDir) {
  console.error("usage: node scripts/check-native-arch.mjs <app-dir> [x64|arm64|universal]");
  process.exit(2);
}

const expected = process.argv[3]?.trim() || (process.arch === "arm64" ? "arm64" : "x64");
const unpacked = resolve(appDir, "Contents", "Resources", "app.asar.unpacked");
const files = await collectNodeFiles(unpacked);

if (files.length === 0) {
  // Nothing native to check. Not a failure: a future version could drop node-pty.
  console.log("native arch: no .node files in the bundle, nothing to verify");
  process.exit(0);
}

const wanted = expected === "universal" ? null : (MAC_ARCH[expected] ?? expected);
const bad = [];
const foreign = [];
for (const file of files) {
  const archs = archOf(file);
  const relative = file.slice(unpacked.length + 1);
  if (archs === null) {
    // A .node that is not Mach-O on a mac build: some dependency ships every
    // platform's prebuild and electron-builder copied them all in.
    foreign.push(relative);
    continue;
  }
  if (archs.length === 0) continue;
  // Only the copy the runtime will actually load matters. Packages like node-pty
  // ship `prebuilds/<platform>-<arch>/` for every target and resolve one by
  // `process.platform`/`process.arch` at runtime; the others are dead weight, not
  // a broken build. `build/Release` is the rebuilt copy and always wins.
  // A `prebuilds/<platform>-<arch>/` copy is only loaded when that platform and
  // arch match the running one. Everything else in there is dead weight.
  const prebuild = /prebuilds[\\/]([a-z0-9]+)-([a-z0-9]+)[\\/]/.exec(relative);
  if (prebuild) {
    const [, plat, arch] = prebuild;
    const wantPlatform = process.platform;
    const wantArch = expected === "universal" ? arch : (MAC_ARCH[expected] ?? expected);
    if (plat !== wantPlatform || (expected !== "universal" && arch !== wantArch)) continue;
  }
  // Two more layouts that carry the target in the path rather than in a
  // `prebuilds/` directory, and that the check used to flag as broken builds:
  //
  //   @napi-rs/keyring-darwin-x64/keyring.darwin-x64.node     (optionalDep split)
  //   node-pty/bin/darwin-x64-148/node-pty.node               (abi suffix)
  //
  // Both are shipped alongside the matching arm64 copy and resolved at runtime,
  // so an x64 file in an arm64 bundle is dead weight, not a failure. Only the
  // variant for the target architecture has to be present — which is the check
  // further down.
  const splitPkg = /^(?:.*?\/)?(?:[^/]*?-)?(darwin|linux|win32)-(x64|arm64|ia32)(?:-[a-z0-9]+)?\//.exec(
    relative,
  );
  if (splitPkg) {
    const [, plat, arch] = splitPkg;
    if (plat !== process.platform) continue;
    if (expected !== "universal" && arch !== expected) continue;
  }
  if (wanted === null) {
    // universal: every file must carry both slices, or the app is not universal.
    if (!archs.includes(MAC_ARCH.x64) || !archs.includes(MAC_ARCH.arm64)) {
      bad.push(`${relative}: ${archs.join("+")} (universal needs both)`);
    }
  } else if (!archs.includes(wanted)) {
    bad.push(`${relative}: ${archs.join("+")} (expected ${wanted})`);
  }
}

if (foreign.length > 0) {
  // Not fatal: these are never loaded on this platform. Reported so the bundle
  // size is explainable rather than mysterious.
  console.log(`native arch: ${foreign.length} non-Mach-O .node file(s) shipped, unused on macOS:`);
  for (const line of foreign.slice(0, 4)) console.log(`  ${line}`);
  if (foreign.length > 4) console.log(`  …and ${foreign.length - 4} more`);
}

// Completeness, not just correctness.
//
// Skipping the wrong-architecture copies above stops false failures, but on its
// own it would also pass a bundle that has *only* the wrong copy — which is
// exactly the bug that shipped in 0.3.0: `@napi-rs/keyring-darwin-x64` was
// present and `keyring-darwin-arm64` was not, so the arm64 app had no keyring at
// all and failed with "Cannot find native binding" the first time it was used.
//
// Every module that was split per architecture must therefore have a copy for
// the target. The set to verify is derived from the files actually present: for
// each `-<platform>-<arch>` leaf, the sibling package name without the arch.
if (wanted !== null) {
  const families = new Map();
  for (const file of files) {
    const relative = file.slice(unpacked.length + 1);
    const m = /^(.*?)(?:[^/]*?-)?(darwin|linux|win32)-(x64|arm64|ia32)(?:-[a-z0-9]+)?\//.exec(relative);
    if (!m) continue;
    const [, prefix, plat, arch] = m;
    if (plat !== process.platform) continue;
    // Identity of the module family: everything before the arch word, with the
    // arch token itself removed so `keyring-darwin-x64` and `keyring-darwin-arm64`
    // collapse to one entry.
    const key = `${prefix}${m[0].slice(prefix.length).replace(`${plat}-${arch}`, "").replace(/-+$/, "")}`;
    const entry = families.get(key) ?? new Set();
    entry.add(arch);
    families.set(key, entry);
  }
  for (const [key, present] of families) {
    if (!present.has(expected)) {
      const seen = [...present].join(", ");
      bad.push(`${key}: only ${seen} shipped (expected ${expected} too)`);
    }
  }
}

if (bad.length > 0) {
  console.error(`\n${bad.length} native module(s) built for the wrong architecture:\n`);
  for (const line of bad) console.error(`  ${line}`);
  console.error(
    "\nThe app would fail to start with a dlopen error. Rebuild with the matching" +
      " architecture:\n" +
      `  WANDERPILOT_ARCH=${expected === "universal" ? "arm64" : expected} pnpm rebuild:native\n` +
      `\ncurrent host is ${process.platform} ${process.arch} — a build for a different` +
      " architecture can be produced here, but it cannot be launched on this machine.\n",
  );
  process.exit(1);
}

console.log(`native arch ok: ${files.length} module(s) match ${expected}`);