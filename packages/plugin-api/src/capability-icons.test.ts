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
});