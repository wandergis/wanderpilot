import { describe, expect, it } from "vitest";
import {
  AUTO_INSPECTOR_COLLAPSE,
  AUTO_INSPECTOR_RESTORE,
  AUTO_SIDEBAR_COLLAPSE,
  AUTO_SIDEBAR_RESTORE,
  DEFAULT_INSPECTOR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  ISLAND_CHROME_WIDTH,
  MIN_CHAT_WIDTH,
  RAIL_WIDTH,
  clampInspectorWidth,
  MIN_CHAT_WIDTH_FLEX,
  clampSidebarWidth,
  fitPanelWidths,
  nextAutoPanels,
} from "./layout";

describe("clampSidebarWidth", () => {
  it("keeps values inside the 200-420 range", () => {
    expect(clampSidebarWidth(120, 1600)).toBe(200);
    expect(clampSidebarWidth(900, 1600)).toBe(420);
    expect(clampSidebarWidth(312.4, 1600)).toBe(312);
  });

  it("keeps growing with the window instead of stopping at a fixed number", () => {
    // 900 used to bind at 1792 and every width above it, so the handle stopped
    // moving at 50% and 35% respectively. The ratio is what should decide.
    const at1792 = clampInspectorWidth(4000, 1792);
    const at2200 = clampInspectorWidth(4000, 2200);
    expect(at1792).toBeGreaterThan(1000);
    expect(at2200).toBeGreaterThan(at1792);
    expect(clampInspectorWidth(4000, 1440)).toBeLessThan(at1792);
    // ...and the chat column never disappears.
    expect(1792 - at1792).toBeGreaterThanOrEqual(MIN_CHAT_WIDTH_FLEX);
  });

  it("shrinks its ceiling on narrow windows", () => {
    expect(clampSidebarWidth(400, 900)).toBe(306);
    expect(clampSidebarWidth(400, 700)).toBe(238);
  });

  it("keeps the default inside every bound", () => {
    expect(clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH, 1440)).toBe(DEFAULT_SIDEBAR_WIDTH);
  });
});

describe("clampInspectorWidth", () => {
  it("keeps values inside the 280-1400 range", () => {
    expect(clampInspectorWidth(120, 1600)).toBe(280);
    expect(clampInspectorWidth(2000, 1600)).toBe(1088);
    // The hard ceiling still exists: a very wide window must not let the panel
    // swallow everything.
    expect(clampInspectorWidth(4000, 3200)).toBe(1400);
  });

  it("gives a wide window more panel than the old flat 680", () => {
    // 680 was the binding limit above ~1440, so the handle stopped moving while
    // there was still screen to take.
    expect(clampInspectorWidth(900, 1680)).toBeGreaterThan(680);
    expect(clampInspectorWidth(900, 1920)).toBe(900);
  });

  it("still hands the extra width to the panel, not the chat, on a normal window", () => {
    // Below 1600 the conversation keeps its full 380 and the ceiling is set by it.
    // Pass more than the ceiling to read where the ceiling actually lands.
    expect(clampInspectorWidth(2000, 1440)).toBe(979);
    expect(clampInspectorWidth(2000, 1280, RAIL_WIDTH + 268)).toBe(578);
  });

  it("shrinks its ceiling on narrow windows", () => {
    expect(clampInspectorWidth(680, 1000)).toBe(620);
  });

  it("keeps the default inside every bound", () => {
    expect(clampInspectorWidth(DEFAULT_INSPECTOR_WIDTH, 1440)).toBe(DEFAULT_INSPECTOR_WIDTH);
  });

  it("leaves room for the conversation when the sidebar is open", () => {
    const reserved = RAIL_WIDTH + 268;
    expect(clampInspectorWidth(680, 1100, reserved)).toBe(398);
  });

  it("reserves the chat floor before the sidebar ceiling", () => {
    expect(clampSidebarWidth(420, 1128, RAIL_WIDTH + 330)).toBe(364);
  });

  it("never drops the inspector below its floor for the chat", () => {
    expect(clampInspectorWidth(680, 1128, RAIL_WIDTH + 420)).toBe(280);
  });
});

