/**
 * Drawing on an image: arrows, rectangles, and a highlighter stroke.
 *
 * Kept apart from the component so the geometry is testable without a canvas.
 * Every coordinate in a `Mark` is an image-space fraction (0..1), not a pixel:
 * the viewer shows the image at an arbitrary zoom, and a mark stored in screen
 * pixels would move when the user zooms. Fractions survive every scale and the
 * export just multiplies by the natural size.
 */

export type MarkKind = "arrow" | "rect" | "pen";

export interface Point {
  /** Fraction of the image width, 0..1. */
  x: number;
  /** Fraction of the image height, 0..1. */
  y: number;
}

export interface Mark {
  id: string;
  kind: MarkKind;
  /** Always at least two points: [start, end] for arrow/rect, a path for pen. */
  points: Point[];
  color: string;
  /** Fraction of the image's shorter side; keeps stroke weight consistent. */
  width: number;
}

/** Palette offered in the toolbar. Red first: comments usually mark a problem. */
export const MARK_COLORS = ["#e5484d", "#f5a524", "#30a46c", "#3b82f6", "#ffffff", "#1a1a1a"];

/** Stroke widths as a fraction of the shorter side. */
export const MARK_WIDTHS = [0.004, 0.008, 0.016];

/**
 * Converts a pointer position in the viewer to an image-space fraction.
 *
 * `rect` is where the image is drawn on screen. Clamping matters: the user may
 * drag past the edge, and a mark that escapes the picture would be cropped away
 * on export with no sign it existed.
 */
export function pointInImage(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): Point {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  return {
    x: clamp01((clientX - rect.left) / rect.width),
    y: clamp01((clientY - rect.top) / rect.height),
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Builds the mark a drag from `start` to `end` produces.
 *
 * Arrow and rectangle are defined by their two corners, so only the endpoints
 * matter; pen keeps the whole path.
 */
export function markFromDrag(input: {
  id: string;
  kind: MarkKind;
  start: Point;
  end: Point;
  path?: Point[];
  color: string;
  width: number;
}): Mark {
  if (input.kind === "pen") {
    return {
      id: input.id,
      kind: "pen",
      points: input.path && input.path.length > 0 ? input.path : [input.start, input.end],
      color: input.color,
      width: input.width,
    };
  }
  return {
    id: input.id,
    kind: input.kind,
    points: [input.start, input.end],
    color: input.color,
    width: input.width,
  };
}

/** A drag shorter than this (in fractions of the shorter side) is a mis-click. */
const MIN_DRAG = 0.004;

/** True when the drag is long enough to be a deliberate mark. */
export function isMeaningfulDrag(start: Point, end: Point): boolean {
  return Math.hypot(end.x - start.x, end.y - start.y) > MIN_DRAG;
}

export interface RenderSize {
  width: number;
  height: number;
}

/**
 * Draws every mark onto a 2D context sized to the image.
 *
 * The context is expected to already be scaled to the natural image size, so
 * all coordinates here are in image pixels. `shorter` converts the fractional
 * stroke width into pixels.
 */
export function paintMarks(
  ctx: CanvasRenderingContext2D,
  marks: Mark[],
  size: RenderSize,
): void {
  const shorter = Math.min(size.width, size.height);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const mark of marks) {
    ctx.strokeStyle = mark.color;
    ctx.fillStyle = mark.color;
    ctx.lineWidth = Math.max(1, mark.width * shorter);
    const points = mark.points.map((p) => ({ x: p.x * size.width, y: p.y * size.height }));
    if (mark.kind === "pen") {
      if (points.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
      ctx.stroke();
      continue;
    }
    const [start, end] = points;
    if (!start || !end) continue;
    if (mark.kind === "rect") {
      ctx.strokeRect(
        Math.min(start.x, end.x),
        Math.min(start.y, end.y),
        Math.abs(end.x - start.x),
        Math.abs(end.y - start.y),
      );
      continue;
    }
    drawArrow(ctx, start, end, ctx.lineWidth);
  }
}

/**
 * A line plus a solid triangular head.
 *
 * The head is drawn as a filled triangle rather than two strokes: at the
 * smaller widths the two-stroke version reads as a smudge.
 */
function drawArrow(
  ctx: CanvasRenderingContext2D,
  start: { x: number; y: number },
  end: { x: number; y: number },
  lineWidth: number,
): void {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const head = Math.max(8, lineWidth * 4);
  // Stop the shaft short of the tip so the line does not show through the head.
  const shaftX = end.x - Math.cos(angle) * head * 0.7;
  const shaftY = end.y - Math.sin(angle) * head * 0.7;
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(shaftX, shaftY);
  ctx.stroke();

  const spread = Math.PI / 7;
  ctx.beginPath();
  ctx.moveTo(end.x, end.y);
  ctx.lineTo(
    end.x - Math.cos(angle - spread) * head,
    end.y - Math.sin(angle - spread) * head,
  );
  ctx.lineTo(
    end.x - Math.cos(angle + spread) * head,
    end.y - Math.sin(angle + spread) * head,
  );
  ctx.closePath();
  ctx.fill();
}