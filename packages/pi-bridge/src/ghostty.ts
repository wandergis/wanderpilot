import { readFile, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { WorkbenchTheme } from "@pi-workbench/plugin-api";

/**
 * Ghostty theme files are plain `key = value` documents with a 16-color ANSI
 * palette. Users collect hundreds of them (iTerm, cmux and herdr all read the
 * same folders), so the appearance page treats them as an on-demand catalog
 * instead of registering every palette as a workbench theme.
 */
const XTERM = [
  "#000000",
  "#cd0000",
  "#00cd00",
  "#cdcd00",
  "#0000ee",
  "#cd00cd",
  "#00cdcd",
  "#e5e5e5",
  "#7f7f7f",
  "#ff0000",
  "#00ff00",
  "#ffff00",
  "#5c5cff",
  "#ff00ff",
  "#00ffff",
  "#ffffff",
];

export interface GhosttyPalette {
  name: string;
  background: string;
  foreground: string;
  selection: string;
  cursor: string;
  ansi: string[];
  src?: string;
}

const hex = (value: string): string | undefined => {
  let raw = value.trim().replace(/^["']|["']$/g, "").replace(/^#/, "");
  if (raw.length === 3) raw = [...raw].map((char) => char + char).join("");
  if (!/^[\da-f]{6}$/i.test(raw)) return undefined;
  return `#${raw.toLowerCase()}`;
};

const rgb = (color: string): [number, number, number] => [
  Number.parseInt(color.slice(1, 3), 16),
  Number.parseInt(color.slice(3, 5), 16),
  Number.parseInt(color.slice(5, 7), 16),
];

const toHex = (values: number[]): string =>
  `#${values.map((value) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0")).join("")}`;

const luminance = (color: string): number => {
  const [r, g, b] = rgb(color);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};

/** Moves `from` toward `to` by `amount` (0…1). */
const mix = (from: string, to: string, amount: number): string => {
  const a = rgb(from);
  const b = rgb(to);
  return toHex(a.map((value, index) => value + (b[index]! - value) * amount));
};

const alpha = (color: string, value: number): string => {
  const [r, g, b] = rgb(color);
  return `rgba(${r}, ${g}, ${b}, ${value})`;
};

const slug = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "theme";

/** Parses one Ghostty theme file; `undefined` when background/foreground are absent. */
export function parseGhosttyTheme(name: string, text: string): GhosttyPalette | undefined {
  const values = new Map<string, string>();
  const ansi = new Map<number, string>();
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    const key = trimmed.slice(0, index).trim();
    const raw = trimmed.slice(index + 1).trim();
    if (key === "palette" && raw.includes("=")) {
      const [slot, color] = raw.split("=", 2);
      const color6 = hex(color ?? "");
      const slotIndex = Number(slot?.trim());
      if (color6 && Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex < 16) {
        ansi.set(slotIndex, color6);
      }
      continue;
    }
    const color = hex(raw);
    if (color) values.set(key, color);
  }
  const background = values.get("background");
  const foreground = values.get("foreground");
  if (!background || !foreground) return undefined;
  return {
    name,
    background,
    foreground,
    selection: values.get("selection-background") ?? mix(background, foreground, 0.25),
    cursor: values.get("cursor-color") ?? foreground,
    ansi: Array.from({ length: 16 }, (_, index) => ansi.get(index) ?? XTERM[index]!),
  };
}

/**
 * herdr's theme-gallery mod caches the same palette as JSON
 * ({background, foreground, selection, cursor, ansi[]}); accept both files so
 * the curated gallery shows up before the full Ghostty collection.
 */
export function parseHerdrTheme(name: string, text: string): GhosttyPalette | undefined {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const background = typeof raw.background === "string" ? hex(raw.background) : undefined;
  const foreground = typeof raw.foreground === "string" ? hex(raw.foreground) : undefined;
  if (!background || !foreground) return undefined;
  const provided = Array.isArray(raw.ansi) ? raw.ansi : [];
  const ansi = Array.from(
    { length: 16 },
    (_, index) =>
      (typeof provided[index] === "string" ? hex(provided[index] as string) : undefined) ??
      XTERM[index]!,
  );
  const selection =
    typeof raw.selection === "string" ? hex(raw.selection) : undefined;
  return {
    name,
    background,
    foreground,
    selection: selection ?? mix(background, foreground, 0.25),
    cursor:
      (typeof raw.cursor === "string" ? hex(raw.cursor) : undefined) ?? foreground,
    ansi,
  };
}

const contrast = (a: string, b: string): number =>
  Math.abs(luminance(a) - luminance(b));

const tone = (
  background: string,
  foreground: string,
  palette: string[],
  primary: number,
  bright: number,
): string => {
  const base = palette[primary] ?? foreground;
  const vivid = palette[bright] ?? base;
  if (contrast(background, base) >= 0.3) return base;
  if (contrast(background, vivid) >= 0.3) return vivid;
  return foreground;
};

export function ghosttyThemeToWorkbench(palette: GhosttyPalette): WorkbenchTheme {
  const { background, foreground, ansi } = palette;
  const light = luminance(background) > 0.5;
  const accent = tone(background, foreground, ansi, 4, 12);
  const surface = (amount: number) => mix(background, foreground, amount);
  // ANSI color 0 is terminal ink, not a surface. Using it as `codeBg` painted
  // black code blocks and card bodies inside otherwise light palettes, so the
  // code surface stays a subtle tint of the palette background.
  const code = surface(light ? 0.06 : 0.05);
  return {
    id: `ghostty-${slug(palette.name)}`,
    name: palette.name,
    appearance: light ? "light" : "dark",
    source: "ghostty",
    colors: {
      canvas: background,
      sidebar: surface(0.03),
      panel: surface(0.045),
      panelRaised: surface(0.075),
      border: alpha(foreground, light ? 0.14 : 0.12),
      borderStrong: alpha(foreground, light ? 0.24 : 0.22),
      text: foreground,
      textMuted: mix(foreground, background, 0.34),
      textDim: mix(foreground, background, 0.56),
      accent,
      accentContrast: luminance(accent) > 0.58 ? "#101010" : "#ffffff",
      accentSoft: alpha(accent, 0.16),
      success: tone(background, foreground, ansi, 2, 10),
      warning: tone(background, foreground, ansi, 3, 11),
      danger: tone(background, foreground, ansi, 1, 9),
      codeBg: code,
      // List/selection surfaces sit under text everywhere; a translucent tint
      // reads well in both light and dark palettes, unlike the solid file value.
      selection: alpha(mix(background, palette.selection, 0.8), light ? 0.14 : 0.2),
      shadow: light ? "rgba(15, 18, 22, 0.12)" : "rgba(0, 0, 0, 0.45)",
    },
  };
}

/** Same search order as the Ghostty/CMUX/AiMux galleries: user themes win. */
export function ghosttyThemeDirs(options: {
  home?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
} = {}): string[] {
  const home = options.home ?? homedir();
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const dirs: string[] = [];
  if (env.GHOSTTY_RESOURCES_DIR) dirs.push(join(env.GHOSTTY_RESOURCES_DIR, "themes"));
  dirs.push(
    join(home, ".config", "herdr-app", "themes"),
    join(home, ".config", "ghostty", "themes"),
    join(home, "Library", "Application Support", "com.mitchellh.ghostty", "themes"),
    join(home, "Library", "Application Support", "la.sabaidev.aimux", "themes"),
    join(home, "Library", "Application Support", "com.cmuxterm.app", "themes"),
  );
  if (platform === "darwin") {
    dirs.push(
      "/Applications/Ghostty.app/Contents/Resources/ghostty/themes",
      "/Applications/AiMux.app/Contents/Resources/ghostty/themes",
      "/Applications/cmux.app/Contents/Resources/ghostty/themes",
    );
  }
  for (const data of (env.XDG_DATA_DIRS ?? "/usr/local/share:/usr/share").split(":")) {
    if (data) dirs.push(join(data, "ghostty", "themes"));
  }
  return dirs;
}

/** Scans every directory, first name wins, and returns themes sorted by name. */
export async function scanGhosttyThemes(options: {
  home?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  dirs?: string[];
} = {}): Promise<WorkbenchTheme[]> {
  const seen = new Set<string>();
  const themes: WorkbenchTheme[] = [];
  for (const dir of options.dirs ?? ghosttyThemeDirs(options)) {
    let entries: string[];
    try {
      entries = await readdir(dir);
    } catch {
      continue;
    }
    for (const entry of entries.sort()) {
      if (entry.startsWith(".")) continue;
      const key = entry.toLowerCase();
      if (seen.has(key)) continue;
      const path = join(dir, entry);
      let text: string;
      try {
        text = await readFile(path, "utf8");
      } catch {
        continue;
      }
      const palette = entry.toLowerCase().endsWith(".json")
        ? parseHerdrTheme(entry.replace(/\.json$/i, ""), text)
        : parseGhosttyTheme(entry, text);
      if (!palette) continue;
      seen.add(key);
      themes.push(ghosttyThemeToWorkbench(palette));
    }
  }
  return themes.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}
