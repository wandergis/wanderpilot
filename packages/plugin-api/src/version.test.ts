import { describe, expect, it } from "vitest";
import { compareVersions, satisfiesVersion } from "./version";

describe("satisfiesVersion", () => {
  it("compares dotted versions", () => {
    expect(compareVersions([1, 2, 3], [1, 2, 3])).toBe(0);
    expect(compareVersions([1, 3], [1, 2, 9])).toBeGreaterThan(0);
    expect(compareVersions([0, 1], [1, 0, 0])).toBeLessThan(0);
  });

  it("supports caret, tilde and comparison ranges", () => {
    expect(satisfiesVersion("^1.2.0", "1.9.0")).toBe(true);
    expect(satisfiesVersion("^1.2.0", "2.0.0")).toBe(false);
    expect(satisfiesVersion("~1.2.0", "1.2.9")).toBe(true);
    expect(satisfiesVersion("~1.2.0", "1.3.0")).toBe(false);
    expect(satisfiesVersion(">=0.1.0", "0.1.0")).toBe(true);
    expect(satisfiesVersion("<1.0.0", "0.9.9")).toBe(true);
  });

  it("treats an invalid range as unsatisfied", () => {
    expect(satisfiesVersion("latest", "1.0.0")).toBe(false);
  });
});
