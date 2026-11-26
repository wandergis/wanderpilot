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

/**
 * Whether a scroll position change means the reader left the tail.
 *
 * Position alone cannot answer this while a turn is streaming: the content grows
 * every frame, so the view is constantly "behind" by more than the stick threshold
 * without anyone touching it. Deciding by position made `follow` flip itself off
 * mid-turn, and a sent message then landed a whole turn short of the bottom — only
 * "jump to latest" could bring it back.
 *
 * A decrease in scrollTop is the one thing content growth cannot produce, so it is
 * the signal that reads as intent. It also covers the scrollbar and keyboard, which
 * never raise a wheel event.
 */
export function leavesTail(previousTop: number, nextTop: number): boolean {
  return nextTop < previousTop - 2;
}
