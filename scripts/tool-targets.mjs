/**
 * Which build of each bundled tool to download, and how it is laid out once
 * unpacked — for every platform, not just the one we happen to build on.
 *
 * `fetch-tools.mjs` used to answer these questions inline with `process.platform`
 * checks and a `targets` table that only had darwin entries, so the Windows
 * branches could not exist, let alone be tested. Everything platform-dependent
 * lives here as data plus pure functions so a Mac can exercise the Windows paths
 * in a unit test — the only way they ever get run without a Windows machine.
 *
 * Keeping it out of fetch-tools.mjs also means importing this file does not
 * download, write or strip anything.
 */

/**
 * The release asset naming for each tool, keyed by platform then arch.
 *
 * Every entry below was checked with a real request against the pinned version,
 * not copied from a naming convention — two of them do not follow one:
 *
 *   ripgrep 14.1.1 publishes **no Windows arm64 build**. `aarch64-pc-windows-msvc`
 *   and `aarch64-pc-windows-gnu` both 404. So `rg: null` is the truth, not an
 *   omission: arm64 Windows cannot be assembled from these releases.
 *
 *   duckdb spells the arch `amd64`/`arm64` (`windows-amd64`), while ripgrep and fd
 *   use the Rust triple (`x86_64-pc-windows-msvc`) and node uses `win-x64`.
 *
 * `null` means "this release does not exist" and is reported as such; `undefined`
 * would mean "we forgot to fill it in" and must stay a build error.
 */
export const TARGETS = {
  darwin: {
    arm64: {
      rg: "aarch64-apple-darwin",
      fd: "aarch64-apple-darwin",
      node: "darwin-arm64",
      git: "macOS-arm64",
      duckdb: "osx-arm64",
    },
    x64: {
      rg: "x86_64-apple-darwin",
      fd: "x86_64-apple-darwin",
      node: "darwin-x64",
      git: "macOS-x64",
      duckdb: "osx-amd64",
    },
  },
  win32: {
    x64: {
      rg: "x86_64-pc-windows-msvc",
      fd: "x86_64-pc-windows-msvc",
      node: "win-x64",
      git: "Windows-x64",
      duckdb: "windows-amd64",
    },
    arm64: {
      // ripgrep has no arm64 Windows release at 14.1.1 — see above.
      rg: null,
      fd: "aarch64-pc-windows-msvc",
      node: "win-arm64",
      git: "Windows-arm64",
      duckdb: "windows-arm64",
    },
  },
  linux: {
    // dugite names its Linux builds after the distro (`Ubuntu-x64`), not the
    // kernel — `Linux-x64` 404s while `Ubuntu-x64` is a 200. Both arches exist.
    //
    // ripgrep and fd prefer musl: statically linked, so the binary does not care
    // which glibc the user's distro ships. That matters more for a bundled tool
    // than for anything else here — a glibc-linked `rg` fails on an older Ubuntu
    // than the one it was built on, with no useful error.
    //
    // ripgrep has no arm64 musl build (404 at 14.1.1), so arm64 falls back to
    // gnu; fd publishes both and stays on musl. The asymmetry is upstream's.
    x64: {
      rg: "x86_64-unknown-linux-musl",
      fd: "x86_64-unknown-linux-musl",
      node: "linux-x64",
      git: "Ubuntu-x64",
      duckdb: "linux-amd64",
    },
    arm64: {
      rg: "aarch64-unknown-linux-gnu",
      fd: "aarch64-unknown-linux-musl",
      node: "linux-arm64",
      git: "Ubuntu-arm64",
      duckdb: "linux-arm64",
    },
  },
};

/**
 * The archive format for a platform.
 *
 * Windows releases are `.zip` everywhere (ripgrep, fd, node, duckdb), while
 * darwin and linux publish `.tar.gz`. `tar xzf` cannot read a zip, so the format
 * has to be known before extraction rather than guessed from the filename.
 */
export function archiveFormat(platform) {
  return platform === "win32" ? "zip" : "tar.gz";
}

