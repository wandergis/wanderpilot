export function activate(ctx) {
  ctx.commands.handle("agents.open", () => {
    ctx.ui.emit("workbench:agents-focus");
    return { refresh: true };
  });
}
