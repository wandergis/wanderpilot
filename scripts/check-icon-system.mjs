/**
 * Enforces the inline-SVG icon conventions that the builtin plugins share.
 *
 * The rule this replaces used to be "match the icons around you", which is not a
 * rule — it is a hope. Two people copying different neighbours produce two
 * stroke weights, and the drift is invisible until the panels sit side by side.
 *
 * The conventions here are descriptive: they are what the codebase already does
 * by majority, not a new design. Anything outside them is a genuinely new
 * decision and should be made deliberately.
 *
 * Two levels, because the two kinds of deviation are not equally serious:
 *
 *   Errors — things that break at runtime or across themes:
 *     Grid      needs a square viewBox, or the icon cannot scale predictably.
 *     Colour    `currentColor` always — a hardcoded colour cannot follow a theme.
 *     Fill      `none` with stroked paths, so one asset serves both appearances.
 *     Stroke    must be present, and inside a plausible band. A 0.8 or a 2.5 is
 *               a mistake; 1.4 versus 1.5 is a judgement call someone made.
 *
 *   Size — one ICONS map is one toolbar, so its glyphs must share a render size.
 *          A 13px icon next to a 15px icon reads as a mistake even when both are
 *          individually reasonable, and nothing in the markup makes that visible.
 *          Reported as a warning: the fix is a one-line CSS rule, not a redraw.
 *
 *   Warnings — drift worth noticing, not worth blocking on:
 *     Stroke    1.5 at 20×20 and 1.6 at 24×24 are the house values. Files that
 *               predate this check sit at 1.4 or 1.7. Rewriting 111 icons to
 *               satisfy a linter would change how they look, which is a design
 *               decision rather than a cleanup, so the check reports and moves
 *               on. New icons see the warning and land on the house value.
 *
 * Run: node scripts/check-icon-system.mjs
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const SCAN_DIRS = ["plugins/builtin", "apps/desktop/src/renderer"];

/** Grid size → the stroke width that grid is drawn at. */
const STROKE_BY_GRID = { 20: 1.5, 24: 1.6 };
const STROKE_TOLERANCE = 0.001;

/**
 * The band a stroke width may sit in without being called a mistake. Outside
 * this the icon is either hairline-thin or heavy enough to read as a different
 * family; inside it, the difference is a design choice.
 */
const STROKE_MIN = 1.3;
const STROKE_MAX = 1.8;

/**
 * Icons that deliberately sit outside the band, with the reason attached.
 *
 * An allowlist entry is a decision someone wrote down, not a place to hide a
 * mistake: the key is the file plus the exact stroke width, so the exemption
 * stops applying the moment that icon is redrawn at a different weight.
 */
const EXEMPT = new Map([
  [
    "plugins/builtin/usage/ui/statusbar.mjs",
    {
      strokeWidth: 2.1,
      why: "speedometer needle: three strokes must stay distinct at 14px (see the note above the constant)",
    },
  ],
]);

const problems = [];
const warnings = [];
const sizeDrift = [];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "build" || entry.name === "node_modules") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    // Test files hold SVG strings as fixtures for parsers, not as icons.
    else if (/\.(mjs|tsx?|js)$/.test(path) && !/\.test\./.test(path)) out.push(path);
  }
  return out;
}

/**
 * Every opening `<svg …>` tag. Attributes may appear in any order, which is why
 * this cannot be one anchored regex.
 */
const SVG_TAG = /<svg\b[^>]*>/gs; // `s`: attributes span lines in the icon templates.

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\b${name}="([^"]*)"`));
  return m ? m[1] : undefined;
}

