export function activate(ctx) {
  ctx.commands.handle("scripts.open", () => {
    ctx.ui.emit("workbench:scripts-focus");
    return { refresh: true };
  });
}
