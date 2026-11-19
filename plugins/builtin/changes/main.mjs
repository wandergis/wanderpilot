export function activate(ctx) {
  ctx.commands.handle("changes.review", () => {
    ctx.ui.showOverlay("changes.review");
  });
}
