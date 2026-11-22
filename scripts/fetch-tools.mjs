import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { chmod, copyFile, cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/**
 * Builds the self-contained runtime payload: the commands Pi, the terminal and
 * local MCP servers shell out to. Everything is pinned by SHA-256 so a build
 * either ships the expected bytes or fails.
 *
 *   resources/runtime/bin   ripgrep, fd, node, npm/npx, duckdb, git wrapper
 *   resources/runtime/git   embedded Git (dugite-native, git-lfs pruned)
 *   resources/runtime/lib   npm, required by npx
 */
const root = resolve(import.meta.dirname, "..");
const runtimeDir = join(root, "resources", "runtime");
const binDir = join(runtimeDir, "bin");
const cacheDir = join(root, ".workbench", "cache", "tools");

const NODE_VERSION = "24.22.3";
const GIT_VERSION = "2.56.1";
const DUCKDB_VERSION = "2.0.0";

const targets = {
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
};

/**
 * The bundled tools ship inside the app, so they must match the app's target
 * architecture, not the build machine's. Reading `process.arch` here meant an
 * arm64 build produced on an Intel Mac carried x64 `rg`/`fd`/`git`/`node` inside
 * it — they would fail to exec on the machine that installs the DMG.
 */
const requestedArch = process.env.WANDERPILOT_ARCH?.trim().toLowerCase();
const arch = requestedArch === "arm64" || requestedArch === "x64" ? requestedArch : process.arch;
const target = targets[arch];
if (process.platform !== "darwin" || !target) {
  console.log(`fetch-tools: skipping unsupported platform ${process.platform}/${arch}`);
  process.exit(0);
}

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
    archive: () => `ripgrep-14.1.1-${target.rg}.tar.gz`,
    url: () => `https://github.com/BurntSushi/ripgrep/releases/download/14.1.1/ripgrep-14.1.1-${target.rg}.tar.gz`,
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
    archive: () => `fd-v10.5.2-${target.fd}.tar.gz`,
    url: () => `https://github.com/sharkdp/fd/releases/download/v10.5.2/fd-v10.5.2-${target.fd}.tar.gz`,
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
    archive: () => `node-v${NODE_VERSION}-${target.node}.tar.gz`,
    url: () => `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-${target.node}.tar.gz`,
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
    archive: () => `dugite-native-v${GIT_VERSION}-238326e-${target.git}.tar.gz`,
    url: () =>
      `https://github.com/desktop/dugite-native/releases/download/v${GIT_VERSION}/dugite-native-v${GIT_VERSION}-238326e-${target.git}.tar.gz`,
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
    archive: () => `duckdb-cli-${target.duckdb}.tar.gz`,
    url: () =>
      `https://github.com/duckdb/duckdb/releases/download/v${DUCKDB_VERSION}/duckdb-cli-${target.duckdb}.tar.gz`,
    sha256: {
      "osx-arm64": "188a36fe8883ef52e69165a0cbb6031ef679c8e6c448a1ce22951964149b7f96",
      "osx-amd64": "fbc7013ba09d117396dabf16783281c2add47fc01cdac4855464a03526dc96ee",
    },
    install: (extractDir) => installBinary(extractDir, "duckdb"),
  },
];

await mkdir(binDir, { recursive: true });
await mkdir(cacheDir, { recursive: true });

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
  // Mach-O only. The platform guard above already restricts this script to
  // darwin, but a future Linux target must not inherit `strip` semantics that
  // differ (GNU strip has no -x, and would break the ELF).
  if (process.platform !== "darwin") return;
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

async function extractArchive(archive, destination) {
  await rm(destination, { recursive: true, force: true });
  await mkdir(destination, { recursive: true });
  const result = spawnSync("tar", ["xzf", archive, "-C", destination], { stdio: "inherit" });
  if (result.status !== 0) throw new Error(`fetch-tools: failed to extract ${archive}`);
}

async function installBinary(extractDir, binary) {
  const source = findBinary(extractDir, binary);
  if (!source) throw new Error(`fetch-tools: ${binary} missing from archive`);
  const destination = join(binDir, binary);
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
  const destination = join(binDir, "node");
  await copyFile(join(source, "bin", "node"), destination);
  await chmod(destination, 0o755);
  stripSymbols(destination);
  for (const shim of ["npm", "npx"]) {
    await cp(join(source, "bin", shim), join(binDir, shim), {
      recursive: false,
      verbatimSymlinks: true,
    });
  }
  const npmSource = join(source, "lib", "node_modules", "npm");
  const npmDestination = join(runtimeDir, "lib", "node_modules", "npm");
  await rm(npmDestination, { recursive: true, force: true });
  await mkdir(join(runtimeDir, "lib", "node_modules"), { recursive: true });
  await cp(npmSource, npmDestination, { recursive: true });
  return destination;
}

async function installGit(extractDir) {
  const destination = join(runtimeDir, "git");
  await rm(destination, { recursive: true, force: true });
  await cp(extractDir, destination, { recursive: true, dereference: false });
  await pruneGitLfs(join(destination, "libexec", "git-core"));
  const wrapper = join(binDir, "git");
  await writeFile(
    wrapper,
    [
      "#!/bin/sh",
      'root="$(cd "$(dirname "$0")/.." && pwd)"',
      'export GIT_EXEC_PATH="$root/git/libexec/git-core"',
      'export GIT_CONFIG_SYSTEM="$root/git/etc/gitconfig"',
      'export GIT_TEMPLATE_DIR="$root/git/share/git-core/templates"',
      'exec "$root/git/bin/git" "$@"',
      "",
    ].join("\n"),
  );
  await chmod(wrapper, 0o755);
  return wrapper;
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
    if (isDotnet || entry.name === "git-lfs" || GIT_LFS_LOCALES.has(entry.name)) {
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
