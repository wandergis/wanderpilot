import { describe, expect, it } from "vitest";
import {
  isMeaningfulDrag,
  markFromDrag,
  paintMarks,
  pointInImage,
  type Mark,
} from "./image-annotations";

const rect = { left: 100, top: 50, width: 400, height: 200 };

describe("pointInImage", () => {
  it("maps the image's corners to 0..1", () => {
    // Fractions, not pixels: the viewer zooms, and a mark stored in screen
    // pixels would drift away from the picture as soon as the scale changed.
    expect(pointInImage(100, 50, rect)).toEqual({ x: 0, y: 0 });
    expect(pointInImage(500, 250, rect)).toEqual({ x: 1, y: 1 });
  });

  it("maps the centre to 0.5/0.5", () => {
    expect(pointInImage(300, 150, rect)).toEqual({ x: 0.5, y: 0.5 });
  });

  it("clamps a drag that leaves the picture", () => {
    // Without clamping the mark would extend past the image and be cropped on
    // export, with nothing on screen to say part of it was lost.
    expect(pointInImage(9999, -9999, rect)).toEqual({ x: 1, y: 0 });
  });

  it("survives a zero-sized rect instead of dividing by zero", () => {
    expect(pointInImage(10, 10, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe("markFromDrag", () => {
  const base = { id: "m1", color: "#e5484d", width: 0.008 };
  const start = { x: 0.1, y: 0.1 };
  const end = { x: 0.6, y: 0.5 };

  it("keeps the two endpoints for an arrow", () => {
    const mark = markFromDrag({ ...base, kind: "arrow", start, end });
    expect(mark.points).toEqual([start, end]);
  });

  it("keeps the two corners for a rectangle", () => {
    const mark = markFromDrag({ ...base, kind: "rect", start, end });
    expect(mark.points).toEqual([start, end]);
  });

  it("keeps the whole path for a pen stroke", () => {
    const path = [start, { x: 0.3, y: 0.2 }, end];
    const mark = markFromDrag({ ...base, kind: "pen", start, end, path });
    expect(mark.points).toHaveLength(3);
  });

  it("falls back to the endpoints when a pen has no recorded path", () => {
    const mark = markFromDrag({ ...base, kind: "pen", start, end });
    expect(mark.points).toEqual([start, end]);
  });
});

describe("isMeaningfulDrag", () => {
  it("rejects a click that moved almost nothing", () => {
    expect(isMeaningfulDrag({ x: 0.5, y: 0.5 }, { x: 0.501, y: 0.5 })).toBe(false);
  });

  it("accepts a deliberate drag", () => {
    expect(isMeaningfulDrag({ x: 0.1, y: 0.1 }, { x: 0.4, y: 0.4 })).toBe(true);
  });
});

describe("paintMarks", () => {
  /** Records what a 2D context was asked to draw. */
  function recorder() {
    const calls: string[] = [];
    const ctx = {
      lineCap: "",
      lineJoin: "",
      lineWidth: 0,
      strokeStyle: "",
      fillStyle: "",
      beginPath: () => calls.push("begin"),
      moveTo: (x: number, y: number) => calls.push(`move:${Math.round(x)},${Math.round(y)}`),
      lineTo: (x: number, y: number) => calls.push(`line:${Math.round(x)},${Math.round(y)}`),
      closePath: () => calls.push("close"),
      stroke: () => calls.push("stroke"),
      fill: () => calls.push("fill"),
      strokeRect: (x: number, y: number, w: number, h: number) =>
        calls.push(`rect:${Math.round(x)},${Math.round(y)},${Math.round(w)},${Math.round(h)}`),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
  }

  const size = { width: 1000, height: 500 };

  it("scales fractional coordinates to image pixels", () => {
    const { ctx, calls } = recorder();
    const mark: Mark = {
      id: "a",
      kind: "rect",
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.5, y: 0.8 },
      ],
      color: "#fff",
      width: 0.008,
    };
    paintMarks(ctx, [mark], size);
    // x: 100..500, y: 100..400 at 1000×500.
    expect(calls).toContain("rect:100,100,400,300");
  });

  it("derives stroke width from the shorter side", () => {
    const { ctx } = recorder();
    paintMarks(
      ctx,
      [{ id: "a", kind: "rect", points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], color: "#fff", width: 0.01 }],
      size,
    );
    // 500 is the shorter side; 0.01 of it is 5px, regardless of the long side.
    expect(ctx.lineWidth).toBe(5);
  });

  it("skips a pen stroke with fewer than two points", () => {
    const { ctx, calls } = recorder();
    paintMarks(ctx, [{ id: "a", kind: "pen", points: [{ x: 0.5, y: 0.5 }], color: "#fff", width: 0.01 }], size);
    expect(calls).not.toContain("stroke");
  });

  it("draws an arrow as a shaft plus a filled head", () => {
    const { ctx, calls } = recorder();
    paintMarks(
      ctx,
      [{ id: "a", kind: "arrow", points: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }], color: "#fff", width: 0.008 }],
      size,
    );
    expect(calls).toContain("stroke");
    // The head is filled rather than stroked: at small widths two strokes read
    // as a smudge.
    expect(calls).toContain("fill");
    expect(calls).toContain("close");
  });
});