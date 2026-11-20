/**
 * Terminal font presets shared by the terminal and the file code surfaces.
 * Keeping one map means the preview/editor cannot drift from the terminal.
 */
export const TERMINAL_FONTS = {
  plex: '"IBM Plex Mono", "SFMono-Regular", Menlo, monospace',
  sf: '"SFMono-Regular", Menlo, monospace',
  menlo: "Menlo, monospace",
  jetbrains: '"JetBrains Mono", Menlo, monospace',
  nerd: '"JetBrainsMono Nerd Font", "JetBrainsMonoNL Nerd Font", "Hack Nerd Font", "MesloLGS NF", "Symbols Nerd Font Mono", "Symbols Nerd Font", "JetBrains Mono", Menlo, monospace',
};

/** Human-readable names for the font picker. */
export const TERMINAL_FONT_NAMES = {
  nerd: "JetBrainsMono Nerd Font",
  plex: "IBM Plex Mono",
  sf: "SF Mono",
  menlo: "Menlo",
  jetbrains: "JetBrains Mono",
};

/** The preset used when nothing is configured. Matches the main-process default. */
export const DEFAULT_TERMINAL_FONT = "menlo";

/**
 * Stored values may be a preset key, a bare family name, or a full CSS stack.
 * A bare name keeps the Nerd Font fallbacks so powerline glyphs still render.
 */
export function resolveTerminalFont(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (TERMINAL_FONTS[raw]) return TERMINAL_FONTS[raw];
  if (raw.includes(",")) return raw;
  if (raw) {
    return `"${raw}", "Symbols Nerd Font Mono", "Symbols Nerd Font", Menlo, monospace`;
  }
  return TERMINAL_FONTS[DEFAULT_TERMINAL_FONT];
}