let checked = 0;
for (const dir of SCAN_DIRS) {
  const abs = resolve(root, dir);
  let files;
  try {
    files = walk(abs);
  } catch {
    continue; // A missing optional directory is not a finding.
  }
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const rel = relative(root, file);
    for (const match of source.matchAll(SVG_TAG)) {
      const tag = match[0];
      // A `<svg` with no attributes at all is prose (a doc comment), not markup.
      // Charts, rings and progress arcs carry their weight on child elements and
      // are sized to a specific drawing, not to an icon slot.
      const body = source.slice(match.index, match.index + 400);
      if (/<(?:circle|rect|path|line)\b[^>]*\bstroke-width=/.test(body.replace(tag, ""))) continue;

      if (!/\bviewBox=/.test(tag)) {
        if (/<svg\s*>/.test(tag)) continue; // bare mention, e.g. "Inline `<svg>` markup"
        problems.push(`${rel}: <svg> without a viewBox — it cannot scale predictably`);
        continue;
      }
      const viewBox = attr(tag, "viewBox");
      if (!viewBox) {
        problems.push(`${rel}: <svg> without a viewBox — it cannot scale predictably`);
        continue;
      }
      const grid = /^0 0 (\d+) (\d+)$/.exec(viewBox.trim());
      if (!grid || grid[1] !== grid[2]) {
        problems.push(`${rel}: viewBox="${viewBox}" is not a square grid`);
        continue;
      }
      // Sprite references (`<use href="#…">`) are a different system: the symbol
      // carries the geometry, so the wrapper has neither stroke nor fill.
      if (/<use\b/.test(tag) || /id="[^"]*"/.test(tag)) continue;
      // A brand mark is drawn once and is not part of the icon family.
      if (/brand-mark|class="logo/.test(tag)) continue;
      const size = Number(grid[1]);
      const expected = STROKE_BY_GRID[size];
      if (expected === undefined) continue; // A different grid is a deliberate choice.

      checked += 1;
      const stroke = attr(tag, "stroke");
      const strokeWidth = Number(attr(tag, "stroke-width"));
      const fill = attr(tag, "fill");

      if (stroke && stroke !== "currentColor") {
        problems.push(`${rel}: ${size}×${size} icon strokes with "${stroke}" — use currentColor`);
      }
      const solid = fill !== undefined && fill !== "none";
      if (solid) {
        // A solid glyph is its own family (three menu dots, a caret). Requiring a
        // stroke on it would draw a circle around every dot. What it must not do
        // is mix: fill and stroke together read as a third, heavier icon.
        if (fill !== "currentColor") {
          problems.push(`${rel}: ${size}×${size} solid icon fills with "${fill}" — use currentColor`);
        }
        if (Number.isFinite(strokeWidth)) {
          problems.push(`${rel}: ${size}×${size} solid icon also strokes — pick one treatment`);
        }
        continue;
      }
      if (!Number.isFinite(strokeWidth)) {
        problems.push(`${rel}: ${size}×${size} icon has no stroke-width`);
      } else if (strokeWidth < STROKE_MIN || strokeWidth > STROKE_MAX) {
        const exempt = EXEMPT.get(rel);
        if (!exempt || exempt.strokeWidth !== strokeWidth) {
          problems.push(
            `${rel}: ${size}×${size} icon uses stroke-width ${strokeWidth} — outside the ${STROKE_MIN}–${STROKE_MAX} band`,
          );
        }
      } else if (Math.abs(strokeWidth - expected) > STROKE_TOLERANCE) {
        warnings.push({ value: strokeWidth, where: `${rel} (${size}×${size})` });
      }
    }
  }
}

/*
 * One ICONS map, one size.
 *
 * The maps are per plugin, and a plugin's icons end up in the same toolbar or
 * list — so differing render sizes inside one map is exactly the "these look
 * wrong next to each other" case. Compared per map rather than globally: a 8px
 * status dot and a 20px empty-state glyph are both fine, just not in one row.
 */
