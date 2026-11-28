import { describe, expect, it } from "vitest";
import { formatQuantity, formatTokenCount } from "./format.mjs";

/**
 * The two cases that used to disagree across the workbench are checked together
 * here, so a later change to one branch cannot silently break the other.
 */

describe("formatTokenCount", () => {
  it("renders a 1 MiB window as 1m, not 1.05M", () => {
    // 1048576 / 1e6 = 1.048576. A decimal-only formatter rounds that to 1.05,
    // which is what the overview panel used to show for a "1M" model.
    expect(formatTokenCount(1_048_576)).toBe("1m");
  });

  it("renders powers of two exactly", () => {
    // All real context windows, all quoted in kibi.
    expect(formatTokenCount(262_144)).toBe("256k");
    expect(formatTokenCount(202_752)).toBe("198k");
    expect(formatTokenCount(131_072)).toBe("128k");
    expect(formatTokenCount(65_536)).toBe("64k");
    expect(formatTokenCount(32_768)).toBe("32k");
  });

  it("renders round decimals exactly", () => {
    // Output limits are quoted in base ten, and must not drift.
    expect(formatTokenCount(1_000_000)).toBe("1m");
    expect(formatTokenCount(384_000)).toBe("384k");
    expect(formatTokenCount(64_000)).toBe("64k");
  });

  it("prefers the exact division when both scales round", () => {
    // 128000 / 1000 = 128 exactly; / 1024 = 125. The provider meant k, not ki.
    expect(formatTokenCount(128_000)).toBe("128k");
  });

  it("keeps a fractional million when there is no exact reading", () => {
    expect(formatTokenCount(1_500_000)).toBe("1.5m");
  });

  it("falls back to the raw number when nothing lands on a round scale", () => {
    expect(formatTokenCount(123_457)).toBe("123457");
  });

  it("returns an empty string for a missing value", () => {
    // Templates drop the unit rather than print "undefined".
    expect(formatTokenCount(undefined)).toBe("");
    expect(formatTokenCount(null)).toBe("");
    expect(formatTokenCount(0)).toBe("");
    expect(formatTokenCount(Number.NaN)).toBe("");
  });

  it("accepts a numeric string", () => {
    expect(formatTokenCount("1048576")).toBe("1m");
  });

  it("gives every preset window the label the provider itself uses", () => {
    // Guards the actual regression: one number rendered differently in different
    // panels. 1_048_576 and 1_000_000 both mean "1M" to a user — one is 1 MiB,
    // the other 1×10⁶ — so they share a label on purpose.
    const windows = [1_048_576, 1_000_000, 262_144, 202_752, 196_608, 131_072, 65_536];
    expect(windows.map(formatTokenCount)).toEqual([
      "1m",
      "1m",
      "256k",
      "198k",
      "192k",
      "128k",
      "64k",
    ]);
  });
});

describe("formatQuantity", () => {
  it("is base ten, unlike a token window", () => {
    // 1048576 tokens is 1 MiB, but 1048576 dollars is 1.05M dollars.
    expect(formatQuantity(1_048_576)).toBe("1.05m");
  });

  it("drops a trailing .0", () => {
    expect(formatQuantity(1_000_000)).toBe("1m");
    expect(formatQuantity(2_000_000)).toBe("2m");
  });

  it("scales down through k", () => {
    expect(formatQuantity(12_500)).toBe("12.5k");
    expect(formatQuantity(999)).toBe("999");
  });

  it("rounds to whole units above a hundred so the width stays stable", () => {
    expect(formatQuantity(123_400)).toBe("123k");
    expect(formatQuantity(456_000_000)).toBe("456m");
  });

  it("honours a unit divisor", () => {
    // Micro-dollars to dollars, used by the usage panel.
    expect(formatQuantity(4_000_000, { unit: 1_000_000 })).toBe("4");
  });

  it("carries a billions step, because a lifetime token total gets there", () => {
    expect(formatQuantity(1_500_000_000)).toBe("1.5b");
    expect(formatQuantity(162_456_789)).toBe("162m");
  });

  it("returns an empty string for zero or a non-number", () => {
    // Callers decide what an absent value looks like ("0", "—", nothing), so the
    // formatter must not pick one for them.
    expect(formatQuantity(0)).toBe("");
    expect(formatQuantity(undefined)).toBe("");
    expect(formatQuantity("abc")).toBe("");
  });
});