/**
 * Dragging the conversation sheet out of the way.
 *
 * With the inspector maximized the conversation sits over the bottom of the
 * panel as a floating sheet. It covers whatever the panel is showing there, and
 * until now the only escape was to collapse the whole sheet to a corner pill —
 * which loses the conversation. Dragging lets the user move it off the thing
 * they are reading and keep both.
 *
 * The drag writes a transform offset rather than left/top: the sheet stays
 * centred by CSS, and the offset is applied on top, so a window resize keeps it
 * where the layout says it belongs instead of stranding it at a stale pixel.
 */

export interface DragOffset {
  dx: number;
  dy: number;
}

export interface DragBounds {
  /** Sheet size. */
  width: number;
  height: number;
  /** Viewport size. */
  viewportWidth: number;
  viewportHeight: number;
  /** Where the sheet sits with no offset, in viewport coordinates. */
  baseLeft: number;
  baseTop: number;
  /** Keep this far from the window edges so it never looks clipped. */
  margin?: number;
}

/**
 * Clamps an offset so the sheet stays fully on screen.
 *
 * Without this, dragging hard to one side puts the sheet half outside the
 * window and there is no way to drag it back — the pointer would have to leave
 * the window first.
 */
export function clampOffset(offset: DragOffset, bounds: DragBounds): DragOffset {
  const margin = bounds.margin ?? 8;
  const minDx = margin - bounds.baseLeft;
  const maxDx = bounds.viewportWidth - margin - bounds.width - bounds.baseLeft;
  // Vertical room is measured from the sheet's resting place, which is already
  // near the bottom, so `dy` mostly points up (negative).
  const minDy = margin - bounds.baseTop;
  const maxDy = bounds.viewportHeight - margin - bounds.height - bounds.baseTop;
  return {
    dx: clamp(offset.dx, minDx, maxDx),
    dy: clamp(offset.dy, minDy, maxDy),
  };
}

function clamp(value: number, min: number, max: number): number {
  // A window smaller than the sheet makes min > max; the minimum wins so the
  // top-left corner stays reachable rather than the value becoming NaN.
  if (min > max) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * How far the pointer has moved since the drag started, with the offset it
 * began from added back in.
 */
export function offsetFromDrag(input: {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  origin: DragOffset;
  bounds: DragBounds;
}): DragOffset {
  return clampOffset(
    {
      dx: input.origin.dx + (input.currentX - input.startX),
      dy: input.origin.dy + (input.currentY - input.startY),
    },
    input.bounds,
  );
}

/** True when the sheet has been moved far enough to be worth keeping. */
export function isMoved(offset: DragOffset): boolean {
  return Math.abs(offset.dx) > 2 || Math.abs(offset.dy) > 2;
}