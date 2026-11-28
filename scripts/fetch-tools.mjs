import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  readFile,
  readdir,
  readlink,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  archiveExtension,
  binaryPathInArchive,
  duckdbExtensionPlatform,
  duckdbWrapperKind,
  exeSuffix,
  gitLayout,
  npmLayout,
  npmTargetDir,
  resolveTarget,
  toolArchiveFormat,
  unsupportedReason,
} from "./tool-targets.mjs";

/**
 * Builds the self-contained runtime payload: the commands Pi, the terminal and
 * local MCP servers shell out to. Everything is pinned by SHA-256 so a build
 * either ships the expected bytes or fails.
 *
 *   resources/runtime/bin        ripgrep, fd, node, npm/npx, duckdb, git wrapper
 *   resources/runtime/git        embedded Git (dugite-native, git-lfs pruned)
 *   resources/runtime/lib        npm, required by npx
 *   resources/runtime/duckdb-ext DuckDB extensions copied into the user's
 *                                extension directory on first run
 */
const root = resolve(import.meta.dirname, "..");
const runtimeDir = join(root, "resources", "runtime");
const binDir = join(runtimeDir, "bin");
const cacheDir = join(root, ".workbench", "cache", "tools");
const duckdbExtDir = join(runtimeDir, "duckdb-ext");

const NODE_VERSION = "24.22.3";
const GIT_VERSION = "2.56.1";
const DUCKDB_VERSION = "2.0.1";

/**
 * The bundled tools ship inside the app, so they must match the app's target
 * architecture, not the build machine's. Reading `process.arch` here meant an
 * arm64 build produced on an Intel Mac carried x64 `rg`/`fd`/`git`/`node` inside
 * it — they would fail to exec on the machine that installs the DMG.
 */
const requestedArch = process.env.WANDERPILOT_ARCH?.trim().toLowerCase();
const arch = requestedArch === "arm64" || requestedArch === "x64" ? requestedArch : process.arch;
// A cross-build names its target platform too; the asset to download is the one
// for the platform that will run the app, not the one doing the building.
const requestedPlatform = process.env.WANDERPILOT_PLATFORM?.trim().toLowerCase();
const platform = requestedPlatform || process.platform;
const target = resolveTarget(platform, arch);
const blocked = unsupportedReason(platform, arch);
if (blocked) {
  console.log(`fetch-tools: skipping ${platform}/${arch} — ${blocked}`);
  process.exit(0);
}
const ext = archiveExtension(platform);
const suffix = exeSuffix(platform);
// dugite publishes tar.gz on Windows too; the per-tool format is not the
// platform default. See toolArchiveFormat.
const gitExt = toolArchiveFormat(platform, "git") === "zip" ? ".zip" : ".tar.gz";

const GIT_LFS_LOCALES = new Set([
  "cs",
  "de",
  "es",
  "fr",
  "it",
  "ja",
  "ko",
  "pl",
  "pt-BR",
  "ru",
  "tr",
  "zh-Hans",
  "zh-Hant",
]);

