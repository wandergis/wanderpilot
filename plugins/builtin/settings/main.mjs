export function activate(ctx) {
  ctx.commands.handle("settings.open", async () => ({ overlay: "settings" }));
  ctx.commands.handle("settings.theme", async () => ({ overlay: "settings", section: "appearance" }));
  // Providers change often enough to deserve their own entry point on the rail;
  // the section id is `models`, not `providers`.
  ctx.commands.handle("settings.open-models", async () => ({
    overlay: "settings",
    section: "models",
  }));
}
