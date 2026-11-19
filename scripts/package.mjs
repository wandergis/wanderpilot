import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const result = spawnSync(
  "pnpm",
  ["exec", "electron-builder", "--mac", "dir", "--publish", "never"],
  { cwd: root, stdio: "inherit", env: process.env },
);
if (result.status !== 0) {
  process.exit(result.status ?? 1);
}
console.log(`Packaged app: ${resolve(root, "release", "mac-arm64", "Pi Workbench.app")}`);
