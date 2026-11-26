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
      { "id": "focus.start", "title": "%command.start%", "keybinding": "Mod+Alt+F" },
      { "id": "focus.stop", "title": "%command.stop%" }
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
    "command.stop": "Stop the focus block",
    "panel.title": "Focus",
    "config.title": "Focus"
  },
  "zh-CN": {
    "plugin.name": "专注工作室",
    "plugin.description": "带侧边面板和 Agent 工具的专注计时器。",
    "command.start": "开始专注",
    "command.stop": "结束专注",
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

  ctx.commands.handle("focus.stop", async () => {
    const state = (await ctx.store.get()) ?? {};
    if (!state.startedAt) return { refresh: true };
    await ctx.store.set({ ...state, startedAt: undefined });
    out.appendLine("block stopped");
    return { refresh: true, data: { startedAt: undefined } };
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
  stop: "Stop",
  minutes: "{count} min",
  "focus.started": "Focus {minutes}m started",
};
export const ZH_CN = {
  running: "进行中",
  idle: "空闲",
  start: "开始",
  stop: "停止",
  minutes: "{count} 分钟",
  "focus.started": "专注 {minutes} 分钟已开始",
};
```

## ui/hud.mjs

**这份示例刻意不给 CSS。** 结构和交互写全，样式留给你——因为这个插件长什么样，
取决于它在这里要干什么，而这件事只有读过需求的人知道。

留白不是「样式不重要」，正好相反：一个钉在对话侧边的专注计时器，和同一个功能放在
右侧面板里，光重一样就是错的。所以下面每一处 `/* … */` 都是一句**要求**，不是装饰建议。
照它做，具体多少 px、用什么色，你定。

```js
import { EN, ZH_CN } from "./locales.mjs";

export function mount(root, api) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });

  // 加一个作用域属性，样式才有地方挂。宿主的主题变量挂在 :root 上，
  // 但你的选择器必须比宿主的内置规则更具体才不会互相盖。
  root.dataset.pwUi = "focus-hud";

  root.innerHTML = `
    <style>
      /* ── 层级：这个插件的第一眼是什么？ ──────────────────────────
         它是一个计时器。所以「还剩多久」必须是这一屏最大的字，
         而且是等宽字体——数字每秒跳动，比例字体会让它左右抖。
         插件名和「进行中」是次要信息，比正文小，用 --color-text-muted。

         NO：标题 12px、倒计时 12px、状态 12px。三个一样大等于没有层级。
         */
      .hud-time { }

      /* ── 状态：三种状态不能只有文字不同 ──────────────────────────
         空闲 / 进行中 / 已暂停。用户扫一眼就该知道现在是哪种，
         不要让他读文字。用颜色、图标或形状之一来表达。

         别忘了 hover 和 disabled：按钮在计时进行中应该是 disabled，
         而不是点了没反应。
         */
      .hud[data-state="idle"] { }
      .hud[data-state="running"] { }

      /* ── 进度：时间在流逝，就该看得见 ────────────────────────────
         一条 2-3px 的进度条，用 --color-accent 填充。
         进度条的存在意义是「不用读数字也知道还剩多少」，所以它不能比数字更显眼。
         transition 用 1s linear：它是钟表的秒针，不是按钮的反馈。
         */
      .hud-bar { }
      .hud-fill { }

      /* ── 空状态：没在计时的时候，这里放什么？ ────────────────────
         不是空白。一句「今天还没开始」或者上次的总时长——
         空状态要教会用户这个面板是干什么的。
         */
      .hud-empty { }

      /* ── 操作：主动作要能一眼找到 ────────────────────────────────
         「开始」和「停止」是同一个位置的同一个按钮，只换文案和颜色。
         不要并排放两个（用户会点错），也不要藏进菜单。
         */
      .hud-actions { }
    </style>
    <section class="hud" data-state="idle">
      <!-- 这一圈环是「还剩多少」的可视化。没有它就是纯文字，
           有它就能一眼读出过半没有。 -->
      <span class="hud-badge" aria-hidden="true"></span>
      <div class="hud-main">
        <div class="hud-title"><span class="hud-time" data-time></span></div>
        <div class="hud-sub" data-sub></div>
        <!-- tabular-nums 让数字等宽，倒计时不会左右跳 -->
        <div class="hud-bar"><div class="hud-fill" data-fill></div></div>
      </div>
      <div class="hud-actions">
        <button type="button" class="hud-btn" data-start></button>
      </div>
    </section>
  `;

  const paint = async () => {
    const state = (await api.store.get()) ?? {};
    const left = state.startedAt ? state.minutes * 60_000 - (Date.now() - state.startedAt) : 0;
    const running = left > 0;

    root.querySelector(".hud").dataset.state = running ? "running" : "idle";
    root.querySelector("[data-time]").textContent = running
      ? api.format.duration(left)   // 宿主已经会格式化时长，不要再写一份
      : t("idle");
    root.querySelector("[data-sub]").textContent = running ? t("running") : "";
    root.querySelector("[data-fill]").style.width = running
      ? `${Math.round((1 - left / (state.minutes * 60_000)) * 100)}%`
      : "0%";
    root.querySelector("[data-start]").textContent = running ? t("stop") : t("start");
  };

  root.querySelector("[data-start]").addEventListener("click", () => {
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

### 为什么这里值得多做一点

上面这些注释里，有几条不是「样式」，是**交互**——它们才是插件好不好用的分界：

| 想法 | 做完之后用户少做什么 |
| --- | --- |
| 按钮在计时中变成 disabled，而不只是文案改掉 | 不用点一下才发现没反应 |
| 倒计时用 `tabular-nums` | 眼睛不用跟着数字左右追 |
| 进度条加 `transition: width 1s linear` | 不用盯着看数字才相信它在走 |
| 空状态写「今天还没开始」 | 不用猜这个面板现在是不是坏了 |
| 用 `api.format.duration` 而不是自己拼 `mm:ss` | 时长格式和宿主其它地方一致，不会 90 分钟显示成 `1:30:00` 和 `90:00` 两种 |

**这些都是「多想一点」**：需求只说「专注计时器」，没说要 tabular-nums。但少写这一行，
用户每天会被数字抖动烦一次。

### 交互不是只有按钮

宿主提供的交互原语，很多插件根本没用上——因为不知道有。常用的几个：

| 原语 | 什么时候用 | 比「自己造」好在哪 |
| --- | --- | --- |
| `api.ui.pick({ options })` | 让用户从列表里挑一个 | 和宿主其它选择器长得一样，原生键盘导航 |
| `api.ui.input({ ... })` | 要用户填一个值 | 已经是模态 + 校验 + 取消的完整流程 |
| `api.ui.confirm({ ... })` | 破坏性操作前确认 | 和宿主的确认框一致，用户认得 |
| `api.ui.clipboard.writeText(text)` | 复制结果 | 不用处理权限和焦点，也不会静默失败 |
| `api.ui.openTranscript({ items })` | 展示一段对话 | 直接复用主对话的消息和工具卡片样式 |
| `api.ui.openPanel({ ... })` | 需要更多空间 | 临时面板，用完关掉，不留 Tab |
| `api.format.duration(ms)` | 显示时长 | 和宿主一致 |
| `api.events.on("chat", …)` | 跟着对话变化 | 不用自己轮询 |

**如果某个操作能用上面任何一个解决，就不要自己用 `<div>` 拼。** 自己拼出来的东西
用户要重新学一遍怎么用，而且你的键盘焦点顺序大概率是错的。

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
