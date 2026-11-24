/**
 * Palette extraction: turning a dsh theme package into a workbench theme.
 *
 * Extracted from dsh-import.ts, where it sat between package scanning and MCP
 * config with no shared state — three unrelated jobs in one 1900-line file. The
 * rules here are entirely about colour: read whatever the package ships
 * (skin.json, client.js, a CSS file), map it onto our 18 tokens, and derive the
 * ones the source does not name.
 *
 * Nothing outside this file calls anything but `collectThemes`, which is why the
 * move was mechanical.
 */

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  parseWorkbenchTheme,
  type ThemeTokenName,
  type WorkbenchTheme,
} from "@wanderpilot/plugin-api";
import type { DshManifest, DshThemeAsset } from "./dsh-import-types";
import { readJson, slug } from "./dsh-shared";

export async function collectThemes(pkgDir: string, manifest: DshManifest): Promise<DshThemeAsset[]> {
  // `skin.json` used to be a hard requirement here. None of the themes in the
  // community market ship one — they declare themselves through
  // `cordis.patch.yml` and carry their palette in `client.js` or `src/theme.css`.
  // Requiring it meant the whole extraction path returned [] for every real
  // package, so every theme arrived classified as an opaque `dsh.client` module.
  // It is optional now: if present it supplies the id and name, otherwise those
  // come from the manifest.
  const skinPath = join(pkgDir, "skin.json");
  const skin = existsSync(skinPath)
    ? ((await readJson(skinPath)) as
        | { id?: string; name?: string; colorSchemes?: string[] }
        | undefined)
    : undefined;
  const sourceCandidates = [
    join(pkgDir, "client.js"),
    join(pkgDir, "client.mjs"),
    join(pkgDir, "client.ts"),
    join(pkgDir, "src", "client.ts"),
    join(pkgDir, "src", "theme.css"),
    join(pkgDir, "theme.css"),
    join(pkgDir, "style.css"),
    join(pkgDir, manifest.main ?? "index.js"),
  ];
  const sourcePath = sourceCandidates.find((path) => existsSync(path));
  if (!sourcePath) return [];
  const source = await readFile(sourcePath, "utf8").catch(() => "");
  const light = paletteObject(source, "LIGHT") ?? paletteObject(source, "light");
  const dark = paletteObject(source, "DARK") ?? paletteObject(source, "dark");
  const direct = cssPalette(source);
  const themes: DshThemeAsset[] = [];
  const baseId = skin?.id || manifest.name || basename(pkgDir);
  const baseName = skin?.name || manifest.name || baseId;
  // A single extracted palette has no declared appearance — it must be read
  // off the background, not assigned to "light" because that is the first
  // iteration. That mislabelled every dark theme from the market as light.
  const directAppearance = direct ? appearanceOf(direct.page ?? direct.canvas) : undefined;
  for (const appearance of ["light", "dark"] as const) {
    const fallback = directAppearance ? (appearance === directAppearance ? direct : undefined) : direct;
    const palette = appearance === "light" ? light ?? fallback : dark ?? fallback;
    if (!palette) continue;
    const theme = buildTheme({
      // Most market packages already start with `dsh-`; prefixing blindly gave
      // ids like `dsh-dsh-cyber-green-theme-dark`.
      id: `${slug(baseId).startsWith("dsh-") ? "" : "dsh-"}${slug(baseId)}-${appearance}`,
      name: `${baseName} · ${appearance === "light" ? "Light" : "Dark"}`,
      appearance,
      palette,
    });
    if (theme) themes.push({ theme, source: sourcePath });
  }
  return themes;
}

/**
 * Light or dark, from the background colour.
 *
 * WCAG relative luminance, threshold at the midpoint. Used instead of naming a
 * default because a theme that says nothing about its appearance still has one,
 * and picking the first iteration order gets it wrong half the time.
 */
