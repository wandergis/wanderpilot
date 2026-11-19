import { describe, expect, it } from "vitest";
import { evaluateWhen } from "./menus";

describe("evaluateWhen", () => {
  it("treats an empty clause as visible", () => {
    expect(evaluateWhen(undefined, {})).toBe(true);
    expect(evaluateWhen("  ", {})).toBe(true);
  });

  it("evaluates bare keys with truthiness rules", () => {
    expect(evaluateWhen("hasSelection", { hasSelection: true })).toBe(true);
    expect(evaluateWhen("hasSelection", { hasSelection: false })).toBe(false);
    expect(evaluateWhen("hasSelection", {})).toBe(false);
    expect(evaluateWhen("count", { count: 0 })).toBe(false);
  });

  it("compares strings and numbers", () => {
    expect(evaluateWhen("resourceExt == '.md'", { resourceExt: ".md" })).toBe(true);
    expect(evaluateWhen("resourceExt != '.md'", { resourceExt: ".md" })).toBe(false);
    expect(evaluateWhen("count >= 3", { count: 4 })).toBe(true);
  });

  it("supports boolean composition and negation", () => {
    const context = { resourceExt: ".md", hasSelection: true };
    expect(evaluateWhen("resourceExt == '.md' && hasSelection", context)).toBe(true);
    expect(evaluateWhen("resourceExt == '.ts' || hasSelection", context)).toBe(true);
    expect(evaluateWhen("!(resourceExt == '.ts')", context)).toBe(true);
    expect(evaluateWhen("(resourceExt == '.md' && !hasSelection)", context)).toBe(false);
  });

  it("matches regular expressions", () => {
    expect(evaluateWhen("resourceName =~ /^readme/i", { resourceName: "README.md" })).toBe(
      true,
    );
    expect(evaluateWhen("resourceExt =~ /^\\.(md|mdx)$/", { resourceExt: ".tsx" })).toBe(false);
  });

  it("throws on malformed clauses", () => {
    expect(() => evaluateWhen("resourceExt == ", {})).toThrow(/Invalid when clause/);
    expect(() => evaluateWhen("(hasSelection", {})).toThrow(/Invalid when clause/);
  });
});
