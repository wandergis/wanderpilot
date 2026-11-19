export function activate(ctx) {
  ctx.commands.handle("theme.cycle", async () => {
    const id = await ctx.services.themes.cycle();
    return { toast: `Theme: ${id}`, refresh: true };
  });
  ctx.commands.handle("theme.pick", async () => ({ overlay: "settings", section: "appearance" }));
}
