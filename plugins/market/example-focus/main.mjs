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

  /*
   * 演示「插件可以贡献一个 provider」—— 但这个 provider **必须是死的**。
   *
   * 原来这里写的是 `http://127.0.0.1:3425/v1`，注释还管它叫「placeholder,
   * not a real gateway」。它不是占位符：3425 是他自己那台机器上 Magpie
   * 网关的端口，于是「Focus Lab」在模型来源里看起来是个真能用的提供商，
   * 而且真的会拿 `$OPENAI_API_KEY` 去打一个活着的网关。
   *
   * 用一个不可能被路由的地址：`*.invalid` 是 RFC 2606 保留的顶级域，DNS
   * 永远解析不出来。示例仍然完整（provider 会被注册、出现在列表里、能选中），
   * 只是选它之后请求会失败 —— 那正是示例该有的行为，它展示的是接线方式，
   * 不是提供算力。
   */
  ctx.agent.registerProvider({
    id: "focus-lab",
    name: "Focus Lab (example)",
    baseUrl: "http://focus-lab.invalid/v1",
    apiKey: "example-not-a-real-key",
    api: "openai-completions",
    models: [
      {
        id: "example/placeholder",
        name: "Placeholder (Focus Lab example)",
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
