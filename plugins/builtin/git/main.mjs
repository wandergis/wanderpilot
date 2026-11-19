export function activate(ctx) {
  ctx.commands.handle("git.refresh", async () => {
    ctx.ui.emit("workbench:git-refresh");
    return { refresh: true };
  });

  ctx.commands.handle("git.commit", async ({ args }) => {
    if (!args) throw new Error("Usage: /git.commit <message>");
    const { output } = await ctx.services.git.commit(args);
    ctx.notify(output.split("\n")[0] || "Committed", "success");
    ctx.ui.emit("workbench:git-refresh");
    return { refresh: true };
  });
}
