export function activate(ctx) {
  ctx.commands.handle("plugins.manage", async () => ({ overlay: "plugins" }));
}
