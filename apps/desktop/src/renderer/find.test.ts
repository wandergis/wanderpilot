import { describe, expect, it } from "vitest";
import { findRanges, stepMatch } from "./find";

describe("findRanges", () => {
  it("matches case-insensitively and ignores surrounding spaces in the query", () => {
    expect(findRanges("WanderPilot workspace", "  work ")).toEqual([
      { start: 12, end: 16 },
    ]);
  });

  it("returns every non-overlapping hit in order", () => {
    expect(findRanges("tool tool TOOL", "tool")).toEqual([
      { start: 0, end: 4 },
      { start: 5, end: 9 },
      { start: 10, end: 14 },
    ]);
  });

  it("does not overlap repeated characters", () => {
    expect(findRanges("aaaa", "aa")).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
  });

  it("returns nothing for an empty query", () => {
    expect(findRanges("anything", "   ")).toEqual([]);
  });
});

describe("stepMatch", () => {
  it("wraps forward and backward", () => {
    expect(stepMatch(2, 3, 1)).toBe(0);
    expect(stepMatch(0, 3, -1)).toBe(2);
  });

  it("starts at the first or last hit when nothing is current", () => {
    expect(stepMatch(-1, 4, 1)).toBe(0);
    expect(stepMatch(-1, 4, -1)).toBe(3);
  });

  it("reports no match when the list is empty", () => {
    expect(stepMatch(-1, 0, 1)).toBe(-1);
  });
});
