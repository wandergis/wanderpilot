export function activate(ctx) {
  ctx.commands.handle("processes.open", () => {
    ctx.ui.emit("workbench:processes-focus");
    return { refresh: true };
  });
}
