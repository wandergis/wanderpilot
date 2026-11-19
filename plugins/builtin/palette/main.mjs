export function activate(ctx) {
  ctx.commands.handle("palette.open", async () => ({ overlay: "palette" }));
}
