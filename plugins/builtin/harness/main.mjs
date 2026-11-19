export function activate(ctx) {
  ctx.commands.handle("harness.open", () => ({ overlay: "extensions" }));
}
