import { describe, expect, it } from "vitest";
import { Check, Pencil } from "lucide";
import { iconSvg } from "./icons";

/**
 * Plugin UI is plain ESM, so it cannot use `lucide-react` nor `createElement`
 * (which needs a live DOM). `iconSvg` renders the icon data to markup instead —
 * which is the difference between "use the real glyph" and "copy a path by hand
 * and let it drift".
 */
describe("iconSvg", () => {
  it("renders an svg with the icon's own paths", () => {
    const svg = iconSvg(Pencil);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg.endsWith("</svg>")).toBe(true);
    // Lucide's pencil: two path elements.
    expect((svg.match(/<path /g) ?? []).length).toBe(2);
  });

  it("takes its size from the option", () => {
    expect(iconSvg(Check, { size: 13 })).toContain('width="13"');
    expect(iconSvg(Check, { size: 13 })).toContain('height="13"');
  });

  it("strokes with currentColor so the icon inherits its container's colour", () => {
    // Baked-in colour would be a functional defect, not a style choice: the icon
    // would stop following the theme.
    expect(iconSvg(Check)).toContain('stroke="currentColor"');
  });

  it("uses the house stroke width by default", () => {
    expect(iconSvg(Check)).toContain('stroke-width="1.6"');
    expect(iconSvg(Check, { strokeWidth: 1.4 })).toContain('stroke-width="1.4"');
  });

  it("is hidden from assistive technology", () => {
    // The glyph is decoration; the button around it carries the label.
    expect(iconSvg(Check)).toContain('aria-hidden="true"');
  });

  it("returns an empty string for something that is not an icon", () => {
    expect(iconSvg(undefined as never)).toBe("");
    expect(iconSvg("Pencil" as never)).toBe("");
  });
});
