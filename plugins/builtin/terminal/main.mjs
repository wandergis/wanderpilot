export function activate(ctx) {
  ctx.commands.handle("terminal.run", async ({ args }) => {
    if (!args) {
      ctx.ui.emit("workbench:terminal-focus");
      return { refresh: true };
    }
    await ctx.services.terminal.writeSession(`${args}\n`);
    ctx.ui.emit("workbench:panel-focus", { panel: "terminal.panel" });
    return { refresh: true };
  });

  ctx.commands.handle("terminal.stop", async () => {
    const session = await ctx.services.terminal.stopSession();
    if (session.running) {
      ctx.notify("Terminal is still running", "warning");
      return { refresh: true };
    }
    ctx.notify("Terminal process stopped", "success");
    return { refresh: true };
  });

  ctx.commands.handle("terminal.new", async () => {
    await ctx.services.terminal.createSession();
    ctx.ui.emit("workbench:terminal-focus", { activateLast: true });
    return { refresh: true };
  });
}
