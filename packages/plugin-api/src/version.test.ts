import { describe, expect, it } from "vitest";
import { compareVersions, isApiVersionCompatible, satisfiesVersion } from "./version.mjs";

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

describe("isApiVersionCompatible", () => {
  it("runs a plugin written for the current API", () => {
    expect(isApiVersionCompatible("1.0", "1.0")).toBe(true);
  });

  it("runs an older plugin on a newer host in the same major", () => {
    // The regression this replaces: `1.0 !== 1.1` rejected every plugin in the
    // wild the moment the host added a feature, turning an additive change into
    // a breaking one.
    expect(isApiVersionCompatible("1.0", "1.1")).toBe(true);
    expect(isApiVersionCompatible("1.0", "1.9")).toBe(true);
    expect(isApiVersionCompatible("1.3", "1.4")).toBe(true);
  });

  it("refuses a plugin that needs a newer API than the host has", () => {
    expect(isApiVersionCompatible("1.1", "1.0")).toBe(false);
    expect(isApiVersionCompatible("1.2", "1.1")).toBe(false);
    expect(isApiVersionCompatible("1.0", "0.9")).toBe(false);
  });

  it("refuses across a major bump in either direction", () => {
    // A major bump is where removals are allowed, so neither side can promise
    // the other's contract survives. 2.0 is numerically greater than 1.0 and
    // still must not accept a 1.x plugin.
    expect(isApiVersionCompatible("2.0", "1.9")).toBe(false);
    expect(isApiVersionCompatible("1.0", "2.0")).toBe(false);
    expect(isApiVersionCompatible("2.0", "2.0")).toBe(true);
  });

  it("treats a missing minor as zero", () => {
    expect(isApiVersionCompatible("1", "1.0")).toBe(true);
    expect(isApiVersionCompatible("1", "1.2")).toBe(true);
  });

  it("ignores a v prefix and a pre-release suffix", () => {
    expect(isApiVersionCompatible("v1.0", "1.0")).toBe(true);
    expect(isApiVersionCompatible("1.0", "1.1-beta.2")).toBe(true);
  });

  it("rejects a value that is not a version at all", () => {
    expect(isApiVersionCompatible("latest", "1.0")).toBe(false);
    expect(isApiVersionCompatible("1.0", "")).toBe(false);
  });
});
