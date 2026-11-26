/**
 * Resolve an overlay request into the next overlay state.
 *
 * A plugin command that returns `{ overlay: "usage" }` means "show this
 * overlay". When that overlay is already open, the same request has to mean
 * "hide it" — otherwise a status-bar button can only ever open, never close.
 * An explicit `close` always wins so plugins can still force a dismissal.
 */
export interface OverlayRequest {
  id: string;
  section?: string;
  close?: boolean;
  /**
   * Whether a repeat request may dismiss the overlay it targets.
   *
   * Navigation commands ("open usage") pass `true` so the button that opened the
   * panel can also close it. Action commands that happen to return an overlay
   * ("run this automation") pass `false`: they re-assert the panel instead, so
   * running something never yanks the panel out from under the user.
   * Defaults to `true` — the common case is navigation.
   */
  repeatable?: boolean;
}

export interface OverlayState {
  id?: string;
  section?: string;
}

export function nextOverlayState(current: OverlayState, request: OverlayRequest): OverlayState {
  if (request.close) return { id: undefined, section: undefined };
  const repeatable = request.repeatable !== false;
  if (repeatable && current.id === request.id) return { id: undefined, section: undefined };
  return { id: request.id, section: request.section };
}

/** True when `next` means "nothing is open any more". */
export function closesOverlay(current: OverlayState, request: OverlayRequest): boolean {
  return nextOverlayState(current, request).id === undefined;
}
