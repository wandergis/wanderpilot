export function activate(ctx) {
  ctx.commands.handle("files.refresh", async () => {
    ctx.ui.emit("workbench:files-refresh");
    return { toast: "Workspace refreshed", refresh: true };
  });

  ctx.commands.handle("files.open", async ({ args }) => {
    if (args) {
      await ctx.services.files.open(args);
      return { toast: `Opened ${args}`, refresh: true };
    }
    ctx.ui.emit("workbench:focus-files");
    return { refresh: true };
  });

  ctx.commands.handle("files.wrap", async () => {
    ctx.ui.emit("workbench:files-wrap");
    return { refresh: false };
  });

  ctx.commands.handle("files.quick-open", async () => {
    ctx.ui.showOverlay("files.quick-open");
    return { refresh: false };
  });
}