/**
 * The archive format for one tool, which is not always the platform default.
 *
 * dugite-native ships `tar.gz` on **every** platform including Windows (the
 * `.zip` spelling 404s), while ripgrep, fd, node and duckdb switch to `.zip` on
 * Windows. Assuming the platform default per-tool would have produced a URL that
 * 404s for git only — the kind of thing a per-platform test would not catch.
 */
export function toolArchiveFormat(platform, tool) {
  if (tool === "git") return "tar.gz";
  return archiveFormat(platform);
}

/** The extension a downloaded archive carries, including the dot. */
export function archiveExtension(platform) {
  return archiveFormat(platform) === "zip" ? ".zip" : ".tar.gz";
}

/** The suffix an executable carries on this platform — `rg` vs `rg.exe`. */
export function exeSuffix(platform) {
  return platform === "win32" ? ".exe" : "";
}

/**
 * Where the binary sits inside the unpacked archive, relative to the archive's
 * single top-level directory.
 *
 * Node is the one that differs structurally rather than just by suffix:
 *
 *   darwin  node-v24.22.3-darwin-arm64/bin/node
 *   win32   node-v24.22.3-win-x64/node.exe        ← no bin/, at the root
 */
export function binaryPathInArchive(platform, key) {
  const suffix = exeSuffix(platform);
  if (key === "node") {
    return platform === "win32" ? `node${suffix}` : `bin/node${suffix}`;
  }
  if (key === "duckdb") return `duckdb${suffix}`;
  if (key === "git") return platform === "win32" ? "cmd/git.exe" : "bin/git";
  return `${key}${suffix}`;
}

/**
 * The npm layout after unpacking node.
 *
 * npm is not one file. On darwin it is `bin/npm` (a symlink to a JS entry point)
 * plus `lib/node_modules/npm`; Windows has no symlinks in the archive and puts
 * npm's own `node_modules` beside `node.exe`, with `.cmd` shims instead.
 *
 * Returns the pieces to copy, or null when the platform has no npm payload.
 */
export function npmLayout(platform) {
  if (platform === "win32") {
    return {
      shims: ["npm.cmd", "npx.cmd"],
      nodeModules: "node_modules",
      // node.exe invokes npm-cli.js directly, so the JS entry point must be
      // present at the same relative path its shim expects.
      cliEntry: "node_modules/npm/bin",
    };
  }
  return {
    shims: ["npm", "npx"],
    nodeModules: "lib/node_modules",
    cliEntry: "lib/node_modules/npm/bin",
  };
}

/**
 * Where the pieces of the embedded Git live inside `resources/runtime/git`.
 *
 * dugite ships two different trees under one name:
 *
 *   darwin   bin/git            libexec/git-core        etc/gitconfig
 *   win32    cmd/git.exe        ucrt64/libexec/git-core ucrt64/etc/gitconfig
 *            (cmd/ holds the wrappers; the real tree is ucrt64/)
 *
 * On Windows the `cmd/` entry points already resolve their own paths, so no
 * shell wrapper is needed — only `GIT_*` variables, which the app sets. On darwin
 * the wrapper exists because dugite's `bin/git` looks for its tree relative to
 * the process, which breaks once the directory is moved into the app bundle.
 */
export function gitLayout(platform) {
  if (platform === "win32") {
    return {
      // Relative to resources/runtime/git
      execPath: "ucrt64/libexec/git-core",
      configSystem: "ucrt64/etc/gitconfig",
      templateDir: "ucrt64/share/git-core/templates",
      binary: "cmd/git.exe",
      needsWrapper: false,
    };
  }
  // darwin and the Linux build (dugite calls it `Ubuntu-`) share one tree shape.
  // Linux differs only in that the tarball has no top-level folder — `./bin/git`
  // rather than `dugite-native-…/bin/git`. findBinary() recurses, so it does not
  // care; gitLayout describes the path *inside* the built directory, which is the
  // same either way.
  return {
    execPath: "libexec/git-core",
    configSystem: "etc/gitconfig",
    templateDir: "share/git-core/templates",
    binary: "bin/git",
    needsWrapper: true,
  };
}

