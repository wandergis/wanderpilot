/**
 * Rebuilds `node-pty` against Electron's ABI.
 *
 * Necessary because `pnpm install` fetches the Node build of the prebuilt binary,
 * and node-pty resolves `build/Release` before `prebuilds/<platform>-<arch>`, so
 * the Node-ABI copy wins and Electron fails at startup with a NODE_MODULE_VERSION
 * mismatch.
 *
 * Written as a script rather than a shell one-liner because `${VAR:+...}` differs
 * between bash and cmd, and this has to work on all three platforms.
 *
 * Usage:
 *   pnpm rebuild:native                       # host architecture
 *   WANDERPILOT_ARCH=arm64 pnpm rebuild:native # cross-target (CI matrix)
 */
import { spawnSync } from "node:child_process";
import { arch, platform } from "node:process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

/** `x64` / `arm64` as electron-rebuild spells them. */
function targetArch() {
  const requested = process.env.WANDERPILOT_ARCH?.trim().toLowerCase();
  if (requested === "x64" || requested === "arm64" || requested === "ia32") return requested;
  return arch === "arm64" ? "arm64" : "x64";
}

/**
 * electron-rebuild is a dev dependency, so resolve its bin instead of relying on
 * it being on PATH (it is not, under pnpm's strict layout).
 */
const bin = resolve(
  root,
  "node_modules",
  ".bin",
  platform === "win32" ? "electron-rebuild.cmd" : "electron-rebuild",
);

const args = [
  "-f",
  "-w",
  "node-pty",
  "--version",
  "43.3.0",
  "--arch",
  targetArch(),
  // Force source compilation: the shipped prebuilds are for Node, not Electron.
  "--force",
];

const result = spawnSync(bin, args, { cwd: root, stdio: "inherit", env: process.env });
if (result.error) {
  console.error(`could not run electron-rebuild: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(`node-pty rebuilt for Electron 43.3.0 (${targetArch()})`);