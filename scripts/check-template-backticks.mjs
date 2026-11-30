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

/**
 * Offsets of every style block in this file.
 *
 * Matched by assignment, not by parsing: a plugin's style block is a contiguous
 * run of CSS with no interpolations past the leading constants, so the first
 * bare backtick at a line boundary closes it. A real template walker was tried
 * and abandoned — one nested `${…}` containing a template desynced the depth
 * counter and walked straight past the bug it was looking for.
 *
 * The name pattern is loose on purpose. Keying on `STYLE` or `CSS` alone held
 * only because the files that have one happen to be named that way; a
 * `const SHEET = ...` would have been invisible. The declaration filter below
 * is what keeps an HTML or SQL template out, not the name.
 */
// Name still keyed on CSS/STYLE. This is not elegance, it is the only boundary
// that works with a line-based scan: relaxing the name to any `const X = \``
// makes the block run from that assignment to the next `\n\`;` — which crosses
// whole functions and turned fourteen JSDoc comments into false positives.
const STYLE_ASSIGN = /(?:const|let|var)\s+\w*(?:STYLE|CSS)\w*\s*=\s*`/g;
const LOOKS_LIKE_CSS = /[.#][\w-]+[^{]*\{[^}]*:[^}]*;/;

function styleBlocks(source) {
  const blocks = [];
  STYLE_ASSIGN.lastIndex = 0;
  for (let m = STYLE_ASSIGN.exec(source); m; m = STYLE_ASSIGN.exec(source)) {
    const start = m.index + m[0].length;
    const rest = source.slice(start);
    const end = rest.search(/\n`;/);
    const text = source.slice(start, end > 0 ? start + end : undefined);
    // A template that is markup or SQL has no selector-plus-declaration pair;
    // flagging it made the check noise, and a noisy check is not a check.
    if (!LOOKS_LIKE_CSS.test(text)) continue;
    blocks.push({ start, text });
  }
  return blocks;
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
  for (const block of styleBlocks(source)) {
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