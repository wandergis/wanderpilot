export function activate(ctx) {
  ctx.commands.handle("customize.open", () => ({ overlay: "plugins" }));
  ctx.commands.handle("customize.plugins", () => ({ overlay: "plugins" }));
  ctx.commands.handle("customize.skills", () => ({ overlay: "skills" }));
  ctx.commands.handle("customize.mcp", () => ({ overlay: "mcp" }));
  ctx.commands.handle("customize.extensions", () => ({ overlay: "extensions" }));
}
