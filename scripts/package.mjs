/**
 * Builds an unpacked app for the platform you are on.
 *
 * Cross-compiling Electron apps mostly does not work: `node-pty` and the other
 * native modules in `asarUnpack` are built for the host, and electron-builder
 * cannot recompile them for another OS from here. So each platform's artifact is
 * produced on that platform — locally, or by the release workflow's matrix.
 *
 * Override with WANDERPILOT_TARGET=mac|win|linux when you are on the right host
 * and want to be explicit, or to build both mac architectures.
 */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

/** Which platform flag to hand electron-builder, defaulting to the host. */
function targetFlag() {
  const explicit = process.env.WANDERPILOT_TARGET?.trim().toLowerCase();
  if (explicit === "mac" || explicit === "win" || explicit === "linux") return `--${explicit}`;
  if (process.platform === "darwin") return "--mac";
  if (process.platform === "win32") return "--win";
  return "--linux";
}

/**
 * Which architecture this build is for.
 *
 * Defaults to the host. Worth printing because the release workflow builds arm64
 * while an Intel Mac builds x64 — the two artifacts are not interchangeable, and
 * "it crashes on my machine" usually means someone installed the other one.
 */
const targetArch = () => {
  const requested = process.env.WANDERPILOT_ARCH?.trim().toLowerCase();
  if (requested) return requested;
  return process.arch === "arm64" ? "arm64" : "x64";
};

/**
 * Where electron-builder puts the unpacked app, per platform + arch.
 *
 * The directory name follows the *target* architecture: an arm64 build lands in
 * `mac-arm64` even when produced on an Intel host. Reading `process.arch` here
 * sent a cross build looking in `mac/`, which is where the x64 app would be.
 */
function appPath(flag) {
  if (flag === "--mac") {
    const dir = targetArch() === "arm64" ? "mac-arm64" : "mac";
    return resolve(root, "release", dir, "WanderPilot.app");
  }
  if (flag === "--win") return resolve(root, "release", "win-unpacked", "WanderPilot.exe");
  return resolve(root, "release", "linux-unpacked", "wanderpilot");
}

const flag = targetFlag();

console.log(`Building for ${flag.slice(2)} ${targetArch()} (host: ${process.platform} ${process.arch})`);

/**
 * Stage the built plugins first.
 *
 * `extraResources` copies `.workbench/dist/plugins/builtin`, which only exists
 * after this runs. Without it electron-builder prints "file source doesn't exist"
 * and ships an app with zero plugins — the shell loads, every panel is missing,
 * and nothing says why.
 */
const staged = spawnSync("node", [resolve(root, "scripts", "stage-plugins.mjs")], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});
if (staged.status !== 0) process.exit(staged.status ?? 1);

const result = spawnSync(
  "pnpm",
  ["exec", "electron-builder", flag, "dir", "--publish", "never"],
  { cwd: root, stdio: "inherit", env: process.env },
);
if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const app = appPath(flag);
console.log(`Packaged app: ${app}`);

// State the runtime explicitly. A .app that "won't open" is usually the wrong
// architecture for the machine, and that is not obvious from a path.
if (flag === "--mac") {
  const arch = targetArch();
  const runsOn = arch === "arm64" ? "Apple Silicon (M1 and later)" : "Intel Macs";
  console.log(`This build runs on: ${runsOn}. It will not launch on the other kind.`);
  if (arch !== (process.arch === "arm64" ? "arm64" : "x64")) {
    console.log(
      `Note: built for ${arch} on a ${process.arch} host — you cannot run it locally to test.`,
    );
  }
}

/**
 * Verify the native modules inside the bundle.
 *
 * electron-builder recompiles them during packaging, but a failure there is a
 * warning: the .app is still produced and only dies at launch with a dlopen
 * error. Catch it here, where the build is already over and the answer is cheap.
 */
if (flag === "--mac") {
  const arch = process.env.WANDERPILOT_ARCH?.trim() || (process.arch === "arm64" ? "arm64" : "x64");
  const check = spawnSync("node", [resolve(root, "scripts", "check-native-arch.mjs"), app, arch], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });
  if (check.status !== 0) {
    console.error("\nPackaging produced an app that would not start. See above.");
    process.exit(check.status ?? 1);
  }
}