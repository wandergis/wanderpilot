export const DEFAULT_SIDEBAR_WIDTH = 268;
export const DEFAULT_INSPECTOR_WIDTH = 330;
export const RAIL_WIDTH = 54;
/**
 * The conversation stays readable even when both panels are open.
 *
 * It used to be a flat 380, which put the inspector's ceiling at
 * `viewport - reserved - 380`. On a 1920-wide window that left the panel stuck at
 * 680 — 35% of the screen — no matter how far the handle was dragged. A narrow
 * column of code is what the reader is looking at, so the floor gives way first.
 */
export const MIN_CHAT_WIDTH = 380;
/** The floor it may fall to on a screen with room to spare. */
export const MIN_CHAT_WIDTH_FLEX = 300;
/** Island mode: 8 px padding on both sides plus three 8 px grid gaps. */
export const ISLAND_CHROME_WIDTH = 40;

/**
 * Automatic panel folding while the window narrows. The collapse/restore
 * width pairs add hysteresis: a panel folds as soon as the window is narrow
 * and only returns once the window is comfortably wide again, so dragging
 * across a single breakpoint cannot make the layout flicker.
 */
export const AUTO_SIDEBAR_COLLAPSE = 1120;
export const AUTO_SIDEBAR_RESTORE = 1200;
export const AUTO_INSPECTOR_COLLAPSE = 1040;
export const AUTO_INSPECTOR_RESTORE = 1100;

export interface AutoPanelState {
  sidebar: boolean;
  inspector: boolean;
}

export function nextAutoPanels(
  state: AutoPanelState,
  viewportWidth: number,
): AutoPanelState {
  let sidebar = state.sidebar;
  let inspector = state.inspector;
  if (!sidebar && viewportWidth <= AUTO_SIDEBAR_COLLAPSE) sidebar = true;
  else if (sidebar && viewportWidth >= AUTO_SIDEBAR_RESTORE) sidebar = false;
  if (!inspector && viewportWidth <= AUTO_INSPECTOR_COLLAPSE) inspector = true;
  else if (inspector && viewportWidth >= AUTO_INSPECTOR_RESTORE) inspector = false;
  return sidebar === state.sidebar && inspector === state.inspector
    ? state
    : { sidebar, inspector };
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export function clampSidebarWidth(
  value: number,
  viewportWidth: number,
  reservedWidth = 0,
): number {
  const ceiling = Math.min(
    420,
    viewportWidth * 0.34,
    viewportWidth - reservedWidth - MIN_CHAT_WIDTH,
  );
  return Math.round(clamp(value, 200, Math.max(200, ceiling)));
}

export function clampInspectorWidth(
  value: number,
  viewportWidth: number,
  reservedWidth = 0,
): number {
  // Wider screens get a wider inspector: a fixed 680 was the binding limit above
  // ~1440, so the handle stopped moving long before the panel was actually wide.
  // The chat column keeps its 380 below 1600 and is allowed to give ground above,
  // which is where the extra width is genuinely free.
  const chatFloor = viewportWidth >= 1600 ? MIN_CHAT_WIDTH_FLEX : MIN_CHAT_WIDTH;
  const ceiling = Math.min(
    900,
    viewportWidth * 0.62,
    viewportWidth - reservedWidth - chatFloor,
  );
  return Math.round(clamp(value, 280, Math.max(280, ceiling)));
}

/**
 * Fits both side panels into one viewport without letting the conversation
 * collapse. The inspector yields first, then the sidebar; widths only ever
 * shrink here, and resize restores nothing on its own so a user-dragged size
 * does not jump back.
 */
export function fitPanelWidths(input: {
  viewportWidth: number;
  railWidth: number;
  chromeWidth?: number;
  sidebarWidth: number;
  inspectorWidth: number;
}): { sidebarWidth: number; inspectorWidth: number } {
  const { viewportWidth, railWidth, chromeWidth = 0 } = input;
  let sidebar = input.sidebarWidth > 0 ? clampSidebarWidth(input.sidebarWidth, viewportWidth) : 0;
  let inspector =
    input.inspectorWidth > 0 ? clampInspectorWidth(input.inspectorWidth, viewportWidth) : 0;
  const available = viewportWidth - railWidth - chromeWidth - MIN_CHAT_WIDTH;
  const overflow = sidebar + inspector - available;
  if (overflow > 0) {
    const shrinkInspector = Math.min(overflow, inspector - 280);
    inspector -= shrinkInspector;
    const remaining = overflow - shrinkInspector;
    if (remaining > 0) sidebar = Math.max(200, sidebar - remaining);
  }
  return {
    sidebarWidth: Math.round(sidebar),
    inspectorWidth: Math.round(inspector),
  };
}
