#!/usr/bin/env node
/**
 * Checks that release notes follow docs/releases/README.md.
 *
 * The shape drifted because nothing enforced it: 0.7.0 read like a changelog
 * (sections named after modules), 0.7.1 read like a post-mortem (sections named
 * after symptoms), and neither rule existed anywhere except in my head. A
 * convention that lives in a README nobody opens at 6pm is not a convention.
 *
 * Only the mechanical parts are checked — heading shape, the one-sentence
 * summary, the banned headings. Whether the prose actually explains the bug is
 * not something a script can decide, and pretending otherwise would produce
 * notes that pass the check and still say nothing.
 *
 *   node scripts/check-release-notes.mjs            # all versions
 *   node scripts/check-release-notes.mjs docs/releases/v0.7.2.md
 */
import { existsSync, globSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";

const root = process.cwd();

/**
 * A heading is a noun when it is a short bare phrase with no clause separator.
 *
 * Two earlier attempts failed in opposite directions. A blacklist of module names
 * caught none of 0.7.0's headings — there is no finite list of module names. A
 * verb list then flagged `引导把已配置的人当成新用户` and `打包可复现`, which are
 * perfectly good headings, because no enumerable set of Chinese verbs exists
 * either.
 *
 * Length plus punctuation is a cruder test that gets the distinction right on
 * every heading in this repo: `插件市场`, `界面细节`, `开发` are three or four
 * characters and say nothing about what happened. The cost is one false positive
 * — `打包可复现` is five characters and is a real statement — and that is the
 * direction to err on, since a wrong flag is visible and easy to fix while a
 * missed one silently lets the next changelog through.
 */
const SHORT_CJK_NOUN = /^[\u4e00-\u9fa5A-Za-z0-9 .()（）]+$/;
const MAX_NOUN_LENGTH = 5;

/** Version numbers as headings: the title already carries it. */
const VERSION_HEADING = /^v?\d+\.\d+\.\d+/;

const problems = [];
const report = (file, line, message) => problems.push({ file: relative(root, file), line, message });

function check(file) {
  const source = readFileSync(file, "utf8");
  const lines = source.split("\n");

  // 1. Title: `# vX.Y.Z`, matching the filename.
  const title = lines.find((l) => l.startsWith("# "));
  if (!title) {
    report(file, 1, "no `# vX.Y.Z` title");
    return;
  }
  const tag = title.slice(2).trim();
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) {
    report(file, 1, `title must be \`# vX.Y.Z\`, got \`${tag}\``);
  }
  const expected = tag + ".md";
  if (!file.endsWith(expected)) {
    report(file, 1, `title says ${tag} but the file is ${relative(root, file)}`);
  }

  // 2. A summary before the first `##`: one sentence, no list.
  const firstH2 = lines.findIndex((l) => l.startsWith("## "));
  if (firstH2 < 0) {
    report(file, 1, "no `##` sections");
    return;
  }
  const summary = lines
    .slice(lines.indexOf(title) + 1, firstH2)
    .filter((l) => l.trim())
    .join(" ")
    .trim();
  if (!summary) {
    report(file, firstH2, "no summary between the title and the first section");
  } else {
    if (/^[-*]\s/m.test(summary)) {
      report(file, firstH2, "summary must be prose, not a bullet list");
    }
    if (summary.length > 200) {
      report(file, firstH2, `summary is ${summary.length} chars — one sentence, not a paragraph`);
    }
  }

  // 3. Headings name a behaviour.
  lines.forEach((line, index) => {
    if (!line.startsWith("## ") && !line.startsWith("### ")) return;
    const name = line.replace(/^#{2,3}\s+/, "").trim();
    // `## 其他` is the one heading allowed to be a bare noun.
    const cjk = (name.match(/[\u4e00-\u9fa5]/g) ?? []).length;
    const bare = !/[，,：:]/.test(name);
    if (
      !/^(其他|Other)$/.test(name) &&
      SHORT_CJK_NOUN.test(name) &&
      bare &&
      cjk > 0 &&
      cjk <= MAX_NOUN_LENGTH
    ) {
      report(file, index + 1, `\`${name}\` names a thing, not what changed about it`);
    }
    if (VERSION_HEADING.test(name)) {
      report(file, index + 1, `\`${name}\` numbers the release — the title already does`);
    }
    if (name.length > 40) {
      report(file, index + 1, `heading is ${name.length} chars — it is a sentence, not a title`);
    }
  });

  // 4. No emoji, no hype. A release note is a colleague explaining a fix.
  const hype = /[🎉🚀✨🔥💥👋]/u;
  lines.forEach((line, index) => {
    if (hype.test(line)) report(file, index + 1, "no emoji in release notes");
  });

  // 5. A `## 其他` section holds one-liners only. If an item needs a paragraph,
  //    it needed a section.
  const otherAt = lines.findIndex((l) => /^## (其他|Other)$/.test(l));
  if (otherAt >= 0) {
    let bullets = 0;
    for (let i = otherAt + 1; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith("## ")) break;
      if (!line.trim()) continue;
      if (/^[-*]\s/.test(line)) bullets += 1;
      else if (!/^\s+\S/.test(line)) {
        report(file, i + 1, "`## 其他` takes one-line bullets; give anything longer its own section");
      }
    }
    if (bullets === 0) report(file, otherAt + 1, "`## 其他` has no bullets");
  }
}

/**
 * Notes written before the convention existed.
 *
 * Rewriting a published release's notes would misrepresent what shipped — the
 * text is the record, and a fix that landed afterwards was not in that build.
 * New versions are checked; these two are left as they were written.
 */
const GRANDFATHERED = new Set(["v0.7.0.md", "v0.7.1.md"]);

const targets = process.argv[2]
  ? [resolve(root, process.argv[2])]
  : globSync("docs/releases/v*.md", { cwd: root })
      .filter((file) => !GRANDFATHERED.has(file.split("/").pop()))
      .sort()
      .map((f) => resolve(root, f));

for (const file of targets) {
  if (!existsSync(file)) {
    console.error(`no such file: ${file}`);
    process.exit(1);
  }
  check(file);
}

if (problems.length === 0) {
  console.log(`release notes ok: ${targets.length} file(s) checked`);
  process.exit(0);
}

for (const { file, line, message } of problems) {
  console.error(`${file}:${line}: ${message}`);
}
console.error(`\n${problems.length} problem(s). See docs/releases/README.md.`);
process.exit(1);