describe("fitPanelWidths", () => {
  it("never squeezes the conversation below its minimum", () => {
    const fitted = fitPanelWidths({
      viewportWidth: 1200,
      railWidth: RAIL_WIDTH,
      sidebarWidth: 268,
      inspectorWidth: 680,
    });
    expect(fitted.inspectorWidth).toBe(498);
    expect(fitted.sidebarWidth).toBe(268);
    expect(fitted.sidebarWidth + fitted.inspectorWidth).toBeLessThanOrEqual(
      1200 - RAIL_WIDTH - MIN_CHAT_WIDTH,
    );
  });

  it("shrinks the inspector before the sidebar and keeps their floors", () => {
    const fitted = fitPanelWidths({
      viewportWidth: 900,
      railWidth: RAIL_WIDTH,
      sidebarWidth: 268,
      inspectorWidth: 330,
    });
    expect(fitted.inspectorWidth).toBe(280);
    expect(fitted.sidebarWidth).toBeGreaterThanOrEqual(200);
  });

  it("leaves a comfortable layout untouched", () => {
    expect(
      fitPanelWidths({
        viewportWidth: 1440,
        railWidth: RAIL_WIDTH,
        sidebarWidth: 268,
        inspectorWidth: 330,
      }),
    ).toEqual({ sidebarWidth: 268, inspectorWidth: 330 });
  });

  it("fits a single open panel without reserving the hidden one", () => {
    expect(
      fitPanelWidths({
        viewportWidth: 900,
        railWidth: RAIL_WIDTH,
        sidebarWidth: 0,
        inspectorWidth: 680,
      }),
    ).toEqual({ sidebarWidth: 0, inspectorWidth: 466 });
  });

  it("stops at both floors on the smallest window", () => {
    const fitted = fitPanelWidths({
      viewportWidth: 900,
      railWidth: RAIL_WIDTH,
      sidebarWidth: 420,
      inspectorWidth: 680,
    });
    expect(fitted).toEqual({ sidebarWidth: 200, inspectorWidth: 280 });
    expect(900 - RAIL_WIDTH - fitted.sidebarWidth - fitted.inspectorWidth).toBeGreaterThanOrEqual(
      360,
    );
  });

  it("is idempotent so the resize effect cannot oscillate", () => {
    const first = fitPanelWidths({
      viewportWidth: 1128,
      railWidth: RAIL_WIDTH,
      sidebarWidth: 420,
      inspectorWidth: 680,
    });
    expect(first).toEqual({ sidebarWidth: 384, inspectorWidth: 310 });
    expect(
      fitPanelWidths({
        viewportWidth: 1128,
        railWidth: RAIL_WIDTH,
        sidebarWidth: first.sidebarWidth,
        inspectorWidth: first.inspectorWidth,
      }),
    ).toEqual(first);
  });

  it("counts island padding and gaps against the chat floor", () => {
    const fitted = fitPanelWidths({
      viewportWidth: 1128,
      railWidth: RAIL_WIDTH,
      chromeWidth: ISLAND_CHROME_WIDTH,
      sidebarWidth: 420,
      inspectorWidth: 680,
    });
    expect(fitted).toEqual({ sidebarWidth: 374, inspectorWidth: 280 });
    expect(
      1128 - RAIL_WIDTH - ISLAND_CHROME_WIDTH - fitted.sidebarWidth - fitted.inspectorWidth,
    ).toBe(380);
  });
});

describe("nextAutoPanels", () => {
  const open = { sidebar: false, inspector: false };
  const folded = { sidebar: true, inspector: true };

  it("keeps both panels on a wide window", () => {
    expect(nextAutoPanels(open, 1440)).toBe(open);
    expect(nextAutoPanels(open, AUTO_SIDEBAR_COLLAPSE + 1)).toBe(open);
  });

  it("never rewrites the same state object", () => {
    expect(nextAutoPanels(folded, 900)).toBe(folded);
    expect(nextAutoPanels(folded, 1400)).toEqual(open);
  });

  it("folds the sidebar first, then the inspector", () => {
    const narrow = nextAutoPanels(open, AUTO_SIDEBAR_COLLAPSE);
    expect(narrow).toEqual({ sidebar: true, inspector: false });
    const narrower = nextAutoPanels(narrow, AUTO_INSPECTOR_COLLAPSE);
    expect(narrower).toEqual({ sidebar: true, inspector: true });
  });

  it("only restores a panel after passing the restore width", () => {
    const foldedSidebar = { sidebar: true, inspector: false };
    expect(nextAutoPanels(foldedSidebar, AUTO_SIDEBAR_RESTORE - 1)).toEqual(foldedSidebar);
    expect(nextAutoPanels(foldedSidebar, AUTO_SIDEBAR_RESTORE)).toEqual(open);

    const foldedInspector = { sidebar: true, inspector: true };
    expect(nextAutoPanels(foldedInspector, AUTO_INSPECTOR_RESTORE - 1)).toEqual(foldedInspector);
    expect(nextAutoPanels(foldedInspector, AUTO_INSPECTOR_RESTORE)).toEqual({
      sidebar: true,
      inspector: false,
    });
  });
});
