import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const electronDir = join(root, "node_modules", "electron");
const electronVersion = JSON.parse(
  readFileSync(join(electronDir, "package.json"), "utf8"),
).version;

/**
 * macOS takes the application-menu title from the running bundle's
 * CFBundleName, so dev mode shows "Electron" no matter what
 * Menu.setApplicationMenu receives. A clonefile copy of the Electron bundle
 * with a patched Info.plist gives the dev window the product name while
 * keeping the installed Electron untouched.
 */
function ensureRuntime() {
  const runtimeRoot = join(root, ".workbench", "runtime");
  const appPath = join(runtimeRoot, "Pi Workbench.app");
  const stampPath = join(runtimeRoot, "stamp.json");
  const infoPath = join(appPath, "Contents", "Info.plist");
  const stamp = existsSync(stampPath)
    ? JSON.parse(readFileSync(stampPath, "utf8"))
    : undefined;

  if (!existsSync(appPath) || stamp?.electronVersion !== electronVersion) {
    mkdirSync(runtimeRoot, { recursive: true });
    rmSync(appPath, { recursive: true, force: true });
    console.log(`[dev] preparing Pi Workbench dev runtime (Electron ${electronVersion})`);
    const copied = spawnSync(
      "cp",
      ["-cR", join(electronDir, "dist", "Electron.app"), appPath],
      { stdio: "inherit" },
    );
    if (copied.status !== 0) {
      spawnSync("cp", ["-R", join(electronDir, "dist", "Electron.app"), appPath], {
        stdio: "inherit",
      });
    }
    for (const key of ["CFBundleName", "CFBundleDisplayName"]) {
      spawnSync("/usr/libexec/PlistBuddy", ["-c", `Set :${key} "Pi Workbench"`, infoPath], {
        stdio: "inherit",
      });
    }
    const signed = spawnSync("codesign", ["--force", "--deep", "--sign", "-", appPath], {
      stdio: "inherit",
    });
    if (signed.status !== 0) {
      console.error("[dev] ad-hoc signing failed; falling back to the stock Electron bundle");
      rmSync(appPath, { recursive: true, force: true });
      return undefined;
    }
    writeFileSync(stampPath, JSON.stringify({ electronVersion }, null, 2));
  }

  const executable = join(appPath, "Contents", "MacOS", "Electron");
  return existsSync(executable) ? executable : undefined;
}

const electronExecPath = process.platform === "darwin" ? ensureRuntime() : undefined;
const child = spawn("pnpm", ["--filter", "@pi-workbench/desktop", "dev"], {
  cwd: root,
  stdio: "inherit",
  env: electronExecPath ? { ...process.env, ELECTRON_EXEC_PATH: electronExecPath } : process.env,
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
