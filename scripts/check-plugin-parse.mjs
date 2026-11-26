#!/usr/bin/env node
/**
 * Runs `node --check` over every plugin source file.
 *
 * Narrow, but not redundant: oxlint only runs over `src` directories, so
 * `plugins/builtin/**` was never parsed by anything until the app loaded it. A
 * backtick in a comment inside a template literal is a module-level syntax error
 * (it ends the template early), and this catches it before it reaches a runtime
 * failure in another process.
 *
 * It cannot catch the same mistake *inside* an injected script — there the
 * backtick is legal JS and only the built string is wrong. That one is caught by
 * running the flow scripts, which is what `pnpm check:annotate` is for.
 */
import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";

const ROOTS = ["plugins/builtin", "plugins"];
const SKIP = /(^|\/)(build|node_modules|dist)\//;

const collect = async (root, out = []) => {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (SKIP.test(`${path}/`)) continue;
    if (entry.isDirectory()) await collect(path, out);
    else if (entry.name.endsWith(".mjs")) out.push(path);
  }
  return out;
};

const files = [];
for (const root of ROOTS) await collect(root, files);

const failures = [];
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (result.status !== 0) {
    const message = (result.stderr ?? "")
      .split("\n")
      .filter((line) => /Error|^\s+\^/.test(line))
      .slice(0, 2)
      .join(" ")
      .trim();
    const line = /:(\d+)\n/.exec(result.stderr ?? "")?.[1] ?? "?";
    failures.push(`${relative(process.cwd(), file)}:${line} — ${message || "does not parse"}`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.log(`  \u2717 ${failure}`);
  console.log(`\nplugin parse: ${failures.length} problem(s) in ${files.length} file(s)`);
  process.exit(1);
}
console.log(`plugin parse ok: ${files.length} file(s)`);
