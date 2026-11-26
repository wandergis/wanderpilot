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

/*
 * Row padding, capped.
 *
 * The ladder above deliberately leaves content padding alone — a dot's size and
 * a grid gap really are each component's business. Row padding is the exception:
 * it is the one number that silently decides how many sessions fit on screen,
 * and it grows every time someone "adds a little air". 8px per side is the top
 * of the range this codebase already lives in; above it the row is breathing
 * rather than fitting its content, which is what the session list had drifted to.
 *
 * Narrow on purpose: only selectors that read as a list row, only vertical
 * padding, only when written as a plain px value.
 */
const ROW_SELECTOR = /\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*-(?:item|row)\b/;
const ROW_PADDING_MAX = 8;

for (const file of [...(await collect(pluginsDir)), shellStyles]) {
  const text = await readFile(file, "utf8");
  const rel = relative(root, file);
  for (const rule of text.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selector = rule[1].trim().split("\n").pop() ?? "";
    if (!ROW_SELECTOR.test(selector)) continue;
    // An input row is a text field, not a list entry: 10-11px of vertical padding
    // is what makes a field feel tappable. Capping it at list density would make
    // every search box look like a table row.
    if (/-input-row\b/.test(selector)) continue;
    // A row drawn as a card carries a full border *and* its own background, so its
    // padding is the card's inset rather than the list's breathing room. Checked as
    // a pair: `border-bottom` alone is a separator between rows, which is exactly
    // the dense-list case this rule exists to keep dense.
    if (/\bborder:\s*1px/.test(rule[2]) && /\bbackground:/.test(rule[2])) continue;
    // A two-value padding sets vertical then horizontal; a four-value one lists
    // them all. Anything else (a single value) leaves padding symmetric.
    const m = /(?:^|;)\s*padding:\s*([^;]+)/.exec(rule[2]);
    if (!m) continue;
    const parts = m[1].trim().split(/\s+/);
    const vertical = parts.length >= 3 ? [parts[0], parts[2]] : parts.length === 2 ? [parts[0]] : [parts[0]];
    for (const value of vertical) {
      const px = /^(\d+(?:\.\d+)?)px$/.exec(value);
      if (!px) continue;
      if (Number(px[1]) > ROW_PADDING_MAX) {
        findings.push({
          file: rel,
          line: lineOf(text, rule.index),
          selector: selector.replace(/\s+/g, " ").slice(0, 48),
          prop: "padding",
          value,
          token: `≤${ROW_PADDING_MAX}px (rows stay dense)`,
        });
      }
    }
  }
}

if (findings.length > 0) {
  console.error(`\n${findings.length} panel chrome value(s) bypass the shared tokens:\n`);
  for (const f of findings) {
    console.error(`  ${f.file}:${f.line}  ${f.selector}`);
    console.error(`      ${f.prop}: ${f.value}   →   ${f.token}\n`);
  }
  console.error("See docs/ui-conventions.md → “检查器面板（Panel)”.\n");
  process.exitCode = 1;
}

// ---------------------------------------------------------------------------
// The sidebar is one 268px column, and it had seven font sizes inside a 3.5px
// range (9/10/10.5/11/11.5/12/12.5). Half a pixel is not a hierarchy — it reads
// as "these were each tuned alone". Every text rule in the column must now take
// one of the --sidebar-text-* steps.
// ---------------------------------------------------------------------------
const SIDEBAR_PLUGINS = ["workspace", "sessions"];
const LITERAL_SIZE = /font(?:-size)?\s*:\s*(?:[^;{}]*?)(\d+(?:\.\d+)?)px/;

const typeFindings = [];
for (const file of await collect(join(root, "plugins", "builtin"))) {
  const rel = relative(root, file).replaceAll("\\", "/");
  if (!SIDEBAR_PLUGINS.some((name) => rel.startsWith(`plugins/builtin/${name}/`))) continue;
  const text = await readFile(file, "utf8");
  for (const match of text.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selector = match[1].trim().split("\n").pop()?.trim() ?? "";
    // Deliberately off-scale: keycap chips are glyphs, and a search field is
    // sized for the caret rather than for prose. An overlay's own title is a
    // dialog heading, not part of the column's hierarchy.
    if (/\.(?:a-key|ss-kbd)\b/.test(selector)) continue;
    if (/^input\b|\binput\s*$/.test(selector) || selector.endsWith("input")) continue;
    if (/\.h-title\b/.test(selector)) continue;
    const size = LITERAL_SIZE.exec(match[2]);
    if (!size) continue;
    if (match[2].includes("--sidebar-text-")) continue;
    typeFindings.push({
      file: rel,
      line: lineOf(text, match.index),
      selector,
      value: `${size[1]}px`,
    });
  }
}

// ---------------------------------------------------------------------------
// Emphasis belongs to the action, not the label.
//
// A bar like "项目 ......... ＋ 添加项目" has a noun and a verb. The noun says what
// the rows below are; the verb is the only thing you can do. Giving the noun the
// strong text colour and the verb a muted one inverts the reading order — the eye
// lands on the word that does nothing.
//
// Detected statically: within one sidebar plugin file, a `*-label`-ish rule and a
// `button`-ish rule that both set a colour must not rank the label stronger than
// the action.
// ---------------------------------------------------------------------------
const STRONG_COLOUR = "var(--color-text)";
const WEAK_COLOURS = ["var(--color-text-muted)", "var(--color-text-dim)"];

