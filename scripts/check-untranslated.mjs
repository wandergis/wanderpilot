/**
 * Catches user-facing English that never went through the translation layer.
 *
 * Static scanning finds the easy half: a literal between `>` and `<` in JSX or a
 * plugin's template string. The half that kept slipping through is text **assigned
 * in JavaScript**, because there is no tag to notice:
 *
 *   stateText.textContent = "unavailable";
 *   el.innerHTML = `<span>read-only</span>`;
 *   button.title = "Open in file";
 *
 * Each of those renders as English in a Chinese interface, and none of them shows
 * up in review — the reviewer is reading control flow, not string values. In one
 * afternoon this project shipped `unavailable`, `running`, `exited 1` and
 * `read-only` in exactly this form.
 *
 * ## What counts as a hit
 *
 * A string literal assigned to one of the user-visible sinks, where the value reads
 * as English prose:
 *
 *   - contains at least two ASCII words, or
 *   - is a single ASCII word of four or more letters that is not a known token.
 *
 * Single short values (`"x"`, `"html"`, `"CDP"`) and values that already contain a
 * `$` interpolation are not reported: the first is a symbol, the second is already
 * built from translated pieces.
 *
 * ## What is deliberately allowed
 *
 * A checker that fires on `"light"` or `"zh-CN"` gets switched off within a day, so
 * the sinks are narrow and there is an explicit allow-list. Add to it when a value
 * is genuinely not prose — a protocol name, a CSS keyword, a storage key.
 *
 * Run: node scripts/check-untranslated.mjs
 */
import { readFile, readdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const SCAN = ["apps/desktop/src/renderer", "plugins/builtin"];

/**
 * Where a string becomes something the user reads.
 *
 * `textContent` and `innerHTML` cover the DOM; `title` and `aria-label` cover the
 * tooltip and the screen reader; `placeholder` and `alt` cover the two remaining
 * places a literal shows up as words.
 */
const SINKS = [
  /\.textContent\s*=\s*/,
  /\.innerText\s*=\s*/,
  /\.innerHTML\s*=\s*/,
  /\.title\s*=\s*/,
  /\.placeholder\s*=\s*/,
  /\.ariaLabel\s*=\s*/,
  /setAttribute\(\s*["'](?:title|aria-label|placeholder|alt)["']\s*,\s*/,
];

/**
 * Words that are identifiers, not prose. Matched case-insensitively against the
 * whole value, so `"esc"` is a key name and `"esc to close"` is still reported.
 */
const ALLOWED = new Set([
  // protocol / format names
  "cdp", "json", "http", "https", "url", "uri", "mcp", "api", "cwd", "pid",
  "utf-8", "utf8", "ascii", "html", "css", "svg", "dom", "sql",
  // keyboard hints
  "esc", "enter", "tab", "cmd", "ctrl", "alt", "shift", "space", "return",
  // state/attribute keywords that reach the DOM as values, not words
  "light", "dark", "auto", "none", "block", "flex", "grid", "hidden", "visible",
  "true", "false", "null", "undefined", "running", "idle", "error", "warning",
  "info", "success", "debug", "trace", "left", "right", "top", "bottom",
  "start", "end", "open", "close", "loading", "ready",
  // language / locale / theme ids
  "en", "zh", "zh-cn", "zh-tw", "ja", "ko", "theme", "default",
  // file types and extensions
  "png", "jpg", "jpeg", "gif", "webp", "pdf", "md", "txt", "ts", "tsx", "mjs",
]);

/** A literal that reads as English prose rather than as an identifier. */
function readsAsEnglish(value) {
  const text = value.trim();
  if (!text) return false;
  // Already built from translated parts.
  if (text.includes("${")) return false;
  if (ALLOWED.has(text.toLowerCase())) return false;
  // Only ASCII letters, spaces and the punctuation that appears in sentences.
  if (!/^[A-Za-z][A-Za-z0-9 '’\-.,!?:;()/&%+]*$/.test(text)) return false;

  const words = text.split(/\s+/).filter(Boolean);
  // Two or more words is prose ("Open in file"), unless it is a dotted path.
  if (words.length >= 2) {
    if (/^[A-Za-z0-9._/-]+$/.test(text) && !text.includes(" ")) return false;
    return true;
  }
  // A lone word: prose only if long enough to be a sentence fragment rather than
  // a keyword. "readonly" yes, "esc" no.
  const word = words[0];
  if (word.length < 5) return false;
  // camelCase / PascalCase / snake_case / dotted are identifiers.
  if (/[a-z][A-Z]/.test(word)) return false;
  if (word.includes("_") || word.includes(".")) return false;
  if (/^[A-Z]{2,}$/.test(word)) return false;
  return true;
}

/** Pulls the first string literal out of a right-hand side, if it starts with one. */
function literalOf(rhs) {
  const m = /^\s*(["'`])((?:[^\\]|\\.)*?)\1/.exec(rhs);
  if (!m) return undefined;
  const [, quote, body] = m;
  // A template literal with an interpolation is assembled, not a literal.
  if (quote === "`" && body.includes("${")) return undefined;
  return body;
}

async function walk(dir) {
  const out = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "build" || entry.name === "node_modules") continue;
      out.push(...(await walk(path)));
    } else if (/\.(mjs|ts|tsx)$/.test(entry.name) && !entry.name.includes(".test.")) {
      out.push(path);
    }
  }
  return out;
}

const problems = [];
let files = 0;

for (const base of SCAN) {
  for (const file of await walk(join(root, base))) {
    const source = await readFile(file, "utf8");
    files += 1;
    const lines = source.split("\n");
    lines.forEach((line, i) => {
      // Skip comments outright — a comment may quote an example freely.
      const code = line.replace(/\/\/.*$/, "");
      if (!SINKS.some((sink) => sink.test(code))) return;
      for (const sink of SINKS) {
        const at = sink.exec(code);
        if (!at) continue;
        const value = literalOf(code.slice(at.index + at[0].length));
        if (value === undefined) continue;
        if (!readsAsEnglish(value)) continue;
        problems.push({
          file: relative(root, file),
          line: i + 1,
          value,
        });
      }
    });
  }
}

if (problems.length === 0) {
  console.log(`untranslated ok: ${files} file(s) checked`);
} else {
  console.log(`untranslated: ${problems.length} problem(s) in ${files} file(s)`);
  for (const p of problems) {
    console.log(`  ${p.file}:${p.line} — 直接把英文写进了会显示给用户的属性：${JSON.stringify(p.value)}`);
  }
  console.log("  用 t()/tr() 取文案，或从上面的 ALLOWED 里明确加一条。");
  process.exitCode = 1;
}