import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { EN, ZH_CN } from "./ui/locales.mjs";

const DEFAULT_MINUTES = 25;

export function activate(ctx) {
  const t = ctx.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const readSettings = async () => {
    const values = await ctx.settings.get();
    const minutes = Math.round(Number(values.duration));
    return {
      minutes: Number.isFinite(minutes)
        ? Math.min(180, Math.max(1, minutes))
        : DEFAULT_MINUTES,
      label: String(values.label ?? "").trim() || "Deep work",
      notify: values.notify !== false,
    };
  };

  ctx.commands.handle("focus.start", async () => {
    const { minutes, label, notify } = await readSettings();
    const data = {
      startedAt: Date.now(),
      endsAt: Date.now() + minutes * 60 * 1000,
      minutes,
      label,
    };
    await ctx.setData(data);
    if (notify) ctx.notify(t("focus.notify.started", { minutes }), "success");
    return { refresh: true };
  });

  ctx.commands.handle("focus.reset", async () => {
    await ctx.setData({});
    ctx.notify(t("focus.notify.reset"), "info");
    return { refresh: true };
  });

  ctx.agent.registerTool({
    name: "focus_note",
    label: "Focus note",
    toolkit: "focus",
    description:
      "Append a short note to the focus notebook and return the file path. Use when the user wants to capture a decision, next action or distraction during a focus block.",
    parameters: {
      type: "object",
      properties: {
        note: {
          type: "string",
          description: "The note to capture, one or two sentences.",
        },
      },
      required: ["note"],
      additionalProperties: false,
    },
    async execute(input, runtime) {
      const note = String(input.note ?? "").trim();
      if (!note) throw new Error("note is required");
      const dir = join(runtime.cwd, ".workbench");
      await mkdir(dir, { recursive: true });
      const path = join(dir, "focus-notes.md");
      await appendFile(path, `- ${new Date().toISOString()} — ${note}\n`, "utf8");
      return {
        text: `Saved focus note to ${path}`,
        details: { path, note },
      };
    },
  });

  // A placeholder endpoint, not a real gateway: this plugin exists to show how a
  // plugin contributes a provider, and reading the shell environment for an
  // address made the example depend on the machine it ran on.
  const baseUrl = "http://127.0.0.1:3425/v1";

  ctx.agent.registerProvider({
    id: "focus-lab",
    name: "Focus Lab",
    baseUrl,
    apiKey: "$OPENAI_API_KEY",
    api: "openai-completions",
    models: [
      {
        id: "qoder/dfmodel",
        name: "DF Model (Focus Lab)",
        reasoning: false,
        input: ["text"],
        contextWindow: 204800,
        maxTokens: 16384,
      },
    ],
  });

  // Hook demo: agent hooks observe Pi internals without owning the UI.
  ctx.agent.hooks.on("sessionCompact", ({ reason, tokensBefore }) => {
    ctx.log.info("focus.compacted", { reason, tokensBefore });
  });
}