const emphasisFindings = [];
for (const file of await collect(join(root, "plugins", "builtin"))) {
  const rel = relative(root, file).replaceAll("\\", "/");
  if (!SIDEBAR_PLUGINS.some((name) => rel.startsWith(`plugins/builtin/${name}/`))) continue;
  const text = await readFile(file, "utf8");
  const rules = [...text.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({
    selector: m[1].trim().split("\n").pop()?.trim() ?? "",
    body: m[2],
    index: m.index,
  }));
  const colourOf = (body) => {
    const all = [...body.matchAll(/color:\s*([^;]+);/g)].map((m) => m[1].trim());
    return all.at(-1);
  };
  // Narrow on purpose. A dialog's title outranking its buttons is correct, and a
  // bordered button identifies itself without needing the strong colour — neither
  // is the inversion this rule is about. The pattern it *is* about is one bar
  // holding a bare noun label next to a bare verb button.
  const isLabel = (sel) =>
    /-(?:label|section-label)\b/.test(sel) && !/:hover|:focus/.test(sel);
  const isAction = (sel) =>
    /-(?:add|new-project|new-session|create)\b/.test(sel) && !/:hover|:focus/.test(sel);

  const labels = rules.filter((r) => isLabel(r.selector)).map((r) => ({ ...r, colour: colourOf(r.body) }));
  const actions = rules.filter((r) => isAction(r.selector)).map((r) => ({ ...r, colour: colourOf(r.body) }));

  for (const label of labels) {
    if (label.colour !== STRONG_COLOUR) continue;
    for (const action of actions) {
      if (!WEAK_COLOURS.includes(action.colour)) continue;
      emphasisFindings.push({
        file: rel,
        line: lineOf(text, label.index),
        label: label.selector,
        action: action.selector,
        actionLine: lineOf(text, action.index),
      });
    }
  }
}

for (const finding of emphasisFindings) {
  console.error(
    `\n${finding.file}:${finding.line}  ${finding.label}\n` +
      `  label uses --color-text but its action ${finding.action} (line ${finding.actionLine}) is muted.\n` +
      "  Emphasis belongs to the action: give the label --color-text-muted and the action --color-text.",
  );
}
if (emphasisFindings.length > 0) process.exitCode = 1;

for (const finding of typeFindings) {
  console.error(
    `\n${finding.file}:${finding.line}  ${finding.selector}\n` +
      `  font size ${finding.value} is a literal; use one of --sidebar-text-{heading,group,body,meta}`,
  );
}
if (typeFindings.length > 0) process.exitCode = 1;

if (missing.length > 0) {
  console.error(`\nstyles.css is missing panel tokens: ${missing.join(", ")}\n`);
  process.exitCode = 1;
}

/*
 * The reporting layer must stay on top.
 *
 * A toast and a tool's progress card both announce something that just happened.
 * Each had a hardcoded number (70, 69) that fell below the image sheet's 160, so
 * both were painted underneath it — the action's confirmation was simply invisible.
 * Nothing catches that by eye until someone happens to open the sheet and perform
 * an action inside it.
 *
 * So: those two selectors must use the token, and the token must be higher than
 * every other z-index in the file.
 */
const REPORT_SELECTORS = [".toast-stack", ".progress-stack"];
const reportFindings = [];
for (const selector of REPORT_SELECTORS) {
  // Built by concatenation: `\\${…}` inside a template literal is an interpolation,
  // not an escaped dollar.
  const pattern = new RegExp("\\" + selector + "\\s*\\{([^}]*)\\}", "g");
  const rule = pattern.exec(shellCss)?.[1];
  if (!rule) continue;
  const value = /z-index:\s*([^;]+);/.exec(rule)?.[1]?.trim();
  if (!value) {
    reportFindings.push(`${selector} has no z-index, so it stacks wherever it lands`);
  } else if (value !== "var(--z-report)") {
    reportFindings.push(`${selector} uses "${value}" — use var(--z-report)`);
  }
}

if (reportFindings.length === 0) {
  const reportValue = Number(/--z-report:\s*(\d+)/.exec(shellCss)?.[1] ?? 0);
  const others = [...shellCss.matchAll(/z-index:\s*(\d+);/g)]
    .map((match) => Number(match[1]))
    .filter((value) => Number.isFinite(value));
  const highest = others.length > 0 ? Math.max(...others) : 0;
  // The token itself never appears as a literal, so `others` is every layer below
  // it. Equality is allowed: two things at the same level cannot cover each other.
  if (reportValue > 0 && reportValue < highest) {
    reportFindings.push(
      `--z-report is ${reportValue} but something else stacks at ${highest}; ` +
        `a toast could be painted underneath it`,
    );
  }
}

if (reportFindings.length > 0) {
  for (const finding of reportFindings) console.log(`  \u2717 ${finding}`);
  console.log(`\nreporting layer: ${reportFindings.length} problem(s)`);
  process.exitCode = 1;
}

if (findings.length === 0 && missing.length === 0 && reportFindings.length === 0) {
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