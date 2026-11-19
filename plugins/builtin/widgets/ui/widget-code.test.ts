import { describe, expect, it } from "vitest";
import {
  clampWidgetHeight,
  widgetFrameHeight,
  partialStringValue,
  readWidgetState,
  widgetFileName,
  widgetSourceDocument,
} from "./widget-code.mjs";

describe("streaming widget arguments", () => {
  it("decodes a string that is still being written", () => {
    const raw =
      '{"title":"Revenue","widget_code":"<style>.k{color:red}</style>\\n<svg>';
    expect(partialStringValue(raw, "title")).toBe("Revenue");
    expect(partialStringValue(raw, "widget_code")).toBe(
      "<style>.k{color:red}</style>\n<svg>",
    );
  });

  it("handles escaped quotes, unicode and closes cleanly", () => {
    const raw = '{"widget_code":"a\\"b\\u00e9c","x":1}';
    expect(partialStringValue(raw, "widget_code")).toBe('a"béc');
  });

  it("waits for the key and opening quote", () => {
    expect(partialStringValue('{"title":"Rev', "widget_code")).toBeUndefined();
    expect(partialStringValue('{"widget_co', "widget_code")).toBeUndefined();
  });

  it("prefers recorded details over streamed text", () => {
    const state = readWidgetState({
      status: "ok",
      args: { title: "From args", widget_code: "<b>args</b>" },
      argsText: '{"title":"From args","widget_code":"<b>args</b>"}',
      details: { workbenchWidget: { title: "From details", code: "<b>details</b>" } },
    });
    expect(state).toEqual({ title: "From details", code: "<b>details</b>", streaming: false });
  });
});

describe("widget height", () => {
  it("grows but stops at the inline viewport cap", () => {
    expect(clampWidgetHeight(400)).toBe(400);
    expect(clampWidgetHeight(1200)).toBe(440);
  });

  it("keeps a small minimum and clamps runaway heights", () => {
    expect(clampWidgetHeight(12)).toBe(120);
    expect(clampWidgetHeight(9000)).toBe(440);
  });

  it("holds a stable stage while streaming and settles afterwards", () => {
    expect(widgetFrameHeight(48, true)).toBe(180);
    expect(widgetFrameHeight(0, true)).toBe(180);
    expect(widgetFrameHeight(900, true)).toBe(440);
    expect(widgetFrameHeight(48, false)).toBe(120);
    expect(widgetFrameHeight(300, false)).toBe(300);
    expect(widgetFrameHeight(900, false)).toBe(440);
  });
});

describe("widget export", () => {
  it("derives a safe html file name from the title", () => {
    expect(widgetFileName("Build health / main")).toBe("Build-health-main.html");
    expect(widgetFileName("  ")).toBe("widget.html");
    expect(widgetFileName("健康度卡片")).toBe("健康度卡片.html");
  });

  it("materializes tokens into a standalone document", () => {
    const html = widgetSourceDocument({
      title: "A <chart>",
      code: "<div class=\"chart\">ok</div>",
      tokens: { "--color-text": "#111", "--font-ui": "IBM Plex Sans" },
    });
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("<title>A &lt;chart&gt;</title>");
    expect(html).toContain("--color-text:#111");
    expect(html).toContain('<div class="chart">ok</div>');
  });
});
