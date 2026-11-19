import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Builds an AES-256 encrypted DMG straight from the packaged .app.
 *
 * This protects the file at rest and in transit (the recipient types the
 * password to mount it). It does not make the installed app's JavaScript
 * unreadable — see docs/distribution.md for what each layer actually buys.
 */
const root = resolve(import.meta.dirname, "..");
const password = process.env.DMG_PASSWORD;
if (!password) {
  console.error("DMG_PASSWORD is required, e.g. DMG_PASSWORD=… pnpm dist:encrypted");
  process.exit(1);
}
const app = resolve(root, "release", "mac-arm64", "Pi Workbench.app");
if (!existsSync(app)) {
  console.error(`Missing ${app}. Run \`pnpm dist\` first.`);
  process.exit(1);
}
const out = resolve(root, "release", "Pi Workbench-encrypted.dmg");
const result = spawnSync(
  "hdiutil",
  [
    "create",
    "-volname",
    "Pi Workbench",
    "-srcfolder",
    app,
    "-fs",
    "APFS",
    "-format",
    "UDZO",
    "-encryption",
    "AES-256",
    "-stdinpass",
    "-ov",
    out,
  ],
  { input: `${password}\n`, stdio: ["pipe", "inherit", "inherit"] },
);
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(`Encrypted DMG: ${out}`);
