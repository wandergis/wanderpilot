import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const result = spawnSync(
  "pnpm",
  [
    "exec",
    "electron-builder",
    "--mac",
    "--publish",
    "never",
    `-c.electronDist=${resolve(root, "node_modules", "electron", "dist")}`,
  ],
  { cwd: root, stdio: "inherit", env: process.env },
);
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(`Distributables: ${resolve(root, "release")}`);
