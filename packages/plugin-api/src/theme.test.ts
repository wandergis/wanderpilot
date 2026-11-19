import { describe, expect, it } from "vitest";
import {
  parseWorkbenchTheme,
  piThemeToWorkbench,
  resolveThemeColor,
  THEME_TOKENS,
  themeToCssVars,
  xterm256ToHex,
} from "./theme";

const colors = Object.fromEntries(THEME_TOKENS.map((token) => [token, "#112233"]));

describe("workbench theme tokens", () => {
  it("parses a complete theme and emits css variables", () => {
    const withAlpha = { ...colors, border: "rgba(10, 20, 30, 0.18)", shadow: "hsla(0, 0%, 0%, 0.4)" };
    const result = parseWorkbenchTheme({
      id: "carbon",
      name: "Carbon",
      appearance: "dark",
      colors: withAlpha,
    });
    expect(result.ok).toBe(true);
    const vars = themeToCssVars(result.theme!);
    expect(vars["--color-accent"]).toBe("#112233");
    expect(vars["--color-panel-raised"]).toBe("#112233");
    expect(vars["--theme-appearance"]).toBe("dark");
    expect(vars["--color-border"]).toBe("rgba(10, 20, 30, 0.18)");
  });

  it("rejects themes with missing tokens", () => {
    const incomplete = { ...colors };
    delete (incomplete as Record<string, string>).accent;
    const result = parseWorkbenchTheme({
      id: "broken",
      name: "Broken",
      appearance: "dark",
      colors: incomplete,
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("accent");
  });
});

describe("pi theme compatibility", () => {
  it("resolves variable and xterm references", () => {
    expect(resolveThemeColor("primary", { primary: "#00aaff" })).toBe("#00aaff");
    expect(xterm256ToHex(196)).toBe("#ff0000");
    expect(xterm256ToHex(244)).toBe("#808080");
  });

  it("converts a native pi theme into workbench tokens", () => {
    const result = piThemeToWorkbench({
      name: "Solarized",
      vars: { primary: "#268bd2", gray: 242 },
      colors: {
        accent: "primary",
        border: "primary",
        borderMuted: "gray",
        success: "#859900",
        error: "#dc322f",
        warning: "#b58900",
        muted: "gray",
        dim: 240,
        text: "",
        userMessageBg: "#fdf6e3",
        selectedBg: "#eee8d5",
        toolPendingBg: "#eee8d5",
      },
    });
    expect(result.ok).toBe(true);
    expect(result.theme?.appearance).toBe("light");
    expect(result.theme?.colors.accent).toBe("#268bd2");
    expect(result.theme?.colors.panel).toBe("#fdf6e3");
    expect(result.theme?.id).toBe("pi-solarized");
    expect(result.theme?.colors.text).toBe("#201d19");
  });
});
