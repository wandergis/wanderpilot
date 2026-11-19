import { z } from "zod";

export const THEME_TOKENS = [
  "canvas",
  "sidebar",
  "panel",
  "panelRaised",
  "border",
  "borderStrong",
  "text",
  "textMuted",
  "textDim",
  "accent",
  "accentContrast",
  "accentSoft",
  "success",
  "warning",
  "danger",
  "codeBg",
  "selection",
  "shadow",
] as const;

export type ThemeTokenName = (typeof THEME_TOKENS)[number];

export interface ThemeTypography {
  ui?: string;
  mono?: string;
  display?: string;
}

export interface WorkbenchTheme {
  id: string;
  name: string;
  appearance: "dark" | "light";
  colors: Record<ThemeTokenName, string>;
  typography?: ThemeTypography;
  source?: "builtin" | "plugin" | "pi" | "ghostty";
  pluginId?: string;
}

/** Theme a fresh profile starts on, and the fallback when a stored theme disappears. */
export const DEFAULT_THEME_ID = "github-light";

export const EMERGENCY_THEME: WorkbenchTheme = {
  id: "workbench-emergency",
  name: "Emergency Graphite",
  appearance: "dark",
  source: "builtin",
  colors: {
    canvas: "#14120f",
    sidebar: "#181612",
    panel: "#1d1a16",
    panelRaised: "#24201b",
    border: "rgba(236, 226, 209, 0.09)",
    borderStrong: "rgba(236, 226, 209, 0.18)",
    text: "#ece5d8",
    textMuted: "#a49b8c",
    textDim: "#746c60",
    accent: "#de7a45",
    accentContrast: "#1c140e",
    accentSoft: "rgba(222, 122, 69, 0.15)",
    success: "#7fa463",
    warning: "#d3a24d",
    danger: "#d56a60",
    codeBg: "#171410",
    selection: "rgba(222, 122, 69, 0.16)",
    shadow: "rgba(0, 0, 0, 0.42)",
  },
  typography: {
    ui: '"IBM Plex Sans", sans-serif',
    mono: '"IBM Plex Mono", monospace',
    display: '"Instrument Serif", serif',
  },
};

const colorSchema = z
  .string()
  .min(1)
  .refine((value) => isColorLike(value), "must be a hex, rgb/hsl or CSS color token");

const themeSchema = z.object({
  id: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9._-]*$/, "theme id must be lowercase"),
  name: z.string().min(1).max(80),
  appearance: z.enum(["dark", "light"]),
  colors: z.object(
    Object.fromEntries(THEME_TOKENS.map((token) => [token, colorSchema])) as Record<
      ThemeTokenName,
      typeof colorSchema
    >,
  ),
  typography: z
    .object({
      ui: z.string().optional(),
      mono: z.string().optional(),
      display: z.string().optional(),
    })
    .optional(),
});

export interface ThemeParseResult {
  ok: boolean;
  theme?: WorkbenchTheme;
  errors: string[];
}

export function parseWorkbenchTheme(input: unknown): ThemeParseResult {
  const parsed = themeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    };
  }
  return { ok: true, theme: parsed.data as WorkbenchTheme, errors: [] };
}

export function themeToCssVars(theme: WorkbenchTheme): Record<string, string> {
  const vars: Record<string, string> = {
    "--theme-appearance": theme.appearance,
  };
  for (const token of THEME_TOKENS) {
    vars[`--color-${kebab(token)}`] = theme.colors[token];
  }
  if (theme.typography?.ui) vars["--font-ui"] = theme.typography.ui;
  if (theme.typography?.mono) vars["--font-mono"] = theme.typography.mono;
  if (theme.typography?.display) vars["--font-display"] = theme.typography.display;
  return vars;
}

/**
 * Pi TUI themes use 51 terminal colors. We preserve them by converting the
 * semantic set into workbench tokens, including 256-color and variable refs.
 */
