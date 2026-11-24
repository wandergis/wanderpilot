/**
 * Builds installers for the host platform.
 *
 * Run on each platform (the release workflow does this with a matrix): the
 * uninstallable bits are native modules, which cannot be cross-compiled from a
 * Mac to Windows or Linux.
 *
 * macOS is deliberately unsigned — `mac.identity: null` in package.json. The
 * artifacts are ad-hoc signed by electron-builder, which is enough for the app to
 * launch (after the user clears quarantine once) but not enough for Squirrel to
 * self-update. See `apps/desktop/src/main/updates.ts`.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

function targetFlag() {
  const explicit = process.env.WANDERPILOT_TARGET?.trim().toLowerCase();
  if (explicit === "mac" || explicit === "win" || explicit === "linux") return `--${explicit}`;
  if (process.platform === "darwin") return "--mac";
  if (process.platform === "win32") return "--win";
  return "--linux";
}

const flag = targetFlag();

/** Same reasoning as scripts/package.mjs: name the architecture, it is not obvious. */
const targetArch = () => {
  const requested = process.env.WANDERPILOT_ARCH?.trim().toLowerCase();
  if (requested) return requested;
  return process.arch === "arm64" ? "arm64" : "x64";
};

console.log(`Building installers for ${flag.slice(2)} ${targetArch()} (host: ${process.platform} ${process.arch})`);

/**
 * Stage only if nothing is staged yet.
 *
 * `pnpm dist` runs stage-plugins, then obfuscate, then this file. Staging again
 * here re-copied the original plugin bundles over the obfuscated ones: the app
 * shipped readable source while the log claimed 269 files had been obfuscated.
 * A direct `node scripts/dist.mjs` (no obfuscate step) still needs the staging,
 * hence the existence check rather than dropping it.
 */
const stagedPlugins = resolve(root, ".workbench", "dist", "plugins", "builtin");
if (!existsSync(stagedPlugins)) {
  const staged = spawnSync("node", [resolve(root, "scripts", "stage-plugins.mjs")], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });
  if (staged.status !== 0) process.exit(staged.status ?? 1);
}

/**
 * `electronDist` points at the Electron build that `pnpm install` downloaded, and
 * that one matches the host architecture. Reusing it for a different target
 * silently packs an x64 Electron into an arm64 bundle — the app then dies on
 * launch with no useful message. So it is only safe when target === host; for a
 * cross build electron-builder has to fetch the matching Electron itself.
 */
const hostArch = process.arch === "arm64" ? "arm64" : "x64";
const crossBuild = targetArch() !== hostArch;

// electron-builder defaults to the host architecture. Without an explicit flag it
// packs an x64 app on an Intel host and every log line still reads arm64,
// because nothing upstream told it otherwise.
const args = ["exec", "electron-builder", flag, `--${targetArch()}`, "--publish", "never"];
const localElectron = resolve(root, "node_modules", "electron", "dist");
if (crossBuild) {
  console.log(`Cross build (${hostArch} -> ${targetArch()}): letting electron-builder download Electron.`);
} else if (!existsSync(localElectron)) {
  // Electron no longer installs itself on `pnpm install`; the runtime arrives
  // the first time something requires it. A clean CI checkout therefore has no
  // `dist/`, and passing a missing path makes electron-builder abort before it
  // can fall back. Letting it download is slower but always correct.
  console.log(`No local Electron at ${localElectron}; letting electron-builder download it.`);
} else {
  args.push(`-c.electronDist=${localElectron}`);
}

const result = spawnSync("pnpm", args, { cwd: root, stdio: "inherit", env: process.env });
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(`Distributables: ${resolve(root, "release")}`);

/**
 * Report the architecture the bundle actually contains, not the one that was
 * requested. Those two diverged once already: electron-builder ignored the
 * environment variable, packed x64, and this line still claimed Apple Silicon —
 * which is worse than saying nothing.
 */
if (flag === "--mac") {
  const dir = targetArch() === "arm64" ? "mac-arm64" : "mac";
  const appDir = resolve(root, "release", dir, "WanderPilot.app");
  const binary = resolve(appDir, "Contents", "MacOS", "WanderPilot");
  let actual;
  try {
    actual = /arm64/.test(execFileSync("lipo", ["-info", binary], { encoding: "utf8" }).toString())
      ? "arm64"
      : "x64";
  } catch {
    actual = undefined;
  }
  if (!actual) {
    console.log("Could not read the packaged binary's architecture.");
  } else {
    const wanted = targetArch();
    const runsOn = actual === "arm64" ? "Apple Silicon" : "Intel Macs";
    console.log(`Runs on: ${runsOn}. Recipients on the other architecture will get "can't be opened".`);
    if (actual !== wanted) {
      console.error(`ERROR: asked for ${wanted} but the bundle is ${actual}.`);
      process.exit(1);
    }
  }

  // The main binary above is only half the story. Native modules live unpacked
  // in app.asar.unpacked and are loaded at runtime, so a bundle whose launcher is
  // arm64 can still be full of x64 `.node` files. That shipped once: keyring,
  // ffi-rs and node-pty were all x86_64 inside the arm64 build, and the first two
  // only surfaced as "Cannot find native binding" once someone actually used
  // them on Apple Silicon.
  //
  // This check existed but lived in scripts/package.mjs, which the release path
  // never runs — it calls `pnpm dist`, which ends here. Moving it to the script
  // that actually packages is the fix; a check nobody invokes is decoration.
  const archCheck = spawnSync(
    "node",
    [resolve(root, "scripts", "check-native-arch.mjs"), appDir, targetArch()],
    { cwd: root, stdio: "inherit", env: process.env },
  );
  if (archCheck.status !== 0) {
    console.error("\nPackaging produced an app that would not start. See above.");
    process.exit(archCheck.status ?? 1);
  }
}
