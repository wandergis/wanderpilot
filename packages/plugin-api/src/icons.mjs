/**
 * Lucide icons as SVG strings, for plugin UI.
 *
 * Plugin UI is plain ESM that renders with `innerHTML`, so it cannot use
 * `lucide-react` (a React component library) nor `createElement` (which needs a live
 * DOM). What it can use is the icon data: `lucide` exports each icon as an
 * `[[tag, attrs], …]` list, and that turns into markup with a loop.
 *
 *     import { iconSvg } from "./icons.mjs";
 *     import { Pencil } from "lucide";
 *     button.innerHTML = iconSvg(Pencil, { size: 13 });
 *
 * Do not hand-draw a path. A hand-drawn glyph drifts from the icon set at the next
 * design pass and nobody notices until two icons of the same meaning sit side by
 * side and differ — which is exactly what happened with the folder and refresh
 * marks before this existed.
 *
 * Bundling note: every plugin bundle includes only the icons it imports. esbuild
 * tree-shakes `lucide` down to the ones named, so a single icon costs about 400
 * bytes, not the package's 25 MB.
 */

/** Stroke width the house style uses at 20 × 20. See docs/icon.md. */
const STROKE = 1.6;

const escapeAttr = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");

/**
 * Renders a `lucide` icon node to an `<svg>` string.
 *
 * The stroke is `currentColor`, so the icon takes the colour of whatever it sits
 * in — no per-icon colour arguments.
 */
export function iconSvg(node, { size = 14, strokeWidth = STROKE } = {}) {
  if (!Array.isArray(node)) return "";
  const body = node
    .map(([tag, attrs]) => {
      const rendered = Object.entries(attrs ?? {})
        .filter(([name]) => name !== "key")
        .map(([name, value]) => `${name}="${escapeAttr(value)}"`)
        .join(" ");
      return `<${tag} ${rendered}/>`;
    })
    .join("");
  return (
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none"` +
    ` stroke="currentColor" stroke-width="${strokeWidth}"` +
    ` stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
  );
}