function appearanceOf(color: string | undefined): "light" | "dark" | undefined {
  if (!color) return undefined;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(color.trim());
  if (!hex) return undefined;
  const raw = hex[1]!;
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw.slice(0, 6);
  if (full.length !== 6) return undefined;
  const channel = (offset: number) => {
    const v = parseInt(full.slice(offset, offset + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  return luminance > 0.35 ? "light" : "dark";
}

function paletteObject(source: string, name: string): Record<string, string> | undefined {
  const match = new RegExp(
    `(?:const|let|var)\\s+${name}\\s*=\\s*\\{([\\s\\S]*?)\\n\\s*\\};?`,
  ).exec(source);
  if (!match) return undefined;
  const palette: Record<string, string> = {};
  for (const entry of match[1]!.matchAll(
    /([A-Za-z][\w]*)\s*:\s*['"](#[0-9a-fA-F]{3,8}|rgba?\([^'"]+\))['"]/g,
  )) {
    palette[entry[1]!] = entry[2]!;
  }
  return Object.keys(palette).length > 0 ? palette : undefined;
}

function cssPalette(source: string): Record<string, string> | undefined {
  const palette: Record<string, string> = {};
  const map: Record<string, string> = {
    "--dsw-alias-bg-base": "page",
    "--dsw-specific-sidebar-fill": "sidebar",
    "--dsw-alias-bg-layer-1": "card",
    "--dsw-specific-input-major": "input",
    "--dsw-alias-label-primary": "text",
    "--dsw-alias-label-secondary": "textSub",
    "--dsw-alias-border-l1": "border",
    "--dsw-alias-border-l2": "borderStrong",
    "--dsw-alias-label-tertiary": "textDim",
    "--dsw-alias-bg-layer-2": "cardAlt",
    "--dsw-alias-markdown-code-block": "codeBg",
    "--dsw-alias-interactive-bg-active": "selected",
    "--dsw-alias-brand-primary": "accent",
  };
  // Two shapes carry the same information:
  //   stylesheet      --dsw-alias-bg-base: #0b100e;
  //   JS object literal '--dsw-alias-bg-base': '#FBF7EF',
  // Theme packages use whichever suits them — dsh-cyber-green ships src/theme.css,
  // dsh-theme-holo keeps 98 tokens inside client.js. Matching only the first
  // made the second look like it had no palette at all.
  const shapes = [
    (token: string) => new RegExp(`${token}\\s*:\\s*([^;]+);`),
    (token: string) => new RegExp(`['"]${token}['"]\\s*:\\s*['"]([^'"]+)['"]`),
  ];
  for (const [token, key] of Object.entries(map)) {
    for (const build of shapes) {
      const match = build(token).exec(source);
      if (!match) continue;
      palette[key] = match[1]!.trim();
      break;
    }
  }
  return Object.keys(palette).length > 0 ? palette : undefined;
}

/**
 * Nudges a colour one step away from the canvas, for a surface that must read
 * as "above" it. `steps` is how many of those nudges to apply.
 *
 * Themes are free to ship only a base colour; the layers above it are implied.
 * Leaving them equal to the base is what makes an imported theme look flat, so
 * this synthesises the missing rungs instead.
 */
function shiftForLayer(color: string, appearance: "light" | "dark", steps: number): string {
  const rgb = parseRgb(color);
  if (!rgb) return color;
  // Light themes get slightly darker with height, dark themes slightly lighter.
  const delta = (appearance === "light" ? -1 : 1) * 5 * steps;
  return toHex({
    r: clamp(rgb.r + delta),
    g: clamp(rgb.g + delta),
    b: clamp(rgb.b + delta),
    a: rgb.a,
  });
}

/**
 * Returns `value`, or a nudged copy of it when that value is indistinguishable
 * from the surface below.
 *
 * "Indistinguishable" is literal equality here, not a perceptual distance: the
 * failure being fixed is a theme whose layer-1 token is the same string as its
 * base token, which produces a panel you cannot see.
 */
function distinct(
  value: string,
  below: string,
  appearance: "light" | "dark",
  steps: number,
): string {
  return value.trim().toLowerCase() === below.trim().toLowerCase()
    ? shiftForLayer(value, appearance, steps)
    : value;
}

/**
 * A border that actually reads stronger than the one it is derived from.
 *
 * DSH themes often declare a single border token; repeating it for the strong
 * slot removes the only cue that separates an active element from an idle one.
 */
function strongBorder(border: string | undefined, appearance: "light" | "dark"): string {
  if (!border) return appearance === "light" ? "#d4d4cc" : "#4a4a4a";
  const rgb = parseRgb(border);
  if (!rgb) return border;
  // Mostly about opacity: raise it, and darken/lighten the ink a little too so
  // it survives on an opaque background as well.
  const a = rgb.a === undefined ? 1 : Math.min(1, rgb.a * 2.4 + 0.12);
  const delta = appearance === "light" ? -18 : 18;
  return toHex({
    r: clamp(rgb.r + delta),
    g: clamp(rgb.g + delta),
    b: clamp(rgb.b + delta),
    a,
  });
}

/** A third text level, dimmer than the second. */
function dimmer(text: string | undefined, canvas: string | undefined, appearance: "light" | "dark"): string | undefined {
  if (!text) return undefined;
  const rgb = parseRgb(text);
  const back = parseRgb(canvas ?? (appearance === "light" ? "#ffffff" : "#000000"));
  if (!rgb || !back) return text;
  // Move 22% of the way from the text colour toward the background.
  const mix = (a: number, b: number) => Math.round(a + (b - a) * 0.22);
  return toHex({ r: mix(rgb.r, back.r), g: mix(rgb.g, back.g), b: mix(rgb.b, back.b), a: rgb.a });
}

function clamp(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

/** #rgb, #rrggbb, #rrggbbaa and rgb()/rgba() into channels. */
function parseRgb(color: string): { r: number; g: number; b: number; a?: number } | undefined {
  const value = color.trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value);
  if (hex) {
    const raw = hex[1]!;
    const expanded =
      raw.length === 3 || raw.length === 4
        ? raw
            .split("")
            .map((c) => c + c)
            .join("")
        : raw;
    if (expanded.length !== 6 && expanded.length !== 8) return undefined;
    const channel = (i: number) => parseInt(expanded.slice(i, i + 2), 16);
    return {
      r: channel(0),
      g: channel(2),
      b: channel(4),
      a: expanded.length === 8 ? channel(6) / 255 : undefined,
    };
  }
  const fn = /^rgba?\(([^)]+)\)$/i.exec(value);
  if (!fn) return undefined;
  const parts = fn[1]!.split(",").map((part) => Number.parseFloat(part.trim()));
  if (parts.length < 3 || parts.slice(0, 3).some((n) => Number.isNaN(n))) return undefined;
  return { r: parts[0]!, g: parts[1]!, b: parts[2]!, a: parts[3] };
}

function toHex(color: { r: number; g: number; b: number; a?: number }): string {
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  const base = `#${hex(color.r)}${hex(color.g)}${hex(color.b)}`;
  if (color.a === undefined || color.a >= 1) return base;
  return `${base}${hex(Math.round(Math.max(0, color.a) * 255))}`;
}


function buildTheme(input: {
  id: string;
  name: string;
  appearance: "light" | "dark";
  palette: Record<string, string>;
}): WorkbenchTheme | undefined {
  const p = input.palette;
  const page = p.page ?? p.canvas ?? (input.appearance === "light" ? "#f7f7f2" : "#1e1e1e");
  const card = p.card ?? p.panel ?? page;
  const text = p.text ?? (input.appearance === "light" ? "#252525" : "#e5e5e5");
  const accent = p.accent ?? (input.appearance === "light" ? "#397c68" : "#78b89e");
  const colors: Record<ThemeTokenName, string> = {
    canvas: page,
    sidebar: p.sidebar ?? page,
    // `panel` and `panelRaised` exist to sit above the canvas. Copying the
    // canvas into them flattens the whole layout — sidebar, editor and right
    // rail all read as one surface. Sources frequently do declare
    // `bg-layer-1 === bg-base`, so equality has to be checked, not assumed.
    panel: distinct(p.cardAlt ?? card, page, input.appearance, 1),
    panelRaised: distinct(p.input ?? p.cardAlt ?? card, page, input.appearance, 2),
    border: p.border ?? (input.appearance === "light" ? "#e5e5df" : "#3a3a3a"),
    // A strong border that equals the weak one means nothing reads as
    // emphasised. Derive it from the weak one rather than repeating it.
    borderStrong: p.borderStrong ?? strongBorder(p.border, input.appearance),
    text,
    textMuted: p.textSub ?? text,
    // Same trap as borderStrong: three text levels that collapse into two.
    // A theme that declares only one text colour still needs a third level, so
    // the fallback chain ends at the main text colour rather than undefined —
    // an undefined token fails schema validation and drops the whole theme.
    textDim:
      p.textDim ??
      dimmer(p.textSub ?? text, p.page ?? p.canvas, input.appearance) ??
      text,
    accent,
    accentContrast: p.btnText ?? (input.appearance === "light" ? "#ffffff" : "#1e1e1e"),
    accentSoft: alpha(accent, 0.16),
    success: p.success ?? (input.appearance === "light" ? "#2f9e44" : "#69db7c"),
    warning: p.warning ?? (input.appearance === "light" ? "#f59e0b" : "#f5ad31"),
    danger: p.danger ?? (input.appearance === "light" ? "#ec1313" : "#f25a5a"),
    codeBg: p.codeBg ?? p.input ?? shiftForLayer(page, input.appearance, 1),
    selection: p.selected ?? p.hover ?? alpha(accent, 0.12),
    shadow:
      input.appearance === "light" ? "rgba(37, 37, 37, 0.12)" : "rgba(0, 0, 0, 0.42)",
  };
  // Any token left undefined fails schema validation and the whole theme is
  // dropped with no visible error — it simply never appears in the list. Filling
  // from the canvas keeps a partially-specified source usable, and says so
  // loudly under the debug flag so the gap can be traced back to its token.
  for (const token of Object.keys(colors) as ThemeTokenName[]) {
    if (typeof colors[token] === "string" && colors[token].length > 0) continue;
    colors[token] = page;
    if (process.env.DSH_IMPORT_DEBUG) {
      console.warn(`[dsh-import] ${input.id}: no value for ${token}, fell back to the canvas`);
    }
  }
  const parsed = parseWorkbenchTheme({
    id: input.id,
    name: input.name,
    appearance: input.appearance,
    colors,
  });
  if (!parsed.ok) {
    if (process.env.DSH_IMPORT_DEBUG) {
      console.warn(`[dsh-import] ${input.id} rejected: ${parsed.errors.join("; ")}`);
    }
    return undefined;
  }
  return parsed.theme;
}

function alpha(color: string, opacity: number): string {
  const match = /^#([0-9a-fA-F]{6})$/.exec(color.trim());
  if (!match) return color;
  const value = Number.parseInt(match[1]!, 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${opacity})`;
}
