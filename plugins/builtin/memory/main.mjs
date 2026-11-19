export function activate(ctx) {
  const announce = () => ctx.ui.emit("memory-changed", {});

  ctx.commands.handle("memory.open", () => {
    return { overlay: "memory" };
  });

  ctx.commands.handle("memory.add", async ({ args }) => {
    const text = (args ?? "").trim();
    if (!text) return { toast: "Usage: memory.add <fact>" };
    await ctx.services.memory.add({ scope: "project", text });
    announce();
    return { toast: "Saved to project memory" };
  });

  ctx.agent.registerTool({
    name: "remember",
    label: "Remember",
    description:
      "Save a durable fact or preference the user explicitly asked to remember. " +
      "Use scope=global for cross-project preferences (language, tooling, style) and " +
      "scope=project for repository-specific conventions. Only call when the user asks " +
      "to remember something or confirms a durable preference.",
    parameters: {
      type: "object",
      properties: {
        text: {
          type: "string",
          description: "One concise fact or preference. Keep it self-contained.",
        },
        scope: {
          type: "string",
          enum: ["global", "project"],
          description: "Defaults to project.",
        },
      },
      required: ["text"],
    },
    execute: async (input) => {
      const text = typeof input.text === "string" ? input.text.trim() : "";
      if (!text) throw new Error("text is required");
      const scope = input.scope === "global" ? "global" : "project";
      const snapshot = await ctx.services.memory.add({ scope, text });
      announce();
      const count = scope === "global" ? snapshot.global.length : snapshot.project.length;
      return {
        text: `Remembered in ${scope} memory (${count} ${count === 1 ? "entry" : "entries"}).`,
        details: { scope, entries: count },
      };
    },
  });
}
