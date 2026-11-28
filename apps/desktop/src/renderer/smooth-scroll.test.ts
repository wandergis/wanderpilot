import { describe, expect, it } from "vitest";
import { scrollDuration, scrollPosition } from "./smooth-scroll";

describe("scrollDuration", () => {
  it("never goes below the minimum, however small the jump", () => {
    // A 4 px correction still needs a frame or two, or it reads as a flicker.
    expect(scrollDuration(4)).toBe(90);
  });

  it("caps at the maximum for a full-height jump", () => {
    expect(scrollDuration(900)).toBe(260);
    expect(scrollDuration(5000)).toBe(260);
  });

  it("scales between the two", () => {
    const small = scrollDuration(200);
    const large = scrollDuration(600);
    expect(small).toBeGreaterThan(90);
    expect(small).toBeLessThan(large);
    expect(large).toBeLessThanOrEqual(260);
  });
});

describe("scrollPosition", () => {
  it("starts where it began and ends exactly at the target", () => {
    expect(scrollPosition(0, 1000, 0)).toBe(0);
    expect(scrollPosition(0, 1000, 1)).toBe(1000);
  });

  it("eases out — most of the distance is covered early", () => {
    // The point of the curve: at the halfway mark well over half the distance is
    // behind you, so the tail of the scroll is the slow part.
    const halfway = scrollPosition(0, 1000, 0.5);
    expect(halfway).toBeGreaterThan(700);
    expect(halfway).toBeLessThan(1000);
  });

  it("is monotonic — never moves backwards mid-jump", () => {
    let previous = -1;
    for (let t = 0; t <= 1; t += 0.05) {
      const value = scrollPosition(0, 1000, t);
      expect(value).toBeGreaterThanOrEqual(previous);
      previous = value;
    }
  });

  it("handles an upward jump", () => {
    expect(scrollPosition(1000, 0, 0)).toBe(1000);
    expect(scrollPosition(1000, 0, 1)).toBe(0);
    expect(scrollPosition(1000, 0, 0.5)).toBeLessThan(300);
  });

  it("clamps progress outside 0..1", () => {
    expect(scrollPosition(0, 100, -0.5)).toBe(0);
    expect(scrollPosition(0, 100, 1.5)).toBe(100);
  });
});