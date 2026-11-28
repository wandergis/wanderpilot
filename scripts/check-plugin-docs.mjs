#!/usr/bin/env node
/**
 * Checks that API references in the plugin-dev docs actually exist.
 *
 * Two doc bugs shipped in one day, both the same shape: the doc named something
 * the code does not have.
 *
 *   1. `var(--radius)` — a CSS token referenced in visual.md, defined nowhere in
 *      styles.css. Following it writes `border-radius: var(--radius)`, which
 *      silently computes to 0 rather than failing loudly.
 *   2. `api.ui.clipboard(text)` — clipboard is an object `{writeText, …}`, not a
 *      function. The call throws at runtime.
 *
 * Neither is findable by re-reading the doc; both are findable by diffing the doc
 * against the source of truth. So this does that: parse the real member names out
 * of types.ts and the real custom properties out of styles.css, then check every
 * `api.*` and `var(--…)` reference in the skill.
 *
 * Naming, since it was the first thing this checker got wrong: `api.ui` is a
 * *nested* object. Its members live in `PluginUiApi["ui"]`, not in `PluginUiApi`
 * itself. The primitives (`pick`, `input`, `confirm`, `clipboard`) are declared in
 * `PluginUiPrimitives` and spread into `ui`, so both sets are legal.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = join(root, "packages", "plugin-api", "src", "types.ts");
const STYLES = join(root, "apps", "desktop", "src", "renderer", "styles.css");
const DOC_DIR = join(root, "plugins", "builtin", "plugin-dev", "skills", "plugin-development");

/**
 * Top-level members of `export interface <name> { … }`.
 *
 * `only: true` keeps only lines whose value is a `:` property (skips multi-line
 * call signatures, whose parameter names would otherwise be read as members).
 */
