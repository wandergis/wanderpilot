import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { DOCS_PATH, patchManifestLimits, renderManifestLimits } from "./manifest-limits-doc";

const root = resolve(import.meta.dirname, "..");
const path = resolve(root, DOCS_PATH);
const source = await readFile(path, "utf8");
const patched = patchManifestLimits(source);
if (!patched) {
  console.error(`${DOCS_PATH} is missing the generated manifest-limits markers.`);
  console.error(`Expected "<!-- BEGIN GENERATED: manifest-limits -->" … "<!-- END GENERATED: manifest-limits -->".`);
  process.exit(1);
}
await writeFile(path, patched, "utf8");
console.log(`updated the manifest limits table in ${DOCS_PATH}`);
console.log(renderManifestLimits().split("\n").filter((line) => line.startsWith("| `")).length, "rows");