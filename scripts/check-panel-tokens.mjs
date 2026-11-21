/**
 * Guards the panel chrome ladder defined in `docs/ui-conventions.md`.
 *
 * Every inspector panel (Files, Git, Browser, Terminal, and any third-party one)
 * shares one set of heights and type sizes. They used to drift one panel at a
 * time: 32px heads here, 26px there, sub-tabs a half-pixel larger than the panel
 * tab above them. Nobody chose that; it accumulated.
 *
 * The tokens live in `apps/desktop/src/renderer/styles.css` (`--panel-*`). This
 * script fails when a panel's chrome writes a raw value for a property that has
 * a token. Run it as part of `pnpm lint`.
 *
 * Scope is deliberately narrow. It only looks at rules whose selector reads as
 * panel chrome — the panel bar, a panel head, a tab-ish row — and only at the
 * properties the ladder actually owns. Layout numbers (grid gaps, content
 * padding, dot sizes) are each component's own business and are not policed,
 * because a lint that cries about `width:6px` status dots teaches people to
 * ignore it.
 */
import { readFile, readdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const pluginsDir = join(root, "plugins");
const shellStyles = join(root, "apps", "desktop", "src", "renderer", "styles.css");

/**
 * A selector counts as panel chrome when it ends in one of these names. They are
 * the rows that stack inside the inspector, above the actual content.
 */
const CHROME_SELECTOR =
  /\.(?:panel-tab|panel-bar|[a-z]-head|[a-z]-tabs?\b|[a-z]-bar\b|[a-z]-toolbar|[a-z]-mini|[a-z]-(?:icon|ui)-btn|[a-z]-(?:tab-new|tab-close))\b/;

/**
 * Properties on those selectors that must come from a token.
 *
 * Each entry also carries the shapes that are legitimately NOT the ladder: a
 * scrollbar is 3px, a progress tick is 1px, a badge label is smaller than any
 * tab. Without these exemptions the check would demand a 20px scrollbar and
 * people would disable it.
 */
const OWNED = [
  {
    prop: "min-height",
    token: "var(--panel-head-h)",
    // Only rows that are the panel's own head/tab strip, not sub-elements.
    applies: (sel) => /(?:^|\s)(?:[a-z]-head|[a-z]-bar|panel-bar|[a-z]-tabs?)$/.test(sel),
    skip: (value) => Number.parseFloat(value) <= 4,
  },
  {
    prop: "height",
    token: "var(--panel-control-size)",
    // Square controls only: the rule must size a button-ish class, and a scroll
    // bar or a 3px divider lives under a pseudo-element or a `-count` suffix.
    applies: (sel) =>
      /(?:^|\s)\.?(?:[a-z]-)?(?:btn|button|new|close|expand|nav|mini|icon|tab-new)$/.test(sel) &&
      !/::-webkit|scrollbar/.test(sel),
    skip: (value) => Number.parseFloat(value) <= 12,
  },
  {
    // `width` on those same square controls has to match the same token — the
    // button is only square if both sides come from the ladder.
    prop: "width",
    token: "var(--panel-control-size)",
    applies: (sel) =>
      /(?:^|\s)\.?(?:[a-z]-)?(?:btn|button|new|close|expand|nav|mini|icon|tab-new)$/.test(sel) &&
      !/::-webkit|scrollbar/.test(sel),
    skip: (value) => Number.parseFloat(value) <= 12,
  },
  {
    prop: "font",
    token: "var(--panel-tab-size)",
    // The tab itself, not the count badge or the path line beside it.
    applies: (sel) => /(?:^|\s)(?:\.?panel-tab|[a-z]-tab)$/.test(sel),
    skip: () => false,
  },
];

/**
 * Walks the stylesheet text and yields `{ selector, body, index }` for every
 * rule, so the check can decide per selector instead of per substring.
 */
function* rules(css) {
  const ruleStart = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = ruleStart.exec(css)) !== null) {
    yield { selector: match[1].trim(), body: match[2], index: match.index };
  }
}

const findings = [];

for (const file of await collect(pluginsDir)) {
  const text = await readFile(file, "utf8");
  for (const rule of rules(text)) {
    if (!CHROME_SELECTOR.test(rule.selector)) continue;
    for (const owned of OWNED) {
      if (owned.applies && !owned.applies(rule.selector)) continue;
      const re = new RegExp(`(?:^|[;{\\s])${owned.prop}:\\s*([^;]+);`, "g");
      let m;
      while ((m = re.exec(rule.body)) !== null) {
        const value = m[1].trim();
        // A token reference, a percentage or a keyword is fine; a bare px is not.
        if (value.includes("var(--panel-")) continue;
        if (!/\d+px/.test(value)) continue;
        if (owned.skip && owned.skip(value)) continue;
        findings.push({
          file: relative(root, file),
          line: lineOf(text, rule.index),
          selector: rule.selector.replace(/\s+/g, " ").slice(0, 48),
          prop: owned.prop,
          value,
          token: owned.token,
        });
      }
    }
  }
}

const shellCss = await readFile(shellStyles, "utf8");
const needed = new Set();
for (const owned of OWNED) {
  for (const name of owned.token.match(/--panel-[a-z-]+/g) ?? []) needed.add(name);
}
needed.add("--panel-subtab-size");
needed.add("--panel-tab-size");
needed.add("--panel-row-h");
needed.add("--panel-code-size");
const missing = [...needed].filter((name) => !shellCss.includes(`${name}:`));

if (findings.length > 0) {
  console.error(`\n${findings.length} panel chrome value(s) bypass the shared tokens:\n`);
  for (const f of findings) {
    console.error(`  ${f.file}:${f.line}  ${f.selector}`);
    console.error(`      ${f.prop}: ${f.value}   →   ${f.token}\n`);
  }
  console.error("See docs/ui-conventions.md → “检查器面板（Panel)”.\n");
  process.exitCode = 1;
}

if (missing.length > 0) {
  console.error(`\nstyles.css is missing panel tokens: ${missing.join(", ")}\n`);
  process.exitCode = 1;
}

if (findings.length === 0 && missing.length === 0) {
  console.log("panel tokens ok");
}

async function collect(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "build" || entry.name === "out") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await collect(path)));
    else if (/(?:ui\/[^/]+\.mjs|styles\.css)$/.test(path)) out.push(path);
  }
  return out;
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}