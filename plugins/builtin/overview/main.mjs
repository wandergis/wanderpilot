export function activate(ctx) {
  ctx.commands.handle("overview.open", () => {
    ctx.ui.emit("workbench:panel-focus", { panel: "overview.environment" });
  });
}
