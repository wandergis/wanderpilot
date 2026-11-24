import { describe, expect, it } from "vitest";
import { DSH_THEME_BRIDGE, dshThemeBridgeCss } from "./dsh-theme-bridge";

describe("dsh theme bridge", () => {
  it("maps our tokens to dsh names, not the other way round", () => {
    // The direction is the whole design. Pointing dsw -> color would mean the
    // plugin's palette stops mattering the moment it switches themes at runtime;
    // pointing color -> dsw keeps the plugin in charge.
    const css = dshThemeBridgeCss();
    expect(css).toContain("--color-canvas: var(--dsw-alias-bg-base");
    expect(css).not.toContain("--dsw-alias-bg-base:");
  });

  it("writes on body, because that is where dsh writes its palette", () => {
    // On :root the var() lookups resolve against <html>, which cannot see a
    // property defined on <body>. Every value falls through to currentColor and
    // the whole interface turns black — measured, not theorised.
    expect(dshThemeBridgeCss().startsWith("body {")).toBe(true);
  });

  it("falls back through the chain so one supplied name still colours the rest", () => {
    // A theme that only sets bg-base should still give canvas, panel and sidebar
    // a colour. var(--a, var(--b, currentColor)) is what makes that work.
    const css = dshThemeBridgeCss();
    const canvas = css.split("\n").find((line) => line.includes("--color-canvas"));
    expect(canvas).toContain("--dsw-alias-bg-base");
    expect(canvas).toContain("--dsw-alias-bg-layer-1");
    expect(canvas).toContain("currentColor");
  });

  it("covers exactly our tokens, so nothing is left pointing at nothing", () => {
    // Every mapping must produce a declaration; a token in the table with no
    // output would silently keep its hard-coded value under a plugin theme.
    const css = dshThemeBridgeCss();
    for (const token of Object.keys(DSH_THEME_BRIDGE)) {
      const name = `--color-${token.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
      expect(css).toContain(`${name}:`);
    }
  });

  it("marks every declaration important, so it beats the theme block", () => {
    // Our own :root block writes the same names. Without !important the winner
    // depends on which stylesheet the browser parsed first.
    const declarations = dshThemeBridgeCss()
      .split("\n")
      .filter((line) => line.includes("--color-"));
    expect(declarations.length).toBeGreaterThan(0);
    for (const line of declarations) expect(line).toContain("!important");
  });
});