/**
 * Which kind of wrapper the DuckDB command needs, if any.
 *
 * The shipped `duckdb` is a wrapper that pre-loads the bundled extensions and then
 * runs the real binary under a different name (`duckdb-bin`), so `duckdb` itself
 * stays the friendly command. Extensions are not optional — without them a
 * `s3://` or GeoParquet query fails — and the wrapper is the only thing that loads
 * them, so every platform needs one.
 *
 * Windows has no `/bin/sh`, so it gets a `.cmd` batch file instead of a POSIX
 * shell script. Leaving it out (as an earlier version did) shipped a Windows
 * build where `duckdb` ran but no extension was ever loaded.
 *
 *   darwin/linux  bin/duckdb      sh script        execs bin/duckdb-bin
 *   win32         bin/duckdb.cmd  batch file       execs bin\duckdb-bin.exe
 *
 * `.cmd` rather than an extensionless file because Windows resolves executables
 * by PATHEXT: a bare `duckdb` cannot be launched at all, while `duckdb.cmd` is
 * found for the command name `duckdb`.
 */
export function duckdbWrapperKind(platform) {
  if (platform === "win32") return "cmd";
  return "sh";
}

/** Where unpacked npm lives in the runtime payload, per platform. */
export function npmTargetDir(platform) {
  return platform === "win32" ? "node_modules" : "lib/node_modules";
}

/**
 * The DuckDB extension platform string.
 *
 * DuckDB's own spelling differs from the arch key used elsewhere (`x64`, not
 * `amd64`), and each OS has its own prefix. `windows_arm64` exists for the core
 * extensions but community ones may lag — that is per-extension, not here.
 */
export function duckdbExtensionPlatform(platform, arch) {
  const os = platform === "win32" ? "windows" : platform === "darwin" ? "osx" : "linux";
  const cpu = arch === "arm64" ? "arm64" : "amd64";
  return `${os}_${cpu}`;
}

/**
 * Resolves the release target for a build.
 *
 * Returns null rather than throwing when the combination is unsupported, so the
 * caller can print one line and exit 0 — a Linux dev machine should not fail a
 * build because the payload is macOS-only.
 */
export function resolveTarget(platform, arch) {
  const byArch = TARGETS[platform];
  if (!byArch) return null;
  return byArch[arch] ?? null;
}

/** Every tool that a target must name. Kept here so the check cannot drift. */
export const REQUIRED_TOOLS = ["rg", "fd", "node", "git", "duckdb"];

/**
 * Why this platform/arch cannot be built, or null when it can.
 *
 * Three distinct failures, because they need different answers:
 *
 *   no entry        we never added this platform (Linux today)
 *   missing value   the table has the entry but a tool was left out — a bug here
 *   null value      the upstream release genuinely does not exist (ripgrep arm64)
 *
 * Collapsing them into one "unsupported" line hid the difference between "we did
 * not do it" and "it cannot be done".
 */
export function unsupportedReason(platform, arch) {
  const target = resolveTarget(platform, arch);
  if (!target) return `no ${platform}/${arch} entry in tool-targets`;
  for (const tool of REQUIRED_TOOLS) {
    const value = target[tool];
    if (value === undefined) {
      return `${tool} is missing from the ${platform}/${arch} target — fill it in`;
    }
    if (value === null) {
      return `no ${platform}/${arch} release of ${tool} exists upstream`;
    }
  }
  return null;
}

/**
 * The tools a platform cannot provide, as opposed to ones nobody filled in yet.
 *
 * A Windows arm64 build is not blocked by a typo: ripgrep simply has no arm64
 * release, so that combination is unsupported until upstream ships one.
 */
export function unavailableTools(platform, arch) {
  const target = resolveTarget(platform, arch);
  if (!target) return [...REQUIRED_TOOLS];
  return REQUIRED_TOOLS.filter((tool) => target[tool] == null);
}