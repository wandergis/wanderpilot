import { describe, expect, it } from "vitest";
import { sanitizeWindowState } from "./window-state";

const display = { x: 0, y: 0, width: 1728, height: 1117 };

describe("sanitizeWindowState", () => {
  it("falls back to the default size for missing or broken numbers", () => {
    expect(sanitizeWindowState({ width: "wide", height: Number.NaN }, [display])).toEqual({
      width: 1480,
      height: 940,
    });
    expect(sanitizeWindowState(null, [display])).toEqual({ width: 1480, height: 940 });
  });

  it("clamps a window smaller than the minimum size", () => {
    const state = sanitizeWindowState({ width: 600, height: 400 }, [display]);
    expect(state.width).toBe(900);
    expect(state.height).toBe(680);
  });

  it("keeps a position that still overlaps a display", () => {
    const state = sanitizeWindowState({ x: 200, y: 120, width: 1280, height: 800 }, [display]);
    expect(state).toMatchObject({ x: 200, y: 120, width: 1280, height: 800 });
  });

  it("drops the position when the monitor is gone", () => {
    const state = sanitizeWindowState({ x: 5000, y: 3000, width: 1280, height: 800 }, [display]);
    expect(state).toEqual({ width: 1280, height: 800 });
  });

  it("carries the maximized flag", () => {
    expect(sanitizeWindowState({ width: 1280, height: 800, maximized: true }, [display]).maximized).toBe(
      true,
    );
  });
});
