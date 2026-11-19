export function activate(ctx) {
  ctx.commands.handle("search.open", () => ({ overlay: "search" }));
  ctx.commands.handle("search.find", () => {
    ctx.ui.emit("workbench:find-transcript");
  });
}
