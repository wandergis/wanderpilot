import { describe, expect, it } from "vitest";
// @ts-expect-error plugin UI ships as plain ESM, outside the workspace tsconfig
import { isUsableRect, MIN_SELECTION, normalizeRect, toPagePoint } from "./region-select.mjs";

describe("normalizeRect", () => {
  it("keeps a down-right drag as it is", () => {
    expect(normalizeRect({ x: 10, y: 20 }, { x: 110, y: 90 })).toEqual({
      x: 10,
      y: 20,
      width: 100,
      height: 70,
    });
  });

  it("flips an up-left drag into positive bounds", () => {
    // Pointer drags run in any direction; a negative width would send the
    // capture clip somewhere else entirely.
    expect(normalizeRect({ x: 110, y: 90 }, { x: 10, y: 20 })).toEqual({
      x: 10,
      y: 20,
      width: 100,
      height: 70,
    });
  });

  it("handles a mixed direction", () => {
    expect(normalizeRect({ x: 100, y: 20 }, { x: 10, y: 90 })).toEqual({
      x: 10,
      y: 20,
      width: 90,
      height: 70,
    });
  });
});

describe("isUsableRect", () => {
  it("rejects a click", () => {
    expect(isUsableRect({ x: 0, y: 0, width: 1, height: 1 })).toBe(false);
  });

  it("rejects one that is wide but flat", () => {
    // A stray horizontal drag across the page must not capture a 0-height strip.
    expect(isUsableRect({ x: 0, y: 0, width: 400, height: MIN_SELECTION - 1 })).toBe(false);
  });

  it("accepts a real selection", () => {
    expect(isUsableRect({ x: 0, y: 0, width: 200, height: 120 })).toBe(true);
  });

  it("rejects nothing at all", () => {
    expect(isUsableRect(null)).toBe(false);
    expect(isUsableRect(undefined)).toBe(false);
  });
});

describe("toPagePoint", () => {
  const host = {
    getBoundingClientRect: () => ({ left: 50, top: 100, width: 400, height: 300 }),
  } as unknown as HTMLElement;

  it("measures from the host's origin", () => {
    expect(toPagePoint(150, 200, host)).toEqual({ x: 100, y: 100 });
  });

  it("clamps a pointer that leaves the host", () => {
    // The pointer can wander outside the panel, and a capture rect outside the
    // page is either clipped or lands on the wrong rows.
    expect(toPagePoint(-999, -999, host)).toEqual({ x: 0, y: 0 });
    expect(toPagePoint(9999, 9999, host)).toEqual({ x: 400, y: 300 });
  });
});
