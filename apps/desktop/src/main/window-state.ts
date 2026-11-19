import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized?: boolean;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const WINDOW_DEFAULTS: WindowState = { width: 1480, height: 940 };
/* Narrow windows are supported by folding the side panels, not by refusing to
   shrink: 900 px still leaves the conversation column usable. */
export const WINDOW_MINIMUMS = { width: 900, height: 680 };
const VISIBLE_EDGE = 120;

function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function intersects(window: Rect, display: Rect): boolean {
  return (
    window.x + Math.min(window.width, VISIBLE_EDGE) > display.x &&
    window.x < display.x + display.width - VISIBLE_EDGE &&
    window.y + Math.min(window.height, VISIBLE_EDGE) > display.y &&
    window.y < display.y + display.height - VISIBLE_EDGE
  );
}

/**
 * Keep a saved window usable: drop off-screen positions (a monitor may be
 * gone), clamp to the minimum size and fall back to centered defaults.
 */
export function sanitizeWindowState(raw: unknown, displays: readonly Rect[]): WindowState {
  const source = (raw ?? {}) as Partial<WindowState>;
  const width = Math.max(finite(source.width) ?? WINDOW_DEFAULTS.width, WINDOW_MINIMUMS.width);
  const height = Math.max(
    finite(source.height) ?? WINDOW_DEFAULTS.height,
    WINDOW_MINIMUMS.height,
  );
  const x = finite(source.x);
  const y = finite(source.y);
  const positioned =
    x !== undefined && y !== undefined && displays.some((display) => intersects({ x, y, width, height }, display));
  return {
    ...(positioned ? { x, y } : {}),
    width,
    height,
    ...(source.maximized === true ? { maximized: true } : {}),
  };
}

export function readWindowState(dir: string): WindowState | undefined {
  try {
    const raw = JSON.parse(readFileSync(join(dir, "window-state.json"), "utf8"));
    return raw && typeof raw === "object" ? (raw as WindowState) : undefined;
  } catch {
    return undefined;
  }
}

export function writeWindowState(dir: string, state: WindowState): void {
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "window-state.json"), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  } catch (error) {
    console.error("[workbench] failed to persist window state", error);
  }
}
