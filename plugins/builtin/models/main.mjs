/**
 * Model utilities that are not provider management.
 *
 * This plugin used to also register a "magpie" provider against a local gateway
 * on 127.0.0.1:3425, with its own credential storage, model probe and pricing
 * parser. Magpie is now one of the presets in `builtin.providers`, which already
 * handles all of that through the same save/probe/registration path as every
 * other provider — so the copy here was a second implementation of the same
 * thing, and the two could disagree about which model list was current.
 *
 * What remains here is the part that is not about providers at all: context
 * compaction.
 */

export async function activate(ctx) {
  ctx.commands.handle("models.compact", async ({ args }) => {
    try {
      const context = await ctx.services.agent.compact(args || undefined);
      const used =
        typeof context.tokens === "number" ? `${Math.round(context.tokens / 1000)}k` : "unknown";
      ctx.notify(`Context compacted · ${used} tokens in use`, "success");
    } catch (error) {
      ctx.notify(String(error instanceof Error ? error.message : error), "warning");
    }
    return { refresh: true };
  });
}