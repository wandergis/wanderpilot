/**
 * The usage page is a read-only view over data the engine already records, so
 * this plugin contributes no tools and no hooks — only the page and the command
 * that opens it.
 */
export function activate(ctx) {
  // The returned `overlay` id matches the UI contribution in plugin.json; the
  // shell opens that page for the id.
  ctx.commands.handle("usage.open", () => ({ overlay: "usage" }));
}