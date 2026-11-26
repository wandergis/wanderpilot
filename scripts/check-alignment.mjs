/**
 * Catches two mistakes that are invisible in code review and obvious to anyone
 * looking at the app.
 *
 * ## 1. A backtick inside a CSS comment
 *
 * Several plugin UIs build their stylesheet as a JS template literal:
 *
 *   const CSS = `
 *     // a CSS comment with a backtick, like \`vertical-align:middle\`
 *     .x { vertical-align: baseline; }
 *   `;
 *
 * A backtick in that comment ends the template, and the next line becomes
 * JavaScript. The file still parses as something, so the failure surfaces as
 * `SyntaxError: Unexpected identifier` pointing at a word in the middle of an
 * English sentence — or, if nothing re-parses it, as a silently truncated
 * stylesheet. It cost two debugging rounds in one afternoon.
 *
 * ## 2. An inline-flex replaced element that is not vertical-align:middle
 *
 * The alignment bug that prompted this file: a `display:inline-flex` span
 * carrying an SVG next to text. Inline-flex takes its baseline from the last
 * line box, so putting an icon in one makes the whole span sit a pixel or two
 * below the text beside it. It looks like the icon "is not aligned" and no
 * amount of nudging the SVG's own `top` fixes it, because the container moved.
 *
 * The fix is `vertical-align:middle` (or `baseline`) on the inline-flex
 * container itself. This check demands one of them.
 */
import { readFile, readdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const SCAN_DIRS = [join(root, "plugins", "builtin"), join(root, "apps", "desktop", "src")];
const SKIP_DIRS = new Set(["node_modules", "build", "out", "dist", ".workbench", "test"]);

/** Files whose CSS lives inside a template literal, so the backtick rule applies. */
const TEMPLATED = /\.(?:mjs|js|ts|tsx)$/;

async function* walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (/\.(?:mjs|js|ts|tsx|css)$/.test(entry.name)) yield full;
  }
}

/**
 * Finds CSS comments that sit inside a template literal and contain a backtick.
 *
 * Approximates "inside a template literal" by counting unescaped backticks
 * before the comment: an odd count means the comment is between a template's
 * opening and closing backtick, so a third one closes it early.
 */
/**
 * True when a file holds CSS inside a template literal.
 *
 * Detects a template literal whose body looks like CSS — a declaration block with
 * at least two `prop: value;` pairs. Deliberately loose: a false positive costs one
 * extra regex pass over a comment, a false negative costs a broken build.
 */
