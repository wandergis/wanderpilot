import { describe, expect, it } from "vitest";

/**
 * The placement rule, extracted so it can be checked without a browser.
 *
 * Mirrors `placeCard` in the browser panel. The bug it fixes: the old version
 * only clamped `left`, so a target above the fold produced a negative `top` and
 * the comment box became unreachable.
 */
function placeCard(
  rect: { top: number; bottom: number; left: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
): { top: number; left: number } {
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const gap = 8;
  const margin = 4;
  const below = rect.bottom + gap;
  const above = rect.top - size.height - gap;
  const preferred = below + size.height <= viewport.height - margin ? below : above;
  return {
    top: clamp(preferred, margin, Math.max(margin, viewport.height - size.height - margin)),
    left: clamp(rect.left, margin, viewport.width - size.width - margin),
  };
}

describe("placeCard", () => {
  it("puts the box below the target when there is room", () => {
    const out = placeCard({ top: 100, bottom: 130, left: 40 }, { width: 240, height: 34 }, { width: 800, height: 600 });
    expect(out.top).toBe(138);
  });

  it("puts it above when the target is near the bottom", () => {
    const out = placeCard({ top: 560, bottom: 590, left: 40 }, { width: 240, height: 34 }, { width: 800, height: 600 });
    expect(out.top).toBe(518);
  });

  it("keeps it on screen when the target is above the fold", () => {
    // The reported bug: a tall element or a scrolled view leaves top negative.
    const out = placeCard({ top: -300, bottom: -260, left: 40 }, { width: 240, height: 34 }, { width: 800, height: 600 });
    expect(out.top).toBeGreaterThanOrEqual(4);
    expect(out.top + 34).toBeLessThanOrEqual(600);
  });

  it("keeps it on screen when the target is below the fold", () => {
    const out = placeCard({ top: 900, bottom: 930, left: 40 }, { width: 240, height: 34 }, { width: 800, height: 600 });
    expect(out.top + 34).toBeLessThanOrEqual(600);
  });

  it("clamps horizontally without pushing it off the right edge", () => {
    const out = placeCard({ top: 100, bottom: 130, left: 780 }, { width: 240, height: 34 }, { width: 800, height: 600 });
    expect(out.left).toBe(556);
  });

  it("never returns a negative position", () => {
    const out = placeCard({ top: -1000, bottom: -900, left: -50 }, { width: 240, height: 34 }, { width: 800, height: 600 });
    expect(out.top).toBeGreaterThanOrEqual(0);
    expect(out.left).toBeGreaterThanOrEqual(0);
  });
});