const PACKAGES = [
  {
    name: "ripgrep",
    key: "rg",
    version: "14.1.1",
    archive: () => `ripgrep-14.1.1-${target.rg}${ext}`,
    url: () => `https://github.com/BurntSushi/ripgrep/releases/download/14.1.1/ripgrep-14.1.1-${target.rg}${ext}`,
    sha256: {
      "aarch64-apple-darwin":
        "24ad76777745fbff131c8fbc466742b011f925bfa4fffa2ded6def23b5b937be",
      "x86_64-apple-darwin":
        "fc87e78f7cb3fea12d69072e7ef3b21509754717b746368fd40d88963630e2b3",
    },
    install: (extractDir) => installBinary(extractDir, "rg"),
  },
  {
    name: "fd",
    key: "fd",
    version: "10.5.2",
    archive: () => `fd-v10.5.2-${target.fd}${ext}`,
    url: () => `https://github.com/sharkdp/fd/releases/download/v10.5.2/fd-v10.5.2-${target.fd}${ext}`,
    sha256: {
      "aarch64-apple-darwin":
        "81bf98a16d3d7230e4a9123fcede243d71ea31a577113476ed43f1cdf4773162",
      "x86_64-apple-darwin":
        "0f02e6000a8c896cd254cf4dccc7da1e604e77a32c6783609eed5e4cb07785e3",
    },
    install: (extractDir) => installBinary(extractDir, "fd"),
  },
  {
    name: "node",
    key: "node",
    version: NODE_VERSION,
    archive: () => `node-v${NODE_VERSION}-${target.node}${ext}`,
    url: () => `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-${target.node}${ext}`,
    sha256: {
      "darwin-arm64": "ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd",
      "darwin-x64": "977614af0504c81045e7fd85596dbca0e5f951b96681516dadafedcca8c447f7",
    },
    install: installNode,
  },
  {
    name: "git",
    key: "git",
    version: GIT_VERSION,
    archive: () => `dugite-native-v${GIT_VERSION}-238326e-${target.git}${gitExt}`,
    url: () =>
      `https://github.com/desktop/dugite-native/releases/download/v${GIT_VERSION}/dugite-native-v${GIT_VERSION}-238326e-${target.git}${gitExt}`,
    sha256: {
      "macOS-arm64": "a882ec6882416b57d212a22bac845ae27944f96cf73453a864f6a12c17863a79",
      "macOS-x64": "3fdb0c2f102fe0273d64b5d5fb77315c19f2b4648a154593723cb9ed98f2bc7d",
    },
    install: installGit,
  },
  {
    name: "duckdb",
    key: "duckdb",
    version: DUCKDB_VERSION,
    archive: () => `duckdb-cli-${target.duckdb}${ext}`,
    url: () =>
      `https://github.com/duckdb/duckdb/releases/download/v${DUCKDB_VERSION}/duckdb-cli-${target.duckdb}${ext}`,
    sha256: {
      "osx-arm64": "7809dc1ea9215db53f76bdd539e38186c2310b6a3b5800581bf65876048556aa",
      "osx-amd64": "f63131b6e1e69ded1a55e0b96f2f1d77658e4cf5b666346487c927820a4d53c5",
    },
    install: installDuckdb,
  },
];

/**
 * DuckDB extensions the agent may want but that are not compiled in.
 *
 * `httpfs` and `spatial` are required: without them a query against `s3://` or
 * a GeoParquet file fails, and the fallback (DuckDB downloading the extension
 * on first use) measured 2 minutes.
 *
 * `optional: true` means "take it if the repository has it". The community
 * extensions are built per DuckDB version by their own maintainers, so a
 * release that is days old has core extensions but no community ones — that
 * was the state on 2.0.1, where `h3` and `geography` answered 404 while 1.5.0
 * answered 200. Marking them optional means the day they publish, the next
 * build picks them up with no edit here; today it skips them with one line of
 * output instead of failing the build.
 *
 * `community: true` switches the repository. Core and community serve the same
 * `<repo>/v<version>/<platform>/<name>.duckdb_extension.gz` layout.
 *
 * The platform string DuckDB expects (`osx_amd64`, `osx_arm64`) differs from
 * the arch key used elsewhere in this file, so it is mapped here.
 */
const EXTENSION_REPOS = {
  core: "https://extensions.duckdb.org",
  community: "https://community-extensions.duckdb.org",
};

const DUCKDB_EXTENSIONS = [
  {
    name: "httpfs",
    version: DUCKDB_VERSION,
    sha256: {
      osx_arm64: "62d27c7ba72598151f89628d90ff93203db594bb9b22e853d2760eacc8c72b43",
      osx_amd64: "f7f512b71a5bcec58542b27e099a9bb934096570e549f9b8de487c01759374f2",
    },
  },
  {
    // GeoParquet, spatial predicates and coordinate transforms. 26 MB
    // compressed, 80 MB unpacked — the largest item in the payload, taken
    // because geo data is a stated use case and this one extension covers
    // reading, filtering and reprojecting it.
    name: "spatial",
    version: DUCKDB_VERSION,
    sha256: {
      osx_arm64: "6493025f2914e4c4dbf12dd8bb5e488808a39526f14280b5a5b76b7ad96180f7",
      osx_amd64: "42a7b2ae2086e0bce4d17276d599e22c3347768f2dc95096b4423f586479b59f",
    },
  },
  {
    // H3 hexagonal indexing. No 2.x build exists yet; see the note above.
    name: "h3",
    version: DUCKDB_VERSION,
    community: true,
    optional: true,
    sha256: {},
  },
  {
    // S2 spherical geometry. The community repository built the arm64 slice
    // first, so this resolves on Apple Silicon and is skipped on Intel. Pinned
    // per platform for exactly that reason: one architecture having a build
    // says nothing about the other.
    name: "geography",
    version: DUCKDB_VERSION,
    community: true,
    optional: true,
    sha256: {
      osx_arm64: "32d4d0137a3d3a256b2dec97268b58091c1862e2a7f6c4d73a93676b66cb4c94",
    },
  },
];

