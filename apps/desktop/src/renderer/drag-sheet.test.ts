import { describe, expect, it } from "vitest";
import { clampOffset, isMoved, offsetFromDrag, type DragBounds } from "./drag-sheet";

/** The measured resting geometry: 860×154 sheet centred in a 1480×940 window. */
const bounds = (over: Partial<DragBounds> = {}): DragBounds => ({
  width: 860,
  height: 154,
  viewportWidth: 1480,
  viewportHeight: 940,
  baseLeft: 310,
  baseTop: 764,
  margin: 8,
  ...over,
});

describe("clampOffset", () => {
  it("leaves a small move alone", () => {
    expect(clampOffset({ dx: 40, dy: -60 }, bounds())).toEqual({ dx: 40, dy: -60 });
  });

  it("stops the sheet at the left edge instead of letting it leave", () => {
    // Without the clamp a hard drag would put half the sheet off screen, and
    // there is no way to grab it back — the pointer has to stay in the window.
    const out = clampOffset({ dx: -1000, dy: 0 }, bounds());
    expect(out.dx).toBe(8 - 310);
  });

  it("stops at the right edge", () => {
    const out = clampOffset({ dx: 5000, dy: 0 }, bounds());
    expect(out.dx).toBe(1480 - 8 - 860 - 310);
  });

  it("stops at the top", () => {
    const out = clampOffset({ dx: 0, dy: -5000 }, bounds());
    expect(out.dy).toBe(8 - 764);
  });

  it("stops at the bottom", () => {
    const out = clampOffset({ dx: 0, dy: 5000 }, bounds());
    expect(out.dy).toBe(940 - 8 - 154 - 764);
  });

  it("keeps the top-left corner reachable in a window smaller than the sheet", () => {
    // min would exceed max here; returning the minimum keeps the corner
    // reachable rather than producing NaN or flipping the sign.
    const out = clampOffset({ dx: 0, dy: 0 }, bounds({ viewportWidth: 500, viewportHeight: 400 }));
    expect(Number.isFinite(out.dx)).toBe(true);
    expect(Number.isFinite(out.dy)).toBe(true);
  });
});

describe("offsetFromDrag", () => {
  it("adds the movement to where the drag started", () => {
    // A second drag must continue from the first one's result, not from zero.
    const out = offsetFromDrag({
      startX: 500,
      startY: 800,
      currentX: 560,
      currentY: 760,
      origin: { dx: 40, dy: -30 },
      bounds: bounds(),
    });
    expect(out).toEqual({ dx: 100, dy: -70 });
  });

  it("clamps mid-drag, not only at the end", () => {
    const out = offsetFromDrag({
      startX: 0,
      startY: 0,
      currentX: -9999,
      currentY: 0,
      origin: { dx: 0, dy: 0 },
      bounds: bounds(),
    });
    expect(out.dx).toBe(8 - 310);
  });
});

describe("isMoved", () => {
  it("treats a sub-pixel wobble as not moved", () => {
    // A click that registers as a 1px drag must not read as "the user moved it".
    expect(isMoved({ dx: 1, dy: -1 })).toBe(false);
  });

  it("notices a real move", () => {
    expect(isMoved({ dx: 30, dy: 0 })).toBe(true);
    expect(isMoved({ dx: 0, dy: -30 })).toBe(true);
  });
});