for (const dir of SCAN_DIRS) {
  const abs = resolve(root, dir);
  let files;
  try {
    files = walk(abs);
  } catch {
    continue;
  }
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const rel = relative(root, file);
    const mapStart = source.search(/^const ICONS = \{/m);
    if (mapStart < 0) continue;
    // The map ends at the first line that is exactly "};" after it.
    const mapEnd = source.indexOf("\n};", mapStart);
    if (mapEnd < 0) continue;
    const body = source.slice(mapStart, mapEnd);
    const sizes = new Map();
    for (const m of body.matchAll(/width="(\d+)"/g)) {
      const size = Number(m[1]);
      sizes.set(size, (sizes.get(size) ?? 0) + 1);
    }
    if (sizes.size <= 1) continue;
    const spread = [...sizes.entries()].map(([size, n]) => `${size}px×${n}`).join(" ");
    sizeDrift.push(`${rel}: ICONS mixes render sizes (${spread})`);
  }
}

if (sizeDrift.length) {
  console.log(`icon size: ${sizeDrift.length} map(s) mix sizes`);
  for (const line of sizeDrift) console.log(`  ${line}`);
}

if (warnings.length) {
  // Summarised, not listed: 97 individual lines is noise, and noise gets the
  // whole check switched off. The count is enough to notice drift.
  const byValue = new Map();
  for (const w of warnings) byValue.set(w.value, (byValue.get(w.value) ?? 0) + 1);
  const spread = [...byValue.entries()].map(([v, n]) => `${v}×${n}`).join(" ");
  console.log(
    `icon system: ${warnings.length} icon(s) off the house stroke value (${spread}) — 1.5 at 20×20, 1.6 at 24×24`,
  );
}

/**
 * Hand-drawn glyph count, ratcheting down.
 *
 * The whole point of this file was to stop icon drift, and 166 hand-drawn SVGs
 * accumulated anyway because "off the house stroke value" was only ever a warning.
 * A blanket ban would block every commit until the migration finishes; a ceiling
 * that only moves down stops the bleeding now and disappears when the migration
 * lands.
 *
 * Lower this number in the same commit that migrates a file. The migration plan is
 * in `docs/icon-migration.md`.
 */
const HAND_DRAWN_CEILING = 131;
/** Files whose SVG is not an icon and must never be migrated. */
const HAND_DRAWN_EXEMPT = [
  "apps/desktop/src/renderer/App.tsx",
  "apps/desktop/src/renderer/file-icons.tsx",
];

const handDrawn = [];
for (const base of SCAN_DIRS) {
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = entry.isDirectory() ? join(dir, entry.name) : dir + "/" + entry.name;
      if (entry.isDirectory()) {
        if (entry.name === "build" || entry.name === "node_modules") continue;
        walk(path);
        continue;
      }
      if (!/\.(mjs|ts|tsx)$/.test(entry.name) || entry.name.includes(".test.")) continue;
      const rel = relative(root, path);
      if (HAND_DRAWN_EXEMPT.includes(rel)) continue;
      const source = readFileSync(path, "utf8");
      const count = (source.match(/<svg[\s>]/g) ?? []).length;
      if (count > 0) handDrawn.push({ rel, count });
    }
  };
  walk(join(root, base));
}

const handDrawnTotal = handDrawn.reduce((sum, entry) => sum + entry.count, 0);
if (handDrawnTotal > HAND_DRAWN_CEILING) {
  problems.push(
    `手绘 <svg> 从 ${HAND_DRAWN_CEILING} 涨到了 ${handDrawnTotal} —— ` +
      `新图标请用 iconSvg(Icon, { size })，见 docs/icon-migration.md`,
  );
  for (const entry of handDrawn.sort((a, b) => b.count - a.count).slice(0, 8)) {
    console.log(`  ${entry.count}× ${entry.rel}`);
  }
}

if (problems.length) {
  console.error(`\nicon system: ${problems.length} error(s)`);
  for (const p of problems.slice(0, 40)) console.error(`  ${p}`);
  if (problems.length > 40) console.error(`  … and ${problems.length - 40} more`);
  process.exit(1);
}
console.log(
  `icon system ok: ${checked} icon(s) checked · ${problems.length} error(s) · ${warnings.length} warning(s)` +
    ` · 手绘上限 ${HAND_DRAWN_CEILING}（当前 ${handDrawnTotal}）`,
);