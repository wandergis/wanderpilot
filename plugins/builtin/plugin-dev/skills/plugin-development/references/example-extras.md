# 示例补充：清单文案、主题、技能、Agent 工具

UI 示例（`example-plain` / `example-react` / `example-vue` / `example-backend`）都在演示面板本身。
这几样东西和 UI 无关，单独放这里 —— 它们都可以独立加进任何插件。

## plugin.nls.json —— 清单文案

清单里的 `%key%` 从这个文件取。**所有用户可见的字符串都该在这里**，否则切不了语言。

```json
{
  "en": {
    "plugin.name": "Focus",
    "plugin.description": "A focus timer with a side panel and an agent tool.",
    "command.start": "Start a focus block",
    "command.stop": "Stop the focus block",
    "panel.title": "Focus",
    "config.title": "Focus"
  },
  "zh-CN": {
    "plugin.name": "专注",
    "plugin.description": "带侧边面板和 Agent 工具的专注计时器。",
    "command.start": "开始专注",
    "command.stop": "结束专注",
    "panel.title": "专注",
    "config.title": "专注"
  }
}
```

清单里这样引用：

```json
{
  "name": "%plugin.name%",
  "description": "%plugin.description%",
  "contributes": {
    "commands": [{ "id": "focus.start", "title": "%command.start%" }],
    "ui": [{ "id": "focus.hud", "slot": "chat.aside", "title": "%panel.title%", "entry": "…" }]
  }
}
```

**缺一个语言不会报错** —— 它回落到英文，再回落到 key 本身。所以少写一种语言的后果是
用户看到 `%command.start%`，很显眼。

## themes/paper.json —— 一套主题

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

在清单里 `"themes": ["themes/paper.json"]` 声明。字段的完整清单见 `api.md`。

坏主题会回落到内置应急主题，不会让应用起不来 —— 所以你不用担心配色写错卡住用户。

## skills/<name>/SKILL.md —— 给 Agent 的技能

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

在清单里 `"skills": ["skills"]` 声明。技能是**教 Agent 怎么用你的插件**的地方 ——
命令和工具只告诉它"能做什么"，技能告诉它"什么时候该做"。

## 给 Agent 加一个工具

在三份 UI 示例的 `main.mjs` 里加：

```js
ctx.agent.registerTool({
  name: "focus_status",
  label: "Focus status",
  description: "Report whether a focus block is running and how much time is left.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  async execute() {
    const state = (await ctx.store.get()) ?? {};
    if (!state.startedAt) return { text: "No focus block is running." };
    const left = state.minutes * 60_000 - (Date.now() - state.startedAt);
    return { text: left > 0 ? `${Math.ceil(left / 60_000)} minutes left.` : "The block is done." };
  },
});
```

**声明了工具的插件必须 `"activationEvents": ["onStartup"]`** —— 否则激活前工具不存在，
Agent 看不到它。

## 安装与迭代

1. 把插件目录放进应用数据目录的 `plugins/<id>/`，或者 Customize → Plugins → Add plugin
   选目录
2. 改代码 → `plugin_reload` → 看效果
3. 改了清单的贡献点才需要重启
4. 出错时面板上是红色虚线框，里面是错误原文