await mkdir(binDir, { recursive: true });
await mkdir(cacheDir, { recursive: true });
await mkdir(duckdbExtDir, { recursive: true });

/**
 * Drop extension folders for architectures other than this build's.
 *
 * The directory is keyed `<version>/<platform>/`, so building x64 and then
 * arm64 used to leave both behind — and `electron-builder` then packed 214 MB
 * of extensions into every app instead of ~106 MB. Worse, the extra platform is
 * a binary for a CPU the app cannot run: it is dead weight that also makes the
 * bundle look correct in a directory listing while containing the wrong thing.
 *
 * Only the other platform is removed, so rebuilding the same architecture keeps
 * its files and the download cache still applies.
 */
// DuckDB's own platform string uses an underscore (`osx_arm64`) in extension
// directories, while the release assets use a hyphen (`osx-arm64`). Take it
// from the extension definitions so there is one spelling, not two.
const keepPlatform = duckdbExtensionPlatform(platform, arch);
if (existsSync(duckdbExtDir)) {
  for (const version of await readdir(duckdbExtDir)) {
    const versionDir = join(duckdbExtDir, version);
    for (const present of await readdir(versionDir)) {
      if (present === keepPlatform) continue;
      // Never delete the platform this build targets, only the stale others.
      await rm(join(versionDir, present), { recursive: true, force: true });
      console.log(`fetch-tools: dropped ${version}/${present} (this build is ${keepPlatform})`);
    }
  }
}

async function sha256(path) {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

async function download(url, destination) {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok || !response.body) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  await writeFile(destination, Buffer.from(await response.arrayBuffer()));
}

/**
 * Like `download`, but reports "not available" instead of throwing.
 *
 * Only used for optional extensions, where two different answers mean the same
 * thing to the build:
 *
 *   - a 404: this repository has not built it for this version yet
 *   - a transport failure: the route to the mirror is down right now
 *
 * Both are "carry on without it". The second one is what a release died on —
 * ECONNRESET from community-extensions.duckdb.org failed the whole arm64 build
 * after every required download had already succeeded.
 *
 * An HTTP error status still throws: a 500 or a 403 means the request reached
 * the server and was rejected, which is a real problem rather than a flaky
 * route, and silently shipping without the extension would hide it.
 */
async function downloadOptional(url, destination) {
  let response;
  try {
    response = await fetch(url, { redirect: "follow" });
  } catch (error) {
    // A transport failure is not the same as "this extension does not exist",
    // but for an optional extension both mean the same thing to the build:
    // carry on without it. Letting ECONNRESET escape turned a flaky route to
    // community-extensions.duckdb.org into a failed release — the arm64 build
    // died at 20:23 on exactly this, after the required downloads had all
    // succeeded.
    console.warn(`fetch-tools: ${url} unreachable (${error?.cause?.code ?? error?.code ?? "network"}) — skipped`);
    return false;
  }
  if (response.status === 404) return false;
  if (!response.ok || !response.body) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  await writeFile(destination, Buffer.from(await response.arrayBuffer()));
  return true;
}

function findBinary(directory, name) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (!entry.isDirectory() && entry.name === name) return full;
    if (entry.isDirectory()) {
      const nested = findBinary(full, name);
      if (nested) return nested;
    }
  }
  return undefined;
}

/**
 * Drops the symbol table from a Mach-O binary.
 *
 * The upstream node and duckdb builds ship every internal symbol — 147k and
 * 151k of them, 36 MB together. Nothing here links against them: `node` is only
 * invoked as `node script.js` (the MCP servers' `npx` needs it), and `duckdb` is
 * only run as a CLI. `strip -x` removes the local symbols and keeps the
 * exported ones, which is what a dynamically loaded executable needs.
 *
 * `rg` and `fd` are left alone because they are already stripped upstream (133
 * and 131 symbols, all of them exports); running strip there saves nothing.
 *
 * Stripping invalidates the ad-hoc signature Electron's packaging applied, so
 * it is re-applied immediately. Without that the binary still runs from a
 * terminal but fails the signature check the app performs on launch.
 */
