/**
 * Eased scrolling with a settle, for the one case where an animation is right.
 *
 * `scrollTop = scrollHeight` is instant, which is correct while a reply streams —
 * the content grows every frame, and an animation chasing it would always be a frame
 * behind, reading as a bounce. But for a *single* jump the reader asked for (sending
 * a message, pressing "jump to latest") instant is jarring: the eye loses the thread
 * between where it was and where it lands.
 *
 * `behavior: "smooth"` is the obvious answer and the wrong one: its duration is the
 * browser's choice, it cannot be interrupted cleanly, and it does not ease out — it
 * just takes a fixed time. What makes a scroll feel damped is that most of the
 * distance is covered early and the last few pixels take their time.
 *
 * So: a cubic ease-out over a short duration, capped by distance so a one-line jump
 * does not feel like it is crawling.
 */

/** Roughly how long a full-height jump takes. Long enough to follow, short enough to ignore. */
const MAX_MS = 260;
/** Below this, just jump — an animation shorter than a blink reads as a flicker. */
const MIN_MS = 90;
/**
 * Distance (px) at which duration reaches MAX_MS.
 *
 * Kept close to one screen of text: past that a jump takes the same time regardless,
 * because a longer animation stops feeling damped and starts feeling slow.
 */
const FULL_DISTANCE = 500;

/** Cubic ease-out: fast start, long settle. */
function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}

/**
 * Duration for a jump of `distance` pixels.
 *
 * Square-root scaled rather than linear. Linear made everything under ~400 px land on
 * the minimum and feel identical — every small correction took exactly as long as a
 * half-screen one, which reads as sluggish. The root spreads the short distances out:
 * a 50 px nudge stays near the floor, 200 px sits clearly above it.
 */
export function scrollDuration(distance: number, maxMs = MAX_MS): number {
  const ratio = Math.sqrt(Math.min(1, Math.abs(distance) / FULL_DISTANCE));
  return Math.min(maxMs, Math.max(MIN_MS, ratio * maxMs));
}

/** The position at `progress` (0..1) along a jump from `from` to `to`. */
export function scrollPosition(from: number, to: number, progress: number): number {
  return from + (to - from) * easeOut(Math.min(1, Math.max(0, progress)));
}

export interface ScrollEaseOptions {
  /** Called when the jump finishes. */
  onDone?: () => void;
  /** Timestamp source, for tests. */
  now?: () => number;
}

/**
 * Animates `element.scrollTop` from where it is to `target`.
 *
 * Returns a cancel function. Cancelling is how a new jump interrupts an old one:
 * without it, two overlapping jumps fight over `scrollTop` and the result is a
 * stutter. `prefers-reduced-motion` skips the animation entirely — an ease the user
 * has asked the system not to show is not an improvement.
 *
 * The target is re-read each frame rather than captured once, because the content can
 * grow mid-animation (a reply lands while you are still easing toward the bottom).
 */
export function easeScrollTo(
  element: HTMLElement,
  target: number | (() => number),
  options: ScrollEaseOptions = {},
): () => void {
  const now = options.now ?? (() => performance.now());
  const resolveTarget = typeof target === "function" ? target : () => target;

  const reduceMotion =
    typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (reduceMotion) {
    element.scrollTop = resolveTarget();
    options.onDone?.();
    return () => {};
  }

  const started = now();
  const duration = scrollDuration(resolveTarget() - element.scrollTop);

  /**
   * How far along the curve we were last frame, as an unmatched fraction of the whole.
   *
   * Each frame closes `(eased(t) - eased(t-1)) / (1 - eased(t-1))` of whatever gap
   * remains — so the *target* is free to move without the animation jumping.
   *
   * An absolute anchor (`scrollPosition(from, to, progress)`) does not survive that:
   * sending a message grows the transcript by a whole bubble inside the first frame,
   * so `to` jumps several hundred pixels and the first frame lands almost at the new
   * bottom. Measured: 0 → 1777 in one frame, then a 2 px crawl for the rest of the
   * duration.
   */
  let easedLast = 0;

  let frame = 0;
  let cancelled = false;

  const step = () => {
    if (cancelled) return;
    const progress = Math.min(1, (now() - started) / duration);
    const to = resolveTarget();

    if (progress >= 1) {
      element.scrollTop = to;
      options.onDone?.();
      return;
    }

    const eased = scrollPosition(0, 1, progress);
    const remaining = 1 - easedLast;
    if (remaining > 1e-6) {
      const share = (eased - easedLast) / remaining;
      element.scrollTop += (to - element.scrollTop) * share;
    }
    easedLast = eased;
    frame = requestAnimationFrame(step);
  };

  frame = requestAnimationFrame(step);

  return () => {
    cancelled = true;
    cancelAnimationFrame(frame);
  };
}