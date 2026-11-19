export const STICK_THRESHOLD_PX = 24;

export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

export function distanceFromBottom(metrics: ScrollMetrics): number {
  return Math.max(0, metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight);
}

/**
 * Streaming grows the content between frames, so "at the bottom" has to be a
 * tight band; a wide threshold keeps re-pinning a reader who scrolled up a bit.
 */
export function sticksToBottom(
  metrics: ScrollMetrics,
  threshold = STICK_THRESHOLD_PX,
): boolean {
  return distanceFromBottom(metrics) <= threshold;
}

/**
 * An upward wheel gesture is explicit intent to leave the tail, even when the
 * viewport has not cleared the threshold yet. Downward scrolling alone never
 * re-pins; reaching the bottom still does that through `sticksToBottom`.
 */
export function nextFollow(previous: boolean, deltaY: number): boolean {
  return deltaY < 0 ? false : previous;
}
