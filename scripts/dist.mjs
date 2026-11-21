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
import { spawnSync } from "node:child_process";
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

// Same reason as scripts/package.mjs: extraResources points at the staged copy,
// which only exists after this runs.
const staged = spawnSync("node", [resolve(root, "scripts", "stage-plugins.mjs")], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});
if (staged.status !== 0) process.exit(staged.status ?? 1);

const result = spawnSync(
  "pnpm",
  [
    "exec",
    "electron-builder",
    flag,
    "--publish",
    "never",
    `-c.electronDist=${resolve(root, "node_modules", "electron", "dist")}`,
  ],
  { cwd: root, stdio: "inherit", env: process.env },
);
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(`Distributables: ${resolve(root, "release")}`);

if (flag === "--mac") {
  const arch = targetArch();
  console.log(
    `Runs on: ${arch === "arm64" ? "Apple Silicon" : "Intel"}. Recipients on the other` +
      " architecture will get \"can't be opened\" — point them at the arm64 build in CI.",
  );
}