function stripSymbols(file) {
  // Keyed on the *target* platform, not the build machine. `platform` comes from
  // WANDERPILOT_PLATFORM when set, so a darwin host cross-building for Windows
  // used to strip an ELF/PE with Mach-O flags: `strip -x` does not exist in GNU
  // strip and `codesign` cannot sign either format. Both only warned, so the
  // build "succeeded" with two scary lines and an unstripped binary.
  //
  // ELF is left alone deliberately. GNU `strip` has no `-x` (it means something
  // else there) and the right flags differ per linker, so getting it wrong
  // corrupts the binary — while the size saving is a few MB. Mach-O is the only
  // one this script understands well enough to touch.
  if (platform !== "darwin") return;
  const stripped = spawnSync("strip", ["-x", file], { stdio: "pipe" });
  if (stripped.status !== 0) {
    console.warn(`fetch-tools: strip failed for ${file}; shipping it unstripped`);
    return;
  }
  // `cross` builds a binary for another arch, but the signature is still a
  // local ad-hoc one, so an arm64 target strips and signs on an Intel host.
  const signed = spawnSync("codesign", ["--force", "--sign", "-", file], { stdio: "pipe" });
  if (signed.status !== 0) {
    console.warn(`fetch-tools: re-sign failed for ${file}`);
  }
}

/**
 * Extracts a downloaded archive, trying each available tool in turn.
 *
 * Windows is the reason this is a list rather than one command. There is no
 * `unzip` on a stock Windows machine, and `tar.exe` there is bsdtar — which does
 * read zip, but is only trustworthy when invoked from `System32` (a Git-bash GNU
 * tar earlier on PATH silently fails on zip archives). So the order is:
 *
 *   .zip on Windows   System32\tar.exe → tar → PowerShell Expand-Archive → unzip
 *   .zip elsewhere    unzip → tar
 *   .tar.gz anywhere  tar
 *
 * Each attempt reports why it failed, so a machine with none of them produces a
 * message naming all of them instead of a bare exit code.
 */
async function extractArchive(archive, destination) {
  await rm(destination, { recursive: true, force: true });
  await mkdir(destination, { recursive: true });
  const isZip = archive.toLowerCase().endsWith(".zip");
  const attempts = [];

  if (isZip) {
    if (process.platform === "win32") {
      const systemTar = join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
      if (existsSync(systemTar)) {
        attempts.push({ file: systemTar, args: ["xf", archive, "-C", destination] });
      }
      attempts.push({ file: "tar", args: ["xf", archive, "-C", destination] });
      attempts.push({
        file: "powershell.exe",
        args: [
          "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
          "-Command",
          "& { param($a, $d) $ErrorActionPreference = 'Stop'; Expand-Archive -LiteralPath $a -DestinationPath $d -Force }",
          archive,
          destination,
        ],
      });
    }
    attempts.push({ file: "unzip", args: ["-q", "-o", archive, "-d", destination] });
    attempts.push({ file: "tar", args: ["xf", archive, "-C", destination] });
  } else {
    attempts.push({ file: "tar", args: ["xzf", archive, "-C", destination] });
  }

  const failures = [];
  for (const { file, args } of attempts) {
    const result = spawnSync(file, args, { stdio: "pipe", encoding: "utf-8" });
    // A command that does not exist is a different failure from one that ran and
    // returned non-zero, and both are worth naming.
    if (result.error) {
      failures.push(`${file}: ${result.error.code === "ENOENT" ? "not found" : result.error.message}`);
      continue;
    }
    if (result.status === 0) return;
    failures.push(`${file}: exit ${result.status}${result.stderr ? ` — ${result.stderr.trim().split("\n")[0]}` : ""}`);
  }
  throw new Error(`fetch-tools: failed to extract ${archive}\n  ${failures.join("\n  ")}`);
}

