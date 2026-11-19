export function activate(ctx) {
  ctx.commands.handle("settings.open", async () => ({ overlay: "settings" }));
  ctx.commands.handle("settings.theme", async () => ({ overlay: "settings", section: "appearance" }));
}
