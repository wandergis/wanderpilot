import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { DOCS_PATH, patchManifestLimits } from "./manifest-limits-doc";

/**
 * Fails when `docs/plugin-api.md` no longer matches the manifest limits.
 *
 * Runs as part of `pnpm lint`: the table is generated, so a diff means someone
 * changed a cap (or added a contribution) without regenerating the contract.
 */
const root = resolve(import.meta.dirname, "..");
const path = resolve(root, DOCS_PATH);
const source = await readFile(path, "utf8");
const patched = patchManifestLimits(source);
if (!patched) {
  console.error(`[check-docs] ${DOCS_PATH} lost the generated manifest-limits markers.`);
  process.exit(1);
}
if (patched !== source) {
  console.error(`[check-docs] ${DOCS_PATH} is out of date with packages/plugin-api/src/manifest-limits.ts.`);
  console.error("[check-docs] run `pnpm docs:manifest` and commit the result.");
  process.exit(1);
}
console.log("manifest limits in sync");
/**
 * Every `WANDERPILOT_*` variable used in code must be documented.
 *
 * They were scattered across a dozen files with no single list, so a variable
 * added to unblock a test (a quit-confirmation bypass, a shorter dialog timeout)
 * was invisible to everyone who did not read that diff. `docs/environment.md` is
 * the list; this keeps it honest in both directions, since a documented name that
 * no longer exists is just as misleading.
 */
const envDoc = resolve(root, "docs", "environment.md");
const envSource = await readFile(envDoc, "utf8");
const documented = new Set(envSource.match(/WANDERPILOT_[A-Z0-9_]+/g) ?? []);

const CODE_GLOBS = ["apps/desktop/src", "packages", "scripts"];
const used = new Set<string>();
for (const dir of CODE_GLOBS) {
  for await (const file of walk(resolve(root, dir))) {
    if (!/\.(?:ts|tsx|mjs|js)$/.test(file)) continue;
    if (/(?:node_modules|\/out\/|\/build\/|\.workbench)/.test(file)) continue;
    const text = await readFile(file, "utf8");
    for (const name of text.match(/WANDERPILOT_[A-Z0-9_]+/g) ?? []) used.add(name);
  }
}

const undocumented = [...used].filter((name) => !documented.has(name)).sort();
const stale = [...documented].filter((name) => !used.has(name)).sort();

if (undocumented.length > 0) {
  console.error(`\n[check-docs] undocumented environment variable(s): ${undocumented.join(", ")}`);
  console.error("[check-docs] add them to docs/environment.md.");
  process.exit(1);
}
if (stale.length > 0) {
  console.error(`\n[check-docs] docs/environment.md lists variables nothing reads: ${stale.join(", ")}`);
  console.error("[check-docs] remove them, or fix the typo.");
  process.exit(1);
}
console.log(`env vars documented: ${used.size}`);

async function* walk(dir: string): AsyncGenerator<string> {
  const { readdir } = await import("node:fs/promises");
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "out" || entry.name === "build") continue;
      yield* walk(full);
    } else {
      yield full;
    }
  }
}