async function installBinary(extractDir, key) {
  // The lookup name carries the platform suffix: `rg` on darwin, `rg.exe` on
  // Windows. The destination does too, because that is what PATH lookup finds.
  const name = `${key}${suffix}`;
  const source = findBinary(extractDir, name);
  if (!source) throw new Error(`fetch-tools: ${name} missing from archive`);
  const destination = join(binDir, name);
  await copyFile(source, destination);
  await chmod(destination, 0o755);
  stripSymbols(destination);
  return destination;
}

async function installNode(extractDir) {
  const base = readdirSync(extractDir, { withFileTypes: true }).find((entry) =>
    entry.isDirectory(),
  );
  if (!base) throw new Error("fetch-tools: node archive has no root directory");
  const source = join(extractDir, base.name);
  // windows: node-v24.22.3-win-x64/node.exe at the root, no bin/ directory.
  const destination = join(binDir, `node${suffix}`);
  await copyFile(join(source, binaryPathInArchive(platform, "node")), destination);
  await chmod(destination, 0o755);
  stripSymbols(destination);

  const layout = npmLayout(platform);
  for (const shim of layout.shims) {
    const from = join(source, platform === "win32" ? shim : join("bin", shim));
    await cp(from, join(binDir, shim), { recursive: false, verbatimSymlinks: true });
  }
  const npmSource = join(source, layout.nodeModules, "npm");
  const targetDir = join(runtimeDir, npmTargetDir(platform));
  const npmDestination = join(targetDir, "npm");
  await rm(npmDestination, { recursive: true, force: true });
  await mkdir(targetDir, { recursive: true });
  await cp(npmSource, npmDestination, { recursive: true });
  return destination;
}

/**
 * Writes the Windows equivalent of the DuckDB wrapper: a `.cmd` batch file.
 *
 * It has to do what the sh version does — build a `-cmd "LOAD '<path>';"` list
 * from the extension directories, prepend `-unsigned` only when a community
 * extension is present, then exec the real binary with every argument intact.
 *
 * Batch quoting is the fragile part, so a few choices are deliberate:
 *
 *   %~dp0        the wrapper's own directory with a trailing backslash, so the
 *                script works no matter which directory it is launched from
 *   "%*"         forwards the caller's arguments as one token, keeping the quotes
 *                that a path with spaces depends on
 *   quoting the whole `-cmd` value with embedded single quotes around the SQL
 *   `setlocal enabledelayedexpansion` not needed — the loops build a plain
 *                variable, and `!` never appears in a Windows path
 *
 * A batch file cannot be `exec`'d like a POSIX shell can: `call` runs the target
 * in-process and returns, so a non-zero exit code has to be propagated by hand or
 * the caller always sees success.
 */
async function writeDuckdbCmdWrapper() {
  const wrapper = join(binDir, "duckdb.cmd");
  await writeFile(
    wrapper,
    [
      "@echo off",
      "rem Pre-loads the extensions shipped in ..\\duckdb-ext, then passes every",
      "rem argument through unchanged. See scripts/fetch-tools.mjs for the reasoning.",
      "setlocal enabledelayedexpansion",
      "set root=%~dp0..",
      "set args=",
      "set unsigned=",
      "",
      "rem Community extensions are built by their own maintainers and DuckDB",
      "rem refuses them without -unsigned. Core ones are signed and must not get it.",
      "rem Delayed expansion (!var!) is required: inside a parenthesised block,",
      "rem %args% is expanded once, before the loop runs, so appending to it with",
      "rem %args% silently drops every entry but the last.",
      'for %%f in ("%root%\\duckdb-ext\\community\\*\\*\\*.duckdb_extension") do (',
      '  if exist "%%f" (',
      "    set unsigned=-unsigned",
      "    set args=!args! -cmd \"LOAD '%%f';\"",
      "  )",
      ")",
      'for %%f in ("%root%\\duckdb-ext\\*\\*\\*.duckdb_extension") do (',
      '  if exist "%%f" (',
      "    set args=!args! -cmd \"LOAD '%%f';\"",
      "  )",
      ")",
      "",
      "rem -unsigned has to precede the -cmd switches it governs.",
      '"%~dp0duckdb-bin.exe" !unsigned! !args! %*',
      "exit /b %ERRORLEVEL%",
      "",
    ].join("\r\n"),
  );
  return wrapper;
}

