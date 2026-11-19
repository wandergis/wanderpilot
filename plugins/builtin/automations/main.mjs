export function activate(ctx) {
  ctx.commands.handle("automations.open", async () => ({ overlay: "automations" }));

  ctx.commands.handle("automations.run", async ({ args }) => {
    const query = String(args ?? "").trim().toLowerCase();
    if (!query) {
      return { overlay: "automations", toast: "Pick an automation to run" };
    }
    const automations = await ctx.services.automations.list();
    const match =
      automations.find((automation) => automation.id === query) ??
      automations.find((automation) => automation.name.toLowerCase() === query) ??
      automations.find((automation) => automation.name.toLowerCase().includes(query));
    if (!match) throw new Error(`No automation matches "${args}"`);
    const updated = await ctx.services.automations.runNow(match.id);
    const result = updated.find((automation) => automation.id === match.id);
    return {
      toast:
        result?.lastStatus === "error"
          ? `${match.name} failed: ${result.lastText ?? "unknown error"}`
          : `${match.name} finished`,
    };
  });
}
