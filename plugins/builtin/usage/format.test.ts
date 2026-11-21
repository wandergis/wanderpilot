import { describe, expect, it } from "vitest";
// @ts-expect-error plugin modules ship as plain ESM, outside the workspace tsconfig
import { formatCost, formatTokens } from "./ui/usage.mjs";

describe("formatCost", () => {
  /**
   * Sub-cent amounts keep four decimals: a table where every cheap row reads
   * "<1¢" hides the ranking it exists to show.
   */
  it("keeps sub-cent amounts distinguishable", () => {
    expect(formatCost(0.000233)).toBe("$0.0002");
    expect(formatCost(0.0021)).toBe("$0.0021");
    // Different rows must not collapse to the same string.
    expect(formatCost(0.0004)).not.toBe(formatCost(0.003));
  });

  it("uses cents for the range people actually read", () => {
    expect(formatCost(0.012)).toBe("$0.01");
    expect(formatCost(2.4)).toBe("$2.40");
    expect(formatCost(9.999)).toBe("$10.00");
  });

  it("drops decimals once they stop mattering", () => {
    expect(formatCost(42.5)).toBe("$42.50");
    expect(formatCost(180)).toBe("$180");
    expect(formatCost(4500)).toBe("$4.5k");
  });

  it("never prints a price for nothing", () => {
    expect(formatCost(0)).toBe("$0");
    expect(formatCost(undefined)).toBe("$0");
    expect(formatCost(-1)).toBe("$0");
    expect(formatCost(Number.NaN)).toBe("$0");
  });
});

describe("formatTokens", () => {
  it("scales to k and M", () => {
    expect(formatTokens(999)).toBe("999");
    expect(formatTokens(1234)).toBe("1.2k");
    expect(formatTokens(49_152)).toBe("49k");
    expect(formatTokens(1_234_567)).toBe("1.23M");
    expect(formatTokens(12_000_000)).toBe("12.0M");
    expect(formatTokens(123_456_789)).toBe("123M");
  });

  it("handles zero and junk", () => {
    expect(formatTokens(0)).toBe("0");
    expect(formatTokens(undefined)).toBe("0");
    expect(formatTokens(-5)).toBe("0");
  });
});