/**
 * Installs the DuckDB CLI behind a wrapper that pre-loads bundled extensions.
 *
 * DuckDB has no runtime environment variable for the extension directory —
 * `DUCKDB_EXTENSION_DIRECTORIES` is a compile-time macro, and setting
 * `DUCKDB_HOME` or the deprecated `extension_directory` setting changed
 * nothing in testing. `SET extension_directories` works, but a set of SQL
 * options only reaches a session that is told about it.
 *
 * So the wrapper tells it: `-cmd` runs the LOAD before the user's arguments.
 * The binary itself moves to `duckdb-bin` and the real `duckdb` on PATH becomes
 * this six-line script — the same trick the git wrapper already uses.
 *
 * `LOAD '<abs path>'` beats the alternative of installing into
 * `~/.duckdb/extensions/<version>/<platform>/`: nothing in the user's home is
 * written, and the extension always matches the app's version instead of
 * leaving a stale copy behind on upgrade.
 *
 * The extension's own signature is what gets checked when loading by path, so
 * the wrapper does not pass `-unsigned` — these are the publishers' signed
 * binaries, and asking for unsigned would only make the check weaker.
 */
async function installDuckdb(extractDir) {
  const source = findBinary(extractDir, `duckdb${suffix}`);
  if (!source) throw new Error("fetch-tools: duckdb missing from archive");

  const binary = join(binDir, `duckdb-bin${suffix}`);
  await copyFile(source, binary);
  await chmod(binary, 0o755);
  stripSymbols(binary);

  if (duckdbWrapperKind(platform) === "cmd") {
    return writeDuckdbCmdWrapper();
  }

  const wrapper = join(binDir, "duckdb");
  await writeFile(
    wrapper,
    [
      "#!/bin/sh",
      "# Pre-loads the extensions shipped in ../duckdb-ext, then hands every argument",
      "# through unchanged. See scripts/fetch-tools.mjs for the reasoning.",
      "#",
      "# `set --` appends one argv element at a time, which is the only reliable way",
      "# to keep \"-cmd\" and its SQL together: plain concatenation splits on the space",
      "# (\"Table with name LOAD does not exist\"), and quoting the whole string drops",
      "# the quotes DuckDB needs around the path.",
      "#",
      "# Core extensions are signed by DuckDB and load without special flags.",
      "# Community extensions are built by their own maintainers and DuckDB refuses",
      "# them unless `-unsigned` is passed -- that was a real arm64-only failure:",
      "# geography ships for arm64 only, so only arm64 hit it.",
      'root="$(cd "$(dirname "$0")/.." && pwd)"',
      "unsigned=0",
      "for ext in \"$root\"/duckdb-ext/community/*/*/*.duckdb_extension; do",
      "  [ -f \"$ext\" ] || continue",
      "  unsigned=1",
      "  set -- -cmd \"LOAD '$ext';\" \"$@\"",
      "done",
      "for ext in \"$root\"/duckdb-ext/*/*/*.duckdb_extension; do",
      "  [ -f \"$ext\" ] || continue",
      "  set -- -cmd \"LOAD '$ext';\" \"$@\"",
      "done",
      '# -unsigned has to precede the -cmd switches it governs, so it is prepended',
      '# last. With no community extension present it is never added, and the',
      '# signature check stays as strict as before.',
      'if [ "$unsigned" -eq 1 ]; then',
      '  set -- -unsigned "$@"',
      "fi",
      'exec "$root/bin/duckdb-bin" "$@"',
      "",
    ].join("\n"),
  );
  await chmod(wrapper, 0o755);
  return wrapper;
}

async function installGit(extractDir) {
  const destination = join(runtimeDir, "git");
  const layout = gitLayout(platform);
  await rm(destination, { recursive: true, force: true });
  await cp(extractDir, destination, { recursive: true, dereference: false });
  await rebaseGitSymlinks(join(destination, layout.execPath));
  await pruneGitLfs(join(destination, layout.execPath));

  if (!layout.needsWrapper) {
    // dugite's `cmd/git.exe` resolves its own tree, so nothing needs to wrap it.
    // It still has to be reachable as `git`: the app puts resources/runtime/git
    // on PATH for Windows (see runtime.ts), and cmd/ is where it looks.
    return join(destination, layout.binary);
  }

  const wrapper = join(binDir, "git");
  await writeFile(
    wrapper,
    [
      "#!/bin/sh",
      'root="$(cd "$(dirname "$0")/.." && pwd)"',
      `export GIT_EXEC_PATH="$root/git/${layout.execPath}"`,
      `export GIT_CONFIG_SYSTEM="$root/git/${layout.configSystem}"`,
      `export GIT_TEMPLATE_DIR="$root/git/${layout.templateDir}"`,
      `exec "$root/git/${layout.binary}" "$@"`,
      "",
    ].join("\n"),
  );
  await chmod(wrapper, 0o755);
  return wrapper;
}

