#!/usr/bin/env node
/**
 * Fails when a CSS comment inside a plugin's style template contains a backtick.
 *
 * Plugin UI builds its CSS as one template string:
 *
 *     const STYLE = `
 *       .foo { color: red }
 *     `;
 *
 * A backtick in a comment inside that block closes the literal early, and the
 * bundler then reports `Expected ";" but found "margin"` — pointing at the CSS,
 * not at the comment that caused it. I hit this three times in one evening and
 * twice did not even notice, because the build output was piped to /dev/null.
 *
 * Why this reads lines instead of parsing: the first version walked template
 * literals properly, and a `${…}` containing a nested template threw its depth
 * counter off badly enough to walk past the very bug it was looking for. A
 * plugin's style block is a contiguous run of CSS with no interpolations in the
 * middle, so a line scan over that block is both simpler and correct. Comments
 * outside a style block are prose and may contain backticks freely.
 *
 * Run it as part of `pnpm lint`.
 */
import { readFileSync, globSync } from "node:fs";
import { relative } from "node:path";

const root = process.cwd();
const patterns = ["plugins/builtin/*/ui/*.mjs", "plugins/builtin/*/*.mjs"];

/** Offsets of the style block in this file, or null when it has none. */
function styleBlock(source) {
  // `const STYLE = \`` — the name varies (STYLE, PAGE_CSS, EDITOR_CSS) and the
  // value may open with an interpolation, so match the assignment and the
  // opening backtick, nothing more.
  const m = /(?:const|let|var)\s+\w*(?:STYLE|CSS)\w*\s*=\s*`/.exec(source);
  if (!m) return null;
  const start = m.index + m[0].length;
  // The closing backtick is the next one that is not inside ${…}; a style block
  // has no interpolations past the leading constants, so the first bare backtick
  // at a line boundary closes it.
  const rest = source.slice(start);
  const end = rest.search(/\n`;/);
  return { start, end: end > 0 ? start + end : source.length, text: source.slice(start, end > 0 ? start + end : undefined) };
}

const problems = [];
const files = new Set();
for (const pattern of patterns) for (const file of globSync(pattern, { cwd: root })) files.add(file);

for (const file of [...files].sort()) {
  let source;
  try {
    source = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  const block = styleBlock(source);
  if (!block) continue;

  // Only `/* … *\/` comments: a `//` in CSS is not a comment and would already
  // be a different bug.
  const comments = block.text.match(/\/\*[\s\S]*?\*\//g);
  if (!comments) continue;
  for (const comment of comments) {
    if (!comment.includes("`")) continue;
    const at = block.start + block.text.indexOf(comment);
    problems.push({
      file: relative(root, file),
      line: source.slice(0, at).split("\n").length,
      text: comment,
    });
  }
}

if (problems.length === 0) {
  console.log(`template backticks ok: ${files.size} file(s) checked`);
  process.exit(0);
}

for (const problem of problems) {
  console.error(`${problem.file}:${problem.line}: backtick inside a CSS comment in a template literal`);
  console.error(`  ${problem.text.split("\n")[0].trim()}`);
  console.error("  It closes the literal early. Rewrite the comment without backticks.");
}
console.error(`\n${problems.length} problem(s).`);
process.exit(1);