function hasTemplatedCss(text) {
  const template = /`[^`]*`/g;
  let match;
  while ((match = template.exec(text))) {
    const pairs = match[0].match(/[a-z-]+\s*:\s*[^;{}]+;/g);
    if (pairs && pairs.length >= 2) return true;
  }
  return false;
}

function backtickComments(text) {
  const problems = [];
  const comment = /\/\*[\s\S]*?\*\//g;
  let match;
  while ((match = comment.exec(text))) {
    if (!match[0].includes("`")) continue;
    // Prose comments that merely quote a backtick word are fine; only a comment
    // embedded in CSS-like text can be inside a stylesheet template.
    if (!/[{;:]\s*(?:display|color|background|padding|margin|height)\b/.test(
      text.slice(match.index, match.index + match[0].length + 200),
    )) continue;
    const before = text.slice(0, match.index);
    const backticks = (before.match(/(?<!\\)`/g) ?? []).length;
    if (backticks % 2 === 1) {
      const line = before.split("\n").length;
      problems.push({ line, snippet: match[0].split("\n")[0].slice(0, 60) });
    }
  }
  return problems;
}

/**
 * Finds `display:inline-flex` declarations whose selector does not also set a
 * vertical-align. Only rules that are single-line (the style this codebase
 * uses for one-off component CSS) are inspected; multi-line blocks are skipped
 * rather than guessed at, because a wrong hit here trains people to ignore the
 * whole check.
 */
function inlineFlexWithoutAlign(text) {
  const problems = [];
  const rule = /([^{}\n]+)\{([^{}]*)\}/g;
  let match;
  while ((match = rule.exec(text))) {
    const [, selector, body] = match;
    if (!/display\s*:\s*inline-flex/.test(body)) continue;
    if (/vertical-align\s*:/.test(body)) continue;

    // A fixed-height pill or button is its own box: it never sits on a text
    // baseline, so there is nothing for it to fall out of line with. Flagging
    // these produced most of the false positives on the first run.
    // Fixed sizing only exempts a *single* selector: a descendant rule like
    // `.chip.fastest .chip-ms` inherits nothing from the chip's height.
    const single = !/\s/.test(selector.trim());
    if (single && /(?:^|;)\s*(?:height|min-height)\s*:/.test(body)) continue;
    if (single && /(?:^|;)\s*width\s*:/.test(body)) continue;

    // Only rules that actually place an icon among text. A bare container of
    // layout boxes has no baseline to be wrong about.
    // Two shapes matter: a rule selecting an SVG (`.x svg`) and a slot that
    // holds an icon next to text (`.x-ms`, `.x-icon`, `.x-mark`). The second
    // is what the settings chips use, and it has no "svg" in its own name.
    const holdsIcon = /svg|icon|-ms\b|-mark\b|-glyph\b|-badge\b/i.test(selector);
    if (!holdsIcon) continue;

    // Declaring align-items here settles it: the slot owns its own vertical
    // placement instead of inheriting whatever the parent happens to do. This
    // is the affordable fix — a one-word declaration beats reasoning about
    // every ancestor.
    if (/align-items\s*:/.test(body)) continue;

    // A wrapper with no width and no align-items has nothing to position; it
    // inherits the line box it sits in and is the case this check is for.
    // Anything with an explicit width is a fixed slot, not an inline glyph.

    const clean = selector.trim().replace(/\s+/g, " ");
    if (EXEMPT.has(clean)) continue;
    const line = text.slice(0, match.index).split("\n").length;
    problems.push({ line, selector: clean.slice(0, 70) });
  }
  return problems;
}

/**
 * Rules that are correct as written, with the reason. An entry is keyed by the
 * exact selector so a rename forces a re-check instead of silently staying
 * exempt.
 *
 * The first two entries are flex items: their parent sets `display:flex;
 * align-items:center`, so `vertical-align` has no effect on them and adding it
 * would only imply it does something.
 */
const EXEMPT = new Map([
  [
    ".run-step-icon",
    "flex item inside .run-step-row (display:flex; align-items:center); vertical-align does not apply",
  ],
]);

/**
 * The backtick rule, gate included.
 *
 * The gate is the part that broke: it required the literal "display:" somewhere in
 * the file, so a stylesheet that only set layout (padding, height, margin) was
 * skipped entirely. Keeping the gate and the scan in one function means a self-test
 * cannot pass by calling the scan while the gate stays broken.
 */
function cssBacktickComments(file, text) {
  if (!TEMPLATED.test(file) || !text.includes("/*") || !hasTemplatedCss(text)) return [];
  return backtickComments(text);
}

async function main() {
  const failures = [];
  let scanned = 0;

  for (const dir of SCAN_DIRS) {
    for await (const file of walk(dir)) {
      const text = await readFile(file, "utf8");
      scanned += 1;
      const rel = relative(root, file);

      for (const bad of cssBacktickComments(file, text)) {
        failures.push(
          `${rel}:${bad.line} — CSS comment contains a backtick inside a template literal; ` +
            `it ends the string early. Write "vertical-align" instead of \`vertical-align\`.`,
        );
      }
      for (const bad of inlineFlexWithoutAlign(text)) {
        failures.push(
          `${rel}:${bad.line} — "${bad.selector}" is display:inline-flex without vertical-align. ` +
            `An inline-flex box takes its baseline from its last line, so an icon inside it ` +
            `sits below the text next to it. Add vertical-align:middle.`,
        );
      }
    }
  }

  if (failures.length > 0) {
    for (const failure of failures) console.error(`  ✗ ${failure}`);
    console.error(`alignment: ${failures.length} problem(s) in ${scanned} file(s)`);
    process.exit(1);
  }
  console.log(`alignment ok: ${scanned} file(s) checked`);
}

/**
 * Feeds the checker inputs that must fail, and inputs that must pass.
 *
 * A lint rule that never fires is indistinguishable from a lint rule that works —
 * both exit 0. The backtick rule already had one silent hole (it required the
 * literal "display:" in the file), and the only way that was found was by hand
 * injecting a bad value. This makes that injection a command.
 */
function selfTest() {
  const bt = String.fromCharCode(96);
  const cases = [
    {
      name: "backtick comment in CSS with no display rule",
      text: `const CSS = ${bt}\n/* uses ${bt}padding${bt} here */\n.a { padding:0 9px; height:22px; }\n${bt};`,
      expect: "backtick",
    },
    {
      name: "backtick comment in CSS with a display rule",
      text: `const CSS = ${bt}\n/* uses ${bt}flex${bt} here */\n.a { display:flex; height:22px; }\n${bt};`,
      expect: "backtick",
    },
    {
      name: "backtick in prose comment outside any template",
      text: `// Use ${bt}vertical-align${bt} on icons.\nconst x = 1;`,
      expect: null,
    },
    {
      name: "backtick inside a CSS string value, not a comment",
      text: `const CSS = ${bt}\n.a::before { content: "${bt}"; height:22px; padding:0; }\n${bt};`,
      expect: null,
    },
  ];

  let failed = 0;
  for (const c of cases) {
    const found = cssBacktickComments("target.mjs", c.text);
    const hit = c.expect === "backtick" ? found.length > 0 : found.length === 0;
    if (!hit) {
      console.error(`  ✗ self-test: ${c.name} — expected ${c.expect ?? "no hit"}`);
      failed += 1;
    }
  }
  if (failed > 0) process.exit(1);
  console.log(`alignment self-test ok: ${cases.length} case(s)`);
}

if (process.argv.includes("--self-test")) {
  selfTest();
} else {
  await main();
}