/**
 * Rewrites git's symlinks as relative paths.
 *
 * dugite-native is a relocatable build, but its symlinks are not: every alias in
 * `libexec/git-core` points at the tarball's absolute extraction path. Copying
 * the tree (which is what we do — the archive is extracted under
 * `.workbench/cache` and installed into `resources/runtime`) leaves 148 links
 * aimed at a directory that does not exist on anyone else's machine.
 *
 * The visible consequence was that `git ls-remote https://…` died with
 * "git: 'remote-https' is not a git command": three of those links are the
 * `git-remote-http{,s,ftp}` helpers, and `git-remote-https` was dangling.
 *
 * Relative links are what a real git install uses, and they survive being moved:
 *
 *   git-fetch        -> ../../bin/git
 *   git-remote-https -> git-remote-http
 *
 * Dereferencing instead would be simpler but wrong: 145 links point at one 3.9 MB
 * binary, so copying them out would add ~312 MB to the bundle.
 */
async function rebaseGitSymlinks(gitCoreDir) {
  // Computed from gitLayout rather than hardcoded as ../../bin/git. The literal
  // happens to be right for both darwin and the Ubuntu build, but it is only
  // right by coincidence — the Windows tree puts the binary at `ucrt64/bin/git`
  // under a `ucrt64/libexec/git-core`, so the same "../../bin/git" would land on
  // `ucrt64/bin/git` (correct there, wrong here) and nobody would notice if a
  // future build moved either half.
  const layout = gitLayout(platform);
  const GIT_BINARY = relative(join(layout.execPath), layout.binary);
  let rewritten = 0;
  for (const entry of await readdir(gitCoreDir, { withFileTypes: true })) {
    if (!entry.isSymbolicLink()) continue;
    const linkPath = join(gitCoreDir, entry.name);
    const target = await readlink(linkPath);
    // Only absolute targets are broken by relocation; a link that is already
    // relative was written correctly and is left alone.
    if (!isAbsolute(target)) continue;

    // The basename tells us which real file inside this same directory the link
    // means: `.../git-core/git` -> the git binary, `.../git-core/git-remote-http`
    // -> a helper that lives right here.
    const base = basename(target);
    const relative = base === "git" ? GIT_BINARY : base;
    if (!existsSync(join(gitCoreDir, relative))) {
      // A target we cannot resolve would become another dangling link; report it
      // rather than shipping it silently.
      console.warn(`  ! ${entry.name} -> ${target} (unresolvable, left as-is)`);
      continue;
    }
    await unlink(linkPath);
    await symlink(relative, linkPath);
    rewritten += 1;
  }
  if (rewritten > 0) console.log(`  git: rewrote ${rewritten} symlink(s) as relative`);
}

/**
 * dugite-native bundles git-lfs as a self-contained .NET app (~123 MB). The
 * workbench never runs LFS, so drop it and keep Git at ~22 MB.
 */
async function pruneGitLfs(gitCoreDir) {
  for (const entry of await readdir(gitCoreDir, { withFileTypes: true })) {
    const full = join(gitCoreDir, entry.name);
    const isDotnet =
      entry.isFile() && (entry.name.endsWith(".dll") || entry.name.endsWith(".dylib"));
    // Windows names the same binary `git-lfs.exe`, 13 MB of it. Matching only the
    // bare name left it in every Windows build while the darwin one dropped it.
    const isLfs = entry.name === "git-lfs" || entry.name === "git-lfs.exe";
    if (isDotnet || isLfs || GIT_LFS_LOCALES.has(entry.name)) {
      await rm(full, { recursive: true, force: true });
    }
  }
}

