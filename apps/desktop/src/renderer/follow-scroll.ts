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
 * Wheel intent, both directions.
 *
 * Upward means "let me read", and it does not wait for the viewport to clear the
 * threshold — the reader has decided.
 *
 * Downward alone does not resume following, though. While a reply streams the content
 * grows under the pointer every frame, so a downward nudge is as likely to be the
 * reader fighting a jump as it is to be a request to follow again. Resuming is decided
 * by `reachesBottom` below, which needs the viewport to actually arrive.
 */
export function nextFollow(previous: boolean, deltaY: number): boolean {
  return deltaY < 0 ? false : previous;
}

/**
 * Whether the reader has deliberately come back to the tail.
 *
 * This is the resume condition, and it is stricter than `sticksToBottom`: the 24 px
 * band exists for "is the view close enough that streaming should keep it pinned", and
 * during a stream the growing content crosses that band on its own. Using the band to
 * *resume* following is what made scrolling up feel like a tug-of-war — the view
 * drifted back into the band between frames and follow turned itself on again, pulling
 * the reader down.
 *
 * Arriving at the bottom is a different claim from being near it. One pixel of slop.
 */
export function reachesBottom(metrics: ScrollMetrics): boolean {
  return distanceFromBottom(metrics) <= 1;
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

/**
 * Whether this viewport has anything above it to leave.
 *
 * A wheel tick upward normally means "let me read", so follow stops and the
 * jump-to-latest button appears. In a conversation that is not scrollable at all
 * — empty, or shorter than the pane — there is nothing up there, and the same
 * tick used to raise a button over a screen that was already at its only
 * position. One pixel of slop absorbs the sub-pixel differences `scrollHeight`
 * and `clientHeight` are allowed to report.
 */
export function canLeaveBottom(metrics: ScrollMetrics): boolean {
  return metrics.scrollHeight > metrics.clientHeight + 1;
}
