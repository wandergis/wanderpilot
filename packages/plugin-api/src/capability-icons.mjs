/**
 * Capability glyphs (vision input / reasoning) shared by plugin UI and the app
 * shell, so the model picker, the settings lists and the provider editor draw
 * the same mark at the same weight.
 *
 * These are passive marks: they describe a model, they are not buttons. Draw
 * them in the neutral text color — accent is reserved for state (the selected
 * provider, the `DEFAULT` / `ACTIVE` tags, the on-state of the editor toggles).
 *
 * Plain ESM on purpose: plugin UI bundles alias this subpath (see
 * scripts/build-plugins.mjs) and the renderer imports it directly.
 */
export const CAPABILITY_ICONS = {
  vision: {
    label: "Vision input",
    viewBox: "0 0 20 20",
    scale: 1,
    strokeWidth: 1.5,
    // Ink center of the glyph inside its own viewBox, so every mark can be
    // normalized onto the same optical center.
    inkCenter: [10, 10],
    body:
      '<rect x="2.8" y="3.8" width="14.4" height="12.4" rx="1.8"/>' +
      '<circle cx="7.2" cy="8" r="1.3"/>' +
      '<path d="m3.4 14.4 4.2-4 3.4 3.2 2.4-2.2 3.2 3"/>',
  },
  reasoning: {
    label: "Reasoning",
    viewBox: "0 0 20 20",
    // The brain only fills 10.8 x 9.2 of its 20px box and sits high in it, so at
    // one shared size it read visibly smaller than the picture frame (14.4 x
    // 12.4). Scale lifts it to the same optical size and inkCenter recenters it;
    // strokeWidth is divided by the scale so the rendered stroke stays 1.5px and
    // the two marks keep one weight.
    scale: 1.24,
    strokeWidth: 1.5 / 1.24,
    inkCenter: [10, 9.9],
    body:
      '<path d="M8 4.6a2 2 0 0 0-2 2.5A2.2 2.2 0 0 0 4.6 9.3a2.2 2.2 0 0 0 1.1 2 2.1 2.1 0 0 0 1.3 3.5A2 2 0 0 0 10 13.8V5.6a2 2 0 0 0-2-1Z"/>' +
      '<path d="M12 4.6a2 2 0 0 1 2 2.5 2.2 2.2 0 0 1 1.4 2.2 2.2 2.2 0 0 1-1.1 2 2.1 2.1 0 0 1-1.3 3.5A2 2 0 0 1 10 13.8V5.6a2 2 0 0 1 2-1Z"/>',
  },
};

export const CAPABILITY_ICON_SIZE = 12;

/** Inline `<svg>` for one capability mark; unknown names render nothing. */
export function capabilityIconSvg(name, size = CAPABILITY_ICON_SIZE) {
  const icon = CAPABILITY_ICONS[name];
  if (!icon) return "";
  const px = Number.isFinite(size) && size > 0 ? size : CAPABILITY_ICON_SIZE;
  const [cx, cy] = icon.inkCenter ?? [10, 10];
  const body =
    icon.scale !== 1 || cx !== 10 || cy !== 10
      ? `<g transform="translate(10 10) scale(${icon.scale}) translate(${-cx} ${-cy})">${icon.body}</g>`
      : icon.body;
  return (
    `<svg viewBox="${icon.viewBox}" width="${px}" height="${px}" fill="none"` +
    ` stroke="currentColor" stroke-width="${Number(icon.strokeWidth.toFixed(2))}"` +
    ` stroke-linejoin="round" aria-hidden="true">${body}</svg>`
  );
}