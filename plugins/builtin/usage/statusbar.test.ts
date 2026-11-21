import { describe, expect, it } from "vitest";
// @ts-expect-error plugin modules ship as plain ESM, outside the workspace tsconfig
import { formatChipTokens } from "./ui/statusbar.mjs";

/**
 * The chip sits in a row of 9.5px readouts, so the number has to stay short.
 * These assertions pin the boundaries where the unit changes.
 */
describe("formatChipTokens", () => {
  it("scales to k and M", () => {
    expect(formatChipTokens(999)).toBe("999");
    expect(formatChipTokens(1234)).toBe("1.2k");
    expect(formatChipTokens(162_000)).toBe("162k");
    expect(formatChipTokens(1_234_567)).toBe("1.2M");
    expect(formatChipTokens(12_000_000)).toBe("12M");
    expect(formatChipTokens(123_456_789)).toBe("123M");
  });

  it("never renders a fractional token count", () => {
    // "3.7 tokens" is nonsense; below a thousand the number is exact.
    expect(formatChipTokens(37)).toBe("37");
    expect(formatChipTokens(1000)).toBe("1.0k");
  });

  it("handles zero and junk by reporting zero", () => {
    // The caller hides the chip at zero, so this only guards the formatter.
    expect(formatChipTokens(0)).toBe("0");
    expect(formatChipTokens(undefined)).toBe("0");
    expect(formatChipTokens(-5)).toBe("0");
    expect(formatChipTokens(Number.NaN)).toBe("0");
  });
});
