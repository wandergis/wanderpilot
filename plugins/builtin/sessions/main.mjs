export function activate(ctx) {
  ctx.commands.handle("session.new", async () => {
    await ctx.services.sessions.create();
    // Creating a session always lands the user in the conversation, even when
    // the command is invoked from a rail page that currently covers it.
    return { toast: "New session started", refresh: true, closeOverlay: true };
  });

  ctx.commands.handle("session.search", async () => {
    ctx.ui.emit("workbench:focus-session-search");
    return { refresh: true };
  });

  ctx.commands.handle("session.history", () => ({ overlay: "sessions.history" }));

  ctx.commands.handle("session.switch", () => ({ overlay: "sessions.switch" }));
}
