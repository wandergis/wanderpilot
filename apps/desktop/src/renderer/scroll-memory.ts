export interface ScrollSample {
  id: string;
  /** Element top relative to the scroll container, so it is negative above the fold. */
  top: number;
}

export interface ScrollAnchor {
  id: string;
  top: number;
  atBottom: boolean;
}

/**
 * Picks the message that overlaps the top edge of the viewport. Restoring the
 * same element to the same offset survives transcripts whose rows changed
 * height (streaming text, collapsed tool groups), unlike a raw scrollTop.
 */
export function pickAnchor(
  samples: ScrollSample[],
  atBottom: boolean,
): ScrollAnchor | undefined {
  if (samples.length === 0) return undefined;
  const visible = samples.filter((sample) => sample.top <= 0);
  const anchor = visible.length > 0 ? visible[visible.length - 1] : samples[0];
  return { id: anchor.id, top: anchor.top, atBottom };
}

const memory = new Map<string, ScrollAnchor>();

export function rememberScroll(sessionId: string | undefined, anchor: ScrollAnchor | undefined) {
  if (!sessionId || !anchor) return;
  memory.set(sessionId, anchor);
}

export function recallScroll(sessionId: string | undefined): ScrollAnchor | undefined {
  return sessionId ? memory.get(sessionId) : undefined;
}

export function forgetScroll(sessionId: string) {
  memory.delete(sessionId);
}