function interfaceMembers(ts, name, { only = false } = {}) {
  const start = ts.indexOf(`export interface ${name} {`);
  if (start < 0) return null;
  let depth = 0;
  let i = ts.indexOf("{", start);
  const body = i;
  for (; i < ts.length; i += 1) {
    if (ts[i] === "{") depth += 1;
    else if (ts[i] === "}") {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  const text = ts.slice(body, i);
  const members = new Set();
  let d = 0;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (d === 1) {
      const m = only
        ? trimmed.match(/^(?:readonly\s+)?([a-zA-Z_$][\w$]*)\s*[?]?\s*:/)
        : trimmed.match(/^(?:readonly\s+)?([a-zA-Z_$][\w$]*)\s*[?]?\s*[:(]/);
      if (m) members.add(m[1]);
    }
    for (const ch of line) {
      if (ch === "{") d += 1;
      else if (ch === "}") d -= 1;
    }
  }
  return members;
}

/** Members of a nested object literal: `  ui: { … }` inside PluginUiApi. */
function nestedMembers(ts, iface, prop) {
  const start = ts.indexOf(`export interface ${iface} {`);
  if (start < 0) return null;
  const at = ts.indexOf(`\n  ${prop}: {`, start);
  if (at < 0) return null;
  let depth = 0;
  let i = ts.indexOf("{", at);
  const body = i;
  for (; i < ts.length; i += 1) {
    if (ts[i] === "{") depth += 1;
    else if (ts[i] === "}") {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  const text = ts.slice(body, i);
  const members = new Set();
  let d = 0;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (d === 1) {
      const m = trimmed.match(/^(?:readonly\s+)?([a-zA-Z_$][\w$]*)\s*[?]?\s*[:(]/);
      if (m) members.add(m[1]);
    }
    for (const ch of line) {
      if (ch === "{") d += 1;
      else if (ch === "}") d -= 1;
    }
  }
  return members;
}

const ts = readFileSync(TYPES, "utf8");
const styles = readFileSync(STYLES, "utf8");

const uiObj = nestedMembers(ts, "PluginUiApi", "ui");
const primitives = interfaceMembers(ts, "PluginUiPrimitives", { only: true });
const formatObj = nestedMembers(ts, "PluginUiApi", "format");
if (!uiObj || !primitives || !formatObj) {
  console.error("check-plugin-docs: could not parse PluginUiApi from types.ts");
  process.exit(1);
}

const uiMembers = new Set([...uiObj, ...primitives]);
/**
 * Members whose value is an object literal rather than a function, so naming one
 * as a call is a runtime TypeError. Derived from the source: a `prop: {` shape in
 * the interface, as opposed to a `prop: (…) =>` one.
 */
const OPAQUE_OBJECTS = new Set();
for (const [group, obj] of [
  ["ui", uiObj],
]) {
  for (const member of obj) {
    // new RegExp, not a literal: ${member} does not interpolate inside /…/.
    if (new RegExp(`^\\s*${member}\\s*:\\s*\\{`, "m").test(ts)) {
      OPAQUE_OBJECTS.add(`${group}.${member}`);
    }
  }
}
const declaredTokens = new Set([...styles.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gim)].map((m) => m[1]));

function* docs(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* docs(full);
    else if (entry.name.endsWith(".md")) yield full;
  }
}

const failures = [];
let checked = 0;

/**
 * Repeated lines and repeated paragraphs.
 *
 * Found by hand first: SKILL.md had `**两个禁止的动作**，都踩过：` twice in a row,
 * and the same "report your choice" blockquote appeared in §0 and §4. Both are
 * invisible while reading — the eye skips a line it just read — and both were
 * introduced by appending a section without checking whether it already existed.
 *
 * Only whole lines and whole paragraphs are compared. Table rules and fenced code
 * are skipped: `| --- | --- |` legitimately repeats and a shared CSS block may too.
 */
function repeatedText(text) {
  const found = [];
  const lines = text.split("\n");

  // Mark fenced regions first. A repeated line inside two different code samples is
  // correct — the same handler skeleton in two commands, the same manifest fragment
  // shown twice — and flagging it trains people to ignore the check.
  const inFence = [];
  let fenced = false;
  for (const raw of lines) {
    if (/^\s*```/.test(raw)) {
      inFence.push(true);
      fenced = !fenced;
    } else {
      inFence.push(fenced);
    }
  }

  const seenLines = new Map();
  lines.forEach((raw, i) => {
    if (inFence[i]) return;
    const line = raw.trim();
    if (line.length < 12 || line.startsWith("|")) return;
    if (/^#+\s/.test(line)) return; // a heading may open two sections legitimately
    const first = seenLines.get(line);
    if (first !== undefined) {
      found.push({ kind: "line", at: i + 1, first, text: line.slice(0, 60) });
    } else {
      seenLines.set(line, i + 1);
    }
  });

  // Paragraphs, ignoring any block that contains a fence or a table.
  const blocks = new Map();
  let offset = 1;
  for (const block of text.split(/\n\s*\n/)) {
    const body = block.trim();
    const lineAt = offset;
    offset += block.split("\n").length + 1;
    if (body.length < 40 || body.startsWith("|") || body.includes("```")) continue;
    const first = blocks.get(body);
    if (first !== undefined) {
      found.push({ kind: "paragraph", at: lineAt, first, text: body.slice(0, 60) });
    } else {
      blocks.set(body, lineAt);
    }
  }
  return found;
}

/**
 * SKILL.md is the index; references/ hold the detail. When the same prose lands in
 * both, the two copies drift — one gets the fix, the other keeps the bug. Only the
 * index is loaded into context by default, so a stale reference copy is worse than
 * no copy: it looks authoritative and is never read.
 *
 * Long prose lines only. Short ones ("这里不复制", a one-line conclusion) legitimately
 * appear on both sides — a conclusion stated in the index and again where it is
 * derived is not duplication.
 */
const CROSS_FILE_MIN = 18;

function proseLines(text) {
  const out = new Map();
  let fenced = false;
  text.split("\n").forEach((raw, i) => {
    if (/^\s*```/.test(raw)) {
      fenced = !fenced;
      return;
    }
    if (fenced) return;
    const line = raw.trim();
    if (line.length < CROSS_FILE_MIN) return;
    // Structure, not prose: tables, headings, horizontal rules.
    if (/^([|#]|[-=]{3,}$)/.test(line)) return;
    /*
     * Blockquotes count, with the marker stripped.
     *
     * `>` used to sit in the skip list next to the separators, which hid the most
     * duplicable thing in these docs: the same callout pasted at the top of four
     * example files. The checker read "all good" while that sentence appeared
     * verbatim in four places.
     */
    const body = line.replace(/^>\s?/, "");
    if (body.length < CROSS_FILE_MIN) return;
    if (!out.has(body)) out.set(body, i + 1);
  });
  return out;
}

{
  /*
   * No prose line may appear twice anywhere in the skill — not just "twice with
   * SKILL.md".
   *
   * The first version compared every file against SKILL.md only. Four example files
   * could therefore share a paragraph word for word and the check stayed green — and
   * they did: the same callout sat at the top of all four.
   *
   * Copied prose is the expensive kind of duplicate. One copy gets edited, the rest
   * drift, and the reader has no way to tell which is current.
   */
  const seen = new Map();
  for (const file of docs(DOC_DIR)) {
    const rel = relative(root, file);
    for (const [line, at] of proseLines(readFileSync(file, "utf8"))) {
      const previous = seen.get(line);
      if (!previous) {
        seen.set(line, { rel, at });
        continue;
      }
      checked += 1;
      failures.push(
        `${rel}:${at} — same sentence as ${previous.rel}:${previous.at}; keep it in ` +
          `one place and point at it: "${line.slice(0, 60)}…"`,
      );
    }
  }
}

for (const file of docs(DOC_DIR)) {
  const text = readFileSync(file, "utf8");
  const rel = relative(root, file);

  // `api.<group>.<member>` — nested groups are checked against their real object.
  for (const m of text.matchAll(/api\.([a-z]+)\.([a-zA-Z]+)(\s*\()?/g)) {
    const [, group, member, called] = m;
    checked += 1;

    // An object member called as a function: `clipboard(text)` instead of
    // `clipboard.writeText(text)`. The name resolves, the call throws.
    if (called && OPAQUE_OBJECTS.has(`${group}.${member}`)) {
      failures.push(
        `${rel}: \`api.${group}.${member}(…)\` — this member is an object, not a function; ` +
          `call one of its methods instead`,
      );
      continue;
    }
    if (group === "ui") {
      if (!uiMembers.has(member)) {
        failures.push(`${rel}: \`api.ui.${member}\` — not declared on PluginUiApi["ui"]`);
      }
    } else if (group === "format") {
      if (!formatObj.has(member)) {
        failures.push(`${rel}: \`api.format.${member}\` — PluginUiApi["format"] has only ${[...formatObj].join("/")}`);
      }
    } else {
      // flat groups (events, store, settings, secrets, rpc, services, menus, i18n):
      // the member must at least be named in types.ts.
      if (!new RegExp(`\\b${member}\\b`).test(ts)) {
        failures.push(`${rel}: \`api.${group}.${member}\` — not found in types.ts`);
      }
    }
  }

  for (const dup of repeatedText(text)) {
    checked += 1;
    failures.push(
      `${rel}:${dup.at} — ${dup.kind} repeats the one at line ${dup.first}: "${dup.text}…"`,
    );
  }

  /*
   * Links between the skill's own files.
   *
   * The file path was never checked, and neither was the `#anchor`. A three-line
   * pointer (`流程在那儿 —— workflow.md#开发循环`) survived a rewrite of the target
   * section and pointed at nothing; every other checker was green, because none of
   * them look at links at all.
   *
   * Anchors are computed the way GitHub does: lowercase, punctuation dropped, spaces
   * to hyphens. Headings here are Chinese, which have no case and no punctuation in
   * the slug, so the transform is mostly "drop spaces and backticks".
   */
  /*
   * `\]\(…\)` also matches the inside of a regex literal — `(?:[a-z0-9._-]*[a-z0-9])?`
   * reads as a link label followed by a parenthesised target. Requiring the target to
   * look like a path or an anchor keeps regex out without maintaining a blacklist of
   * patterns the docs happen to contain.
   */
  for (const m of text.matchAll(/\]\(((?:[\w./-]+\.md)?#[\w\u4e00-\u9fff-]+|[\w./-]+\.md)\)/g)) {
    const href = m[1];
    if (/^[a-z]+:/i.test(href)) continue; // external
    checked += 1;

    const [target, anchor] = href.split("#");
    const resolved = target ? resolve(dirname(file), target) : file;
    if (!existsSync(resolved)) {
      failures.push(`${rel}: links to a file that does not exist: ${href}`);
      continue;
    }
    if (!anchor) continue;

    const headings = readFileSync(resolved, "utf8")
      .split("\n")
      .filter((line) => /^#{1,6}\s/.test(line))
      .map((line) =>
        line
          .replace(/^#{1,6}\s+/, "")
          .toLowerCase()
          // GitHub's slug: keep word characters (including CJK), drop everything
          // else, then turn runs of whitespace into single hyphens.
          //
          // The first version listed the punctuation by hand and missed `——`, which
          // produced `services-——-宿主…` and reported a correct anchor as broken.
          // A whitelist cannot drift the way a blacklist does.
          .replace(/[^\w\u4e00-\u9fff\s-]/g, "")
          .trim()
          .replace(/\s+/g, "-"),
      );
    if (!headings.includes(anchor)) {
      failures.push(`${rel}: links to a heading that does not exist: ${href}`);
    }
  }

  // `var(--host-token)` must be declared. Plugin-local custom properties are the
  // plugin's own business, so only host namespaces are checked.
  for (const m of text.matchAll(/var\((--[a-z0-9-]+)/g)) {
    const token = m[1];
    if (!/^--(panel-|color-|font-|radius|shadow-|z-)/.test(token)) continue;
    checked += 1;
    if (!declaredTokens.has(token)) {
      failures.push(`${rel}: \`var(${token})\` — not declared in styles.css`);
    }
  }
}

if (failures.length > 0) {
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`plugin docs: ${failures.length} broken reference(s) in ${checked} checked`);
  process.exit(1);
}
console.log(`plugin docs ok: ${checked} check(s) passed`);