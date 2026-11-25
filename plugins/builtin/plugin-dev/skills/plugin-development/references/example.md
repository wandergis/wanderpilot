# 完整示例：Focus Studio

一个可安装的最小插件，覆盖命令、侧边面板、Agent 工具、技能、配置项和多语言。把下面文件
放进同一个目录，按最后一节安装即可。

## 目录

```text
focus-studio/
  plugin.json
  plugin.nls.json
  main.mjs
  ui/hud.mjs
  ui/locales.mjs
  skills/focus-coach/SKILL.md
  themes/paper.json
```

## plugin.json

```json
{
  "id": "example.focus",
  "name": "%plugin.name%",
  "version": "0.1.0",
  "apiVersion": "1.0",
  "description": "%plugin.description%",
  "author": "Example",
  "main": "main.mjs",
  "activationEvents": ["onStartup"],
  "capabilities": ["fs", "agent"],
  "contributes": {
    "commands": [
      { "id": "focus.start", "title": "%command.start%", "keybinding": "Mod+Alt+F" }
    ],
    "ui": [
      {
        "id": "focus.hud",
        "slot": "chat.aside",
        "title": "%panel.title%",
        "entry": "ui/hud.mjs",
        "order": 20
      }
    ],
    "skills": ["skills"],
    "themes": ["themes/paper.json"],
    "configuration": {
      "title": "%config.title%",
      "properties": {
        "duration": { "type": "number", "default": 25, "minimum": 1, "maximum": 180 }
      }
    }
  }
}
```

## plugin.nls.json

```json
{
  "en": {
    "plugin.name": "Focus Studio",
    "plugin.description": "A focus timer with a side panel and an agent tool.",
    "command.start": "Start a focus block",
    "panel.title": "Focus",
    "config.title": "Focus"
  },
  "zh-CN": {
    "plugin.name": "专注工作室",
    "plugin.description": "带侧边面板和 Agent 工具的专注计时器。",
    "command.start": "开始专注",
    "panel.title": "专注",
    "config.title": "专注"
  }
}
```

## main.mjs

```js
import { EN, ZH_CN } from "./ui/locales.mjs";

export function activate(ctx) {
  const out = ctx.output.createChannel("focus");
  const t = ctx.i18n.scope({ en: EN, "zh-CN": ZH_CN });

  ctx.commands.handle("focus.start", async () => {
    const minutes = (await ctx.settings.get()).duration ?? 25;
    const startedAt = Date.now();
    await ctx.store.set({ startedAt, minutes });
    out.appendLine(`started ${minutes}m block`);
    ctx.notify({ message: t("focus.started", { minutes }), tone: "success" });
    return { refresh: true, data: { startedAt, minutes } };
  });

  ctx.agent.registerTool({
    name: "focus_status",
    label: "Focus status",
    description: "Report whether a focus block is running and how much time is left.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async execute(_input, runtime) {
      const state = (await ctx.store.get()) ?? {};
      if (!state.startedAt) return { text: "No focus block is running." };
      const left = state.minutes * 60_000 - (Date.now() - state.startedAt);
      const text = left > 0 ? `${Math.ceil(left / 60_000)} minutes left.` : "The block is done.";
      runtime?.onUpdate?.(text);
      return { text, details: { minutes: Math.max(0, Math.ceil(left / 60_000)) } };
    },
  });

  setTimeout(() => ctx.log.info("focus plugin activated"), 0);
  return () => out.dispose();
}
```

## ui/locales.mjs

```js
export const EN = {
  running: "Running",
  idle: "Idle",
  start: "Start",
  minutes: "{count} min",
  "focus.started": "Focus {minutes}m started",
};
export const ZH_CN = {
  running: "进行中",
  idle: "空闲",
  start: "开始",
  minutes: "{count} 分钟",
  "focus.started": "专注 {minutes} 分钟已开始",
};
```

## ui/hud.mjs

```js
import { EN, ZH_CN } from "./locales.mjs";

export function mount(root, api) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const card = document.createElement("section");
  card.innerHTML = `
    <header><strong></strong><span data-state></span></header>
    <p data-left></p>
    <button type="button" data-start></button>
  `;
  root.replaceChildren(card);

  const paint = async () => {
    const state = (await api.store.get()) ?? {};
    const left = state.startedAt ? state.minutes * 60_000 - (Date.now() - state.startedAt) : 0;
    card.querySelector("strong").textContent = api.plugin.name;
    card.querySelector("[data-state]").textContent = left > 0 ? t("running") : t("idle");
    card.querySelector("[data-left]").textContent = left > 0 ? t("minutes", { count: Math.ceil(left / 60_000) }) : "";
    card.querySelector("[data-start]").textContent = t("start");
  };

  card.querySelector("[data-start]").addEventListener("click", () => {
    void api.services.commands.invoke("focus.start").then(paint);
  });

  const offData = api.events.on("plugin:data", paint);
  const offLang = api.i18n.onChange(paint);
  void paint();
  return () => {
    offData();
    offLang();
  };
}
```

代码用 `textContent` 写文案；如果拼接 HTML，插件作者必须自己转义用户/模型数据。

## skills/focus-coach/SKILL.md

```markdown
---
name: focus-coach
description: Plan a focus block. Use when the user asks to start, plan or review a focus session.
---

# Focus coach

1. Ask for the goal and available minutes when they are missing.
2. Split the goal into 2–4 steps that fit the block.
3. Start the block with the `focus.start` command and report the end time.
```

## themes/paper.json

```json
{
  "id": "paper",
  "name": "Paper",
  "appearance": "light",
  "colors": {
    "canvas": "#f7f5ef", "sidebar": "#f0ede4", "panel": "#fffdf8", "panelRaised": "#ffffff",
    "border": "rgba(40,36,28,.12)", "borderStrong": "rgba(40,36,28,.26)",
    "text": "#241f18", "textMuted": "#6b6355", "textDim": "#8d8475",
    "accent": "#8a5a2b", "accentContrast": "#fffaf2", "accentSoft": "rgba(138,90,43,.13)",
    "success": "#3d6b47", "warning": "#a5742a", "danger": "#a0443c",
    "codeBg": "#f2ede2", "selection": "rgba(138,90,43,.14)", "shadow": "rgba(45,38,28,.16)"
  },
  "typography": {
    "ui": "\"IBM Plex Sans\", sans-serif",
    "mono": "\"IBM Plex Mono\", monospace",
    "display": "\"Instrument Serif\", serif"
  }
}
```

## 安装与迭代

1. 把 `focus-studio/` 放到应用数据目录的 `plugins/example.focus/`（macOS 为
   `~/Library/Application Support/WanderPilot/workbench/plugins/example.focus/`）。
2. Customize → Plugins → Reload；面板出现在 `chat.aside`，命令出现在命令面板和 `/` 菜单。
3. 改 UI 文件后提升 `version` 再 Reload，避免命中 `version + dir` 的模块缓存。
4. 失败时打开该插件的错误页看堆栈，或看 Logs；修好后再次 Reload。

如果 UI 需要 npm 依赖（图表、diff、树组件等），先用 esbuild/Vite 打包成单文件，例如
`build/hud.mjs`，再把清单里的 `entry` 改成 `build/hud.mjs`。应用只加载 ES 模块，不会替
你解析 `node_modules`。
