import { describe, expect, it } from "vitest";
import { TERMINAL_FONTS, resolveTerminalFont } from "./fonts.mjs";

describe("terminal font stack", () => {
  it("returns presets verbatim, ignoring surrounding whitespace", () => {
    expect(resolveTerminalFont("sf")).toBe(TERMINAL_FONTS.sf);
    expect(resolveTerminalFont("  nerd ")).toBe(TERMINAL_FONTS.nerd);
  });

  it("wraps a bare family name with the Nerd Font fallbacks", () => {
    expect(resolveTerminalFont("Fira Code")).toBe(
      '"Fira Code", "Symbols Nerd Font Mono", "Symbols Nerd Font", Menlo, monospace',
    );
  });

  it("uses a full CSS stack verbatim", () => {
    expect(resolveTerminalFont('"Foo", monospace')).toBe('"Foo", monospace');
  });

  it("falls back to the Nerd preset", () => {
    expect(resolveTerminalFont("")).toBe(TERMINAL_FONTS.nerd);
    expect(resolveTerminalFont(undefined)).toBe(TERMINAL_FONTS.nerd);
  });
});
