/**
 * Turns `vendor/duckdb-skills` into reference documents for the `data-analysis`
 * skill.
 *
 * Upstream ships nine Claude Code slash-command skills. We want their DuckDB
 * knowledge, not their command plumbing: the frontmatter carries
 * `argument-hint` and `allowed-tools`, the bodies talk to `$@`, and they call
 * each other as `/duckdb-skills:query`. None of that survives the move to a Pi
 * skill, and leaving it in would teach the model to invoke commands that do not
 * exist here.
 *
 * This writes plain files into the plugin rather than pointing at the submodule
 * so that packaging never depends on `git clone --recursive`. Refresh with
 * `pnpm sync:duckdb-skills`; the diff is the review.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const source = join(root, "vendor", "duckdb-skills", "skills");
const target = join(root, "plugins", "builtin", "presets", "skills", "data-analysis", "references");

/**
 * `install-duckdb` tells the reader to `pip install duckdb`; the app already
 * ships a CLI, so it would actively mislead.
 *
 * `read-memories` is Claude Code's cross-session memory mechanism, not DuckDB
 * usage — there is nothing in it for us.
 */
const SKIP = new Set(["install-duckdb", "read-memories"]);

const SKILLS = [
  "query",
  "read-file",
  "convert-file",
  "attach-db",
  "duckdb-docs",
  "s3-explore",
  "spatial",
];

// Only `description` survives the move: `name` becomes the document title and
// `argument-hint` / `allowed-tools` mean nothing outside Claude Code, so
// `render()` simply never reads them.

const SOURCE_NOTE =
  "> Adapted from [duckdb/duckdb-skills](https://github.com/duckdb/duckdb-skills) · MIT · © 2018-2025 Stichting DuckDB Foundation. Command plumbing removed; see the top-level SKILL.md for how this app runs DuckDB.";

function splitFrontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) return { fields: {}, body: text };
  const fields = {};
  let current = null;
  for (const line of match[1].split("\n")) {
    const pair = /^([a-z-]+):\s*(.*)$/.exec(line);
    if (pair) {
      current = pair[1];
      fields[current] = pair[2].trim();
    } else if (current && line.trim()) {
      // YAML continuation of a folded scalar (`description: >`).
      fields[current] = `${fields[current]} ${line.trim()}`.trim();
    }
  }
  return { fields, body: text.slice(match[0].length) };
}

/**
 * Upstream refers to sibling skills by slash command. Inside one merged skill
 * there is no such thing, so point at the rendered file instead. The install
 * delegate is simply false here — the CLI is bundled.
 */
function rewriteCrossReferences(body) {
  return body
    .replace(
      /`?\/duckdb-skills:install-duckdb`?/g,
      "(not needed — the app bundles the `duckdb` CLI)",
    )
    .replace(/delegate to \(not needed[^)]*\) and then continue\./g, "continue.")
    .replace(/invoke \(not needed[^)]*\) and retry\./g, "the CLI is bundled, so this should not happen.")
    .replace(/`?\/duckdb-skills:([a-z-]+)`?/g, (_all, name) =>
      SKIP.has(name) ? "(covered by the top-level skill)" : `\`references/${name}.md\``,
    );
}

/** Slash commands take `$@`; reference documents do not take arguments. */
function stripPlaceholders(body) {
  return body
    .replace(/The query is: `\$@`/g, "")
    .replace(/^Query: `\$@`$/gm, "")
    .replace(/`\$0` is the keyword\. Pass `--here` as `\$1` to scope to the current project only\./g, "")
    .replace(/`\$@`/g, "the user's question")
    .replace(/\$@/g, "the user's question");
}

function render(name, text) {
  const { fields, body } = splitFrontmatter(text);
  const title = `# ${name}`;
  // The description can carry the same slash-command references as the body.
  const description = stripPlaceholders(rewriteCrossReferences(fields.description ?? ""));
  let out = `${SOURCE_NOTE}\n\n${title}\n\n`;
  if (description) out += `${description}\n\n`;
  out += stripPlaceholders(rewriteCrossReferences(body)).trimStart();
  return `${out.trimEnd()}\n`;
}

async function main() {
  if (!existsSync(source)) {
    console.error(
      `sync-duckdb-skills: ${source} is missing.\n` +
        "Run `git submodule update --init` first.",
    );
    process.exit(1);
  }

  const found = new Set();
  for (const name of SKILLS) {
    const file = join(source, name, "SKILL.md");
    if (!existsSync(file)) {
      console.error(`sync-duckdb-skills: skipping ${name} — no SKILL.md upstream`);
      continue;
    }
    found.add(name);
  }
  if (found.size === 0) {
    console.error("sync-duckdb-skills: nothing to sync; upstream layout changed?");
    process.exit(1);
  }

  // Rebuild the directory so a skill removed upstream also disappears here.
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });

  const written = [];
  for (const name of found) {
    const text = await readFile(join(source, name, "SKILL.md"), "utf8");
    await writeFile(join(target, `${name}.md`), render(name, text));
    written.push(`${name}.md`);

    // `spatial` ships its own reference folder; keep the name so the relative
    // links inside SKILL.md keep working.
    const nested = join(source, name, "references");
    if (existsSync(nested)) {
      const { cp } = await import("node:fs/promises");
      await mkdir(join(target, name), { recursive: true });
      await cp(nested, join(target, name), { recursive: true });
      written.push(`${name}/`);
    }
  }

  const license = join(root, "vendor", "duckdb-skills", "LICENSE");
  if (existsSync(license)) {
    await writeFile(join(target, "LICENSE"), await readFile(license));
    written.push("LICENSE");
  }

  console.log(`sync-duckdb-skills: ${written.length} item(s) -> ${target}`);
  for (const item of written) console.log(`  ${item}`);
  console.log(`  skipped upstream: ${[...SKIP].join(", ")}`);
}

await main();