export function piThemeToWorkbench(
  input: unknown,
  options: { fallbackAppearance?: "dark" | "light" } = {},
): ThemeParseResult {
  if (!input || typeof input !== "object") {
    return { ok: false, errors: ["pi theme must be an object"] };
  }
  const raw = input as {
    name?: unknown;
    vars?: Record<string, string | number>;
    colors?: Record<string, string | number>;
  };
  if (typeof raw.name !== "string" || !raw.colors) {
    return { ok: false, errors: ["pi theme needs name and colors"] };
  }

  const vars = raw.vars ?? {};
  const color = (token: string, fallback: string): string => {
    const value = raw.colors?.[token];
    if (value === undefined || value === "") return fallback;
    return resolveThemeColor(value, vars, fallback);
  };

  const userBg = color("userMessageBg", options.fallbackAppearance === "light" ? "#f2eee5" : "#1d1b18");
  const appearance =
    options.fallbackAppearance ?? (luminance(userBg) > 0.58 ? "light" : "dark");
  const isLight = appearance === "light";

  const theme: WorkbenchTheme = {
    id: `pi-${slug(raw.name)}`,
    name: `${raw.name} (Pi)`,
    appearance,
    source: "pi",
    colors: {
      canvas: shift(userBg, isLight ? 0.035 : -0.025),
      sidebar: shift(userBg, isLight ? 0.018 : -0.012),
      panel: userBg,
      panelRaised: color("selectedBg", shift(userBg, isLight ? 0.045 : 0.035)),
      border: color("borderMuted", withAlpha(color("border", "#4a453c"), 0.55)),
      borderStrong: color("border", "#5b554b"),
      text: color("text", isLight ? "#201d19" : "#eae4d9"),
      textMuted: color("muted", isLight ? "#6f685e" : "#a49c8f"),
      textDim: color("dim", isLight ? "#8f877b" : "#736c61"),
      accent: color("accent", "#d97843"),
      accentContrast: isLight ? "#fffaf2" : "#1b1510",
      accentSoft: withAlpha(color("accent", "#d97843"), 0.16),
      success: color("success", "#78a35c"),
      warning: color("warning", "#d1a047"),
      danger: color("error", "#d3665c"),
      codeBg: color("toolPendingBg", shift(userBg, isLight ? 0.025 : -0.02)),
      selection: color("selectedBg", shift(userBg, isLight ? 0.05 : 0.04)),
      shadow: isLight ? "rgba(46, 38, 25, 0.12)" : "rgba(0, 0, 0, 0.42)",
    },
    typography: {
      ui: '"IBM Plex Sans", sans-serif',
      mono: '"IBM Plex Mono", monospace',
      display: '"Instrument Serif", serif',
    },
  };
  return { ok: true, theme, errors: [] };
}

export function resolveThemeColor(
  value: string | number,
  vars: Record<string, string | number> = {},
  fallback = "#000000",
): string {
  if (typeof value === "number") return xterm256ToHex(value);
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith("#")) return trimmed;
  if (/^(rgba?|hsla?|oklch|color)\(/i.test(trimmed)) return trimmed;
  const variable = vars[trimmed];
  if (variable !== undefined) return resolveThemeColor(variable, vars, fallback);
  return trimmed;
}

export function xterm256ToHex(index: number): string {
  if (index < 0 || index > 255 || !Number.isInteger(index)) return "#000000";
  const base = [
    "#000000",
    "#800000",
    "#008000",
    "#808000",
    "#000080",
    "#800080",
    "#008080",
    "#c0c0c0",
    "#808080",
    "#ff0000",
    "#00ff00",
    "#ffff00",
    "#0000ff",
    "#ff00ff",
    "#00ffff",
    "#ffffff",
  ];
  if (index < 16) return base[index]!;
  if (index < 232) {
    const n = index - 16;
    const steps = [0, 95, 135, 175, 215, 255];
    return rgbToHex(steps[Math.floor(n / 36)]!, steps[Math.floor((n % 36) / 6)]!, steps[n % 6]!);
  }
  const level = 8 + (index - 232) * 10;
  return rgbToHex(level, level, level);
}

function isColorLike(value: string): boolean {
  return (
    /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value) ||
    /^(rgba?|hsla?|oklch|color)\(/i.test(value) ||
    /^[a-z][a-z0-9-]*$/i.test(value)
  );
}

function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function parseHex(hex: string): [number, number, number] {
  const cleaned = hex.replace("#", "");
  if (cleaned.length === 3) {
    return [
      Number.parseInt(cleaned[0]! + cleaned[0]!, 16),
      Number.parseInt(cleaned[1]! + cleaned[1]!, 16),
      Number.parseInt(cleaned[2]! + cleaned[2]!, 16),
    ];
  }
  if (cleaned.length >= 6) {
    return [
      Number.parseInt(cleaned.slice(0, 2), 16),
      Number.parseInt(cleaned.slice(2, 4), 16),
      Number.parseInt(cleaned.slice(4, 6), 16),
    ];
  }
  return [0, 0, 0];
}

function shift(hex: string, amount: number): string {
  const [r, g, b] = parseHex(hex);
  const apply = (channel: number) => {
    const value = amount >= 0 ? channel + (255 - channel) * amount : channel * (1 + amount);
    return Math.max(0, Math.min(255, Math.round(value)));
  };
  return rgbToHex(apply(r), apply(g), apply(b));
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function kebab(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}
