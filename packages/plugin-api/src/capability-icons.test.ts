import { describe, expect, it } from "vitest";
import { CAPABILITY_ICONS, CAPABILITY_ICON_SIZE, capabilityIconSvg } from "./capability-icons";

describe("capability icons", () => {
  it("renders a currentColor glyph at the shared default size", () => {
    for (const name of ["vision", "reasoning"] as const) {
      const svg = capabilityIconSvg(name);
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg).toContain(`width="${CAPABILITY_ICON_SIZE}"`);
      expect(svg).toContain('stroke="currentColor"');
      expect(svg).toContain('aria-hidden="true"');
      // Repeated ids would shadow each other when a list renders many marks.
      expect(svg).not.toContain("<defs");
      expect(svg).not.toContain("id=");
    }
  });

  it("honours an explicit size and ignores a broken one", () => {
    expect(capabilityIconSvg("vision", 14)).toContain('width="14"');
    expect(capabilityIconSvg("vision", 0)).toContain(`width="${CAPABILITY_ICON_SIZE}"`);
    expect(capabilityIconSvg("vision", Number.NaN)).toContain(
      `width="${CAPABILITY_ICON_SIZE}"`,
    );
  });

  it("renders nothing for an unknown capability", () => {
    expect(capabilityIconSvg("telepathy")).toBe("");
  });

  it("keeps one glyph per capability", () => {
    expect(CAPABILITY_ICONS.vision.body).not.toBe(CAPABILITY_ICONS.reasoning.body);
    expect(CAPABILITY_ICONS.vision.label).not.toBe(CAPABILITY_ICONS.reasoning.label);
  });

  it("normalizes every glyph to one optical size", () => {
    // A glyph that fills less of its box (the brain) is scaled up and recentered,
    // and its stroke width is divided by the same factor, so every mark renders
    // at a 1.5px stroke with the same optical weight next to the model name.
    for (const icon of Object.values(CAPABILITY_ICONS)) {
      expect(icon.strokeWidth * icon.scale).toBeCloseTo(1.5, 5);
      expect(icon.inkCenter).toHaveLength(2);
    }
  });

  it("wraps only the normalized glyph in a transform group", () => {
    expect(capabilityIconSvg("reasoning")).toContain('<g transform="translate(10 10) scale(1.24)');
    // The picture frame already fills its box, so it keeps the plain body.
    expect(capabilityIconSvg("vision")).not.toContain("<g transform=");
  });
});