for (const pkg of PACKAGES) {
  const key = target[pkg.key];
  const expected = pkg.sha256[key];
  if (!expected) {
    throw new Error(`fetch-tools: no pinned sha256 for ${pkg.name} on ${key}`);
  }
  const asset = pkg.archive();
  const archive = join(cacheDir, asset);
  if (!existsSync(archive) || (await sha256(archive)) !== expected) {
    console.log(`fetch-tools: downloading ${asset}`);
    await download(pkg.url(), archive);
  }
  const digest = await sha256(archive);
  if (digest !== expected) {
    await rm(archive, { force: true });
    throw new Error(
      `fetch-tools: sha256 mismatch for ${asset}\n  expected ${expected}\n  got      ${digest}`,
    );
  }

  const extractDir = join(cacheDir, `extract-${pkg.name}-${arch}`);
  await extractArchive(archive, extractDir);
  const destination = await pkg.install(extractDir);
  await rm(extractDir, { recursive: true, force: true });
  console.log(`fetch-tools: ${pkg.name} ${pkg.version} -> ${destination}`);
}

/**
 * Extensions are stored as a single gzipped file, not an archive, so they get
 * their own loop rather than a `PACKAGES` entry. The original `.gz` is kept in
 * the payload: the app copies it out and lets DuckDB read it, so there is no
 * reason to inflate 20 MB into `resources/` at build time.
 */
for (const ext of DUCKDB_EXTENSIONS) {
  const extPlatform = duckdbExtensionPlatform(platform, arch);
  const pinned = ext.sha256[extPlatform];
  if (!pinned && !ext.optional) {
    throw new Error(`fetch-tools: no pinned sha256 for ${ext.name} on ${extPlatform}`);
  }
  const repo = EXTENSION_REPOS[ext.community ? "community" : "core"];
  const asset = `${ext.name}.duckdb_extension.gz`;
  const url = `${repo}/v${ext.version}/${extPlatform}/${asset}`;
  const archive = join(cacheDir, `${ext.name}-${extPlatform}-v${ext.version}.gz`);
  const label = ext.community ? `${ext.name} (community)` : ext.name;

  if (!existsSync(archive) || (pinned && (await sha256(archive))) !== pinned) {
    console.log(`fetch-tools: downloading ${asset} (${extPlatform})`);
    const ok = await downloadOptional(url, archive);
    if (!ok) {
      // Only reachable for an optional extension: a required one throws inside
      // downloadOptional. Say which URL 404'd so the next person checking
      // "is h3 available yet" gets the answer without opening a browser.
      console.warn(`fetch-tools: ${label} not published for v${ext.version}/${extPlatform} — skipped`);
      await rm(archive, { force: true });
      continue;
    }
  }

  const digest = await sha256(archive);
  if (!pinned) {
    // First time an optional extension resolves, print the hash so it can be
    // pinned. Until someone does that, the value is unknown by construction:
    // there was nothing to pin while the build did not exist.
    console.log(`fetch-tools: ${label} sha256=${digest} (not pinned yet)`);
  } else if (digest !== pinned) {
    await rm(archive, { force: true });
    throw new Error(`fetch-tools: sha256 mismatch for ${asset}\n  expected ${pinned}\n  got      ${digest}`);
  }

  // Stored decompressed: the wrapper LOADs this file by absolute path, and
  // DuckDB only accepts the raw `.duckdb_extension` there — a `.gz` sitting in
  // the directory makes the glob match and the LOAD fail.
  // Community extensions live in their own subdirectory. The wrapper has to pass
  // `-unsigned` for those and must not for the signed core ones, so the
  // distinction has to be visible on disk.
  const dir = ext.community
    ? join(duckdbExtDir, "community", `v${ext.version}`, extPlatform)
    : join(duckdbExtDir, `v${ext.version}`, extPlatform);
  await mkdir(dir, { recursive: true });
  const destination = join(dir, `${ext.name}.duckdb_extension`);
  // zlib rather than the `gunzip` binary: it is a Node built-in, so the build
  // works on Windows (which has no gunzip) and cannot fail because a tool is
  // missing from the machine running it.
  const inflated = gunzipSync(await readFile(archive));
  if (!inflated.length) {
    throw new Error(`fetch-tools: failed to decompress ${asset}`);
  }
  await writeFile(destination, inflated);
  console.log(`fetch-tools: ${label} ${ext.version} (${extPlatform}) -> ${destination}`);
}
