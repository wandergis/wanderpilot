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