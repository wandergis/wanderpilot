# Plugin API 1.0 参考

插件是一个目录。`plugin.json` 声明它做什么，每个 `entry` 是一个导出 `mount()` 的
ES 模块。**除此之外的结构由你决定** —— 手写 DOM、React + Vite、Vue + Vite 都可以。

本文件是写插件时的字段与接口依据。

## 目录

1. [目录结构](#目录结构) —— 三种真实项目的形态，以及唯一那条硬规定
2. [plugin.json](#pluginjson) —— 清单的每个字段和约束
3. [激活](#激活) —— `activationEvents` 怎么起作用
4. [贡献点](#贡献点) —— 每种 `contributes` 的写法
5. [主模块](#主模块) —— `activate(ctx)` 拿到什么
6. [UI 模块](#ui-模块) —— `mount(root, api)` 拿到什么
7. [services 速查](#services-速查) —— 宿主数据的方法签名
8. [隔离、错误与热插拔](#隔离错误与热插拔) —— 进程模型和 reload 语义
9. [打包与分发](#打包与分发)

## 目录结构

**硬规定只有两条：**

1. `plugin.json` 在根目录，`main` 和每个 `entry` 指向的文件真实存在、且是插件目录内的
   相对路径（不能 `..`，不能绝对路径）。
2. **根目录有一个 `README.md`。** 插件是发给别人的东西，装完之后对方手里只有这个
   目录（或一个 zip）—— 没有它，插件就是一个名字不明、不知道碰了什么的标签页。

   *这一条对内置插件不适用。* 内置插件和应用同一个仓库、同一套文件，没有「发给别人」
   这一步；它们的说明在 README、docs 和插件自己的描述里。你写的插件是独立的一份，
   拿到它的人看不到这些。

其余随便 —— 下面是三种真实项目的实际形态，不是模板，只是说明可以长成什么样。

### 手写 DOM，零构建

```text
todo.board/
  plugin.json
  main.mjs
  ui/board.mjs         ← entry 直接指向源文件，宿主加载的就是它
```

### React + Vite

```text
todo.board/
  plugin.json
  package.json
  vite.config.mjs
  tsconfig.json
  src/
    panel.tsx          ← mount 入口
    Board.tsx
    types.ts
    styles.css
  dist/
    panel.mjs          ← Vite 生成，提交进仓库
```

`src/` 和 `dist/` 是 React 项目的常规布局。叫 `app/`、`client/`、`ui/` 都行。

`.jsx` 也完全可以 —— 没装 TypeScript 就用它。`entry` 和 `vite.config` 的
`lib.entry` 跟着改后缀就行。

### Vue + Vite

```text
todo.board/
  plugin.json
  package.json
  vite.config.mjs
  src/
    panel.ts           ← mount 入口
    Board.vue
    Board.css
  dist/
    panel.mjs          ← 构建产物（样式内联在里面）
```

### 任意组合

`main.mjs`、`themes/`、`skills/`、`plugin.nls.json` 都是**可选的附加件**，跟 UI
用不用框架无关：

```text
plugin.json                     必需
<entry 指向的文件>               必需（有几个 UI 贡献点就有几个）
main.mjs                        可选 —— 命令、工具、Provider、RPC
themes/*.json                   可选
skills/<name>/SKILL.md          可选
plugin.nls.json                 可选 —— 清单文案的多语言
```

安装后的插件位于应用数据目录的 `plugins/<id>/`。

**`entry` 指向的必须是能直接跑的 JS** —— 构建产物，或者手写的 `.mjs` / `.js`。
指向 `.ts` / `.tsx` 源码会加载失败（协议层按扩展名给 MIME，`.tsx` 拿到的是
`application/octet-stream`，浏览器拒绝执行）。源码用 TypeScript 没问题，
但要让构建器把它编成 JS。

## plugin.json

```json
{
  "id": "example.focus",
  "name": "Focus Studio",
  "version": "0.2.0",
  "apiVersion": "1.0",
  "description": "A focus timer with workbench contributions.",
  "author": "Example",
  "main": "main.mjs",
  "engines": { "workbench": "^1.0" },
  "extensionDependencies": ["example.contracts"],
  "capabilities": ["fs", "agent", "secrets"],
  "activationEvents": ["onStartup", "onCommand:focus.start"],
  "contributes": {
    "commands": [
      { "id": "focus.start", "title": "Start a focus block", "keybinding": "Mod+Alt+F" }
    ],
    "ui": [
      { "id": "focus.hud", "slot": "chat.aside", "title": "Focus HUD", "entry": "ui/hud.mjs", "order": 10 }
    ],
    "chatBlocks": [
      { "id": "focus.diff", "entry": "ui/diff.mjs", "tools": ["write", "edit"] }
    ],
    "context": [
      { "id": "focus.context", "title": "Focus files", "entry": "ui/context.mjs" }
    ],
    "menus": [
      {
        "id": "focus.menu.start",
        "command": "focus.start",
        "location": "files.context",
        "title": "Start a focus block here",
        "when": "resourceExt == '.md'",
        "order": 20
      }
    ],
    "themes": ["themes/paper.json"],
    "skills": ["skills"],
    "configuration": {
      "title": "Focus",
      "properties": {
        "duration": { "type": "number", "default": 25, "minimum": 1, "maximum": 180 },
        "mode": { "type": "string", "enum": ["light", "deep"], "default": "light" },
        "remember": { "type": "boolean", "default": true, "scope": "workspace" }
      }
    }
  }
}
```

清单校验规则：

- `id`：小写字母/数字/点/横线/下划线，3–64 字符；`version` 是 semver；`apiVersion` 固定 `1.0`。
- 命令、UI、聊天卡片的 id 在插件内唯一；聊天卡片必须声明 `tools` 或 `block`。
- `capabilities` 取值：`fs`、`process`、`network`、`secrets`、`clipboard`、`agent`、`browser`、
  `terminal`、`ui`。它用于安装时披露，**不是权限边界**，不会在运行时拦截调用。
- `activationEvents`：`onStartup`、`onCommand:<id>`、`workspaceContains:<path>`；省略等于
  `["onStartup"]`。声明工具或 Provider 的插件必须包含 `onStartup`，因为它们在激活时才注册。
- `engines.workbench` 支持纯版本、`^`、`~`、`>=`、`<=`、`>`、`<`、`=`；不匹配时插件进入
  `error` 状态并提示所需版本。
- `extensionDependencies` 里的插件先激活；缺失、禁用或失败会让当前插件激活失败。
- 配置项 key 用 camelCase；`boolean` 不能用 `enum`；默认值必须在枚举或 min/max 范围内。
- 命令 id 与其他活跃插件冲突时，后加载的插件激活失败，不会破坏工作台。

### plugin.nls.json

清单里凡是展示给用户的字符串都可以写成 `%key%`，整串占位：

```json
{
  "name": "%plugin.name%",
  "description": "%plugin.description%",
  "contributes": {
    "commands": [{ "id": "focus.start", "title": "%cmd.start%" }]
  }
}
```

```json
{
  "en": { "plugin.name": "Focus Studio", "cmd.start": "Start a focus block" },
  "zh-CN": { "plugin.name": "专注工作室", "cmd.start": "开始专注" }
}
```

**占位符文本原样就是 key**：`%plugin.name%` 查的是 `plugin.nls.json` 里的
`"plugin.name"`。没有别名表，也不剥前缀 —— `%name%` 和 `%plugin.name%` 是两个不同的
key，不是同一个的两种写法。

约定前缀（不强制，但请照做）：清单级字段用 `plugin.`（`plugin.name`、
`plugin.description`），其余按归属加前缀（`cmd.<id>`、`ui.<id>`、`config.<key>`、
`menu.<id>`）。

解析顺序：当前语言 → `en` → 原始 key。支持 `name`、`description`、命令标题/描述、UI/菜单/
文件预览/产物渲染器标题、配置项标题与描述。路径、id、`when` 表达式不会被翻译。

## 激活

只有惰性事件的插件启动后保持 `inactive`；它声明的 UI、主题、技能仍然可用，命令也在命令
面板里，首次调用命令时才加载主模块。`workspaceContains:<path>` 在启动和工作区切换时求值。

## 贡献点

### commands

```json
{ "id": "focus.start", "title": "Start a focus block", "keybinding": "Mod+Alt+F" }
```

`keybinding` 只是默认快捷键，用户可在设置里改；冲突的绑定会被拒绝。

### ui 插槽

| slot | 位置 |
| --- | --- |
| `titlebar.right` | 顶栏右侧 |
| `app.rail.top` / `app.rail.bottom` | 最左活动栏的顶部/底部 |
| `sidebar.header` / `sidebar.primary` / `sidebar.bottom` | 会话侧边栏 |
| `chat.header` | 对话头部右侧 |
| `chat.aside` | 对话右侧窄栏 |
| `chat.floating` | 对话区右上浮动总览 |
| `chat.activity` | 输入框上方的实时活动条 |
| `composer.above` | **输入框正上方**的引导条（不占高度时 `:empty` 隐藏） |
| `composer.actions` | 输入框工具栏 |
| `right.panel` | 右侧检查器（多插件分 Tab，保留挂载状态） |
| `statusbar.left` / `statusbar.right` | 状态栏 |
| `overlay` | 标题栏下的整页/浮层；贡献 id 即 overlay id |

按 `order` 升序排列。UI 入口通过 `wander-plugin://<pluginId>/<entry>` 加载，是普通 ES 模块，
没有打包器；需要 npm 依赖时自行打包成单文件，并把 `entry` 指向打包结果。

### workbench（输入框上方的能力条）

带 Agent 工具的插件可以在 manifest 里描述自己，宿主会在输入框上方显示一条
很轻的能力条：收起时是一行可点的词，点开只展开那一个插件的详情。

```json
{
  "contributes": {
    "workbench": {
      "id": "gis",
      "chip": "地图分析",
      "title": "GIS Studio",
      "blurb": "地图 · 空间分析 · DuckDB SQL",
      "tools": 8,
      "accent": "teal",
      "examples": [
        "按 category 给兴趣点分类着色",
        "找出 500 米内没有咖啡店的街区",
        "把选中的要素导出成 SHP"
      ]
    }
  }
}
```

| 字段 | 约束 | 说明 |
| --- | --- | --- |
| `id` | `^[a-z][a-z0-9_-]*$`，2–40 | **必须跟工具的 `toolkit` 一致** —— 这是「点接入」和「激活哪些工具」唯一的连接 |
| `chip` | 2–8 字，纯文本单行 | **收起时那行里显示的词**。这是整个交互的钩子：「地图分析」比「GIS Studio」有用，「4 个能力」等于没说 |
| `title` | 2–40 字 | 展开后的完整名字 |
| `blurb` | 2–80 字 | 一行说明 |
| `tools` | 0–999，可选 | 显示成「8 个工具」 |
| `accent` | `blue/green/orange/purple/teal/gray` | 只用来上一个小圆点的颜色 |
| `examples` | 最多 3 条，每条 4–60 字，**纯文本单行** | 点一下填进输入框 |

#### 界面由宿主画，你只提供数据

**不要自己往 `composer.above` 里画卡片。** 那个 slot 已经移除了 —— 让每个插件
自己排版的话，装五个插件就是五张卡堆在输入框上方，实测 484px，而视口只有
940px。

现在的做法：宿主从所有启用的插件收集 `contributes.workbench`，收成一行词，
点开才展开一个。所以装多少个插件，收起状态都只有一行高。

**你能控制的只有数据**：一个词（`chip`）、一句说明、三条例子、一个强调色。
排版、字号、间距、展开行为都不归你 —— 这是「装满插件之后界面还能看」的
前提。

#### 为什么 examples 必须是纯文本单行

它进的是提示词。能在里面藏换行或 HTML 的入口，就是一条绕过用户意图的
注入路径。校验会拒掉 `< > \r \n`。

#### 点 example 是预填，不是执行

```js
window.dispatchEvent(
  new CustomEvent("workbench:composer-draft", { detail: { text: "按 category 分类着色" } }),
);
```

把文字放进输入框，用户还能改措辞、改成完全不同的意图。直接发送等于把
「给个起点」变成「替你决定」。

#### 它不是主入口

工具按会话挂载（用户明确「接入」之后模型才看得见）。能力条只解决
「用户刚进来不知道能问什么」—— 用户直接说「北京有多少咖啡馆」而没接入时，
模型就是看不见工具。这是有意的：权限要显式给。

### chatBlocks

```json
{ "id": "widget.card", "entry": "ui/widget.mjs", "tools": ["show_widget"], "standalone": true, "streamArgs": true }
```

- `tools`：接管这些工具名的卡片；`block`：接管 `kind: "block"` 且 `block` 名匹配的条目。
- `standalone: true`：卡片不进入折叠的工具组，始终可见。
- `streamArgs: true`：把模型仍在写入的原始参数通过 `argsText` 传给渲染器；数据量翻倍，
  只在流式渲染确实需要时开启。
- 入口导出 `mount(root, context)`，可返回清理函数；同时导出 `update(root, context)` 时只挂载
  一次，之后原地更新。
- `context.item` 是完整聊天条目：`{ name, args, argsText, status, details, output, images? }`。

### context（@ 菜单）

入口导出 `createProvider(api)`：

```js
export function createProvider(api) {
  return {
    async search(query) {
      return [{ id: "src/app.ts", label: "app.ts", detail: "src/app.ts", kind: "file" }];
    },
    async resolve(id) {
      const file = await api.services.files.read(id);
      return { label: file.relativePath, text: file.content ?? "" };
    },
  };
}
```

发送时宿主追加一个 `<workbench-context>` 信封（单文档 40k 字符，总计 120k）；UI 只看到
用户输入的文字。

### menus

```json
{
  "id": "focus.menu.open",
  "command": "focus.start",
  "location": "files.context",
  "title": "Start a focus block",
  "when": "resourceExt == '.md' && resourceKind == 'file'",
  "group": "z.focus",
  "order": 30
}
```

- location：`files.context`、`chat.message`、`chat.tool`、`editor.title`。
- `command` 必须是同插件命令；`title` 默认取命令标题。
- `when` 支持裸 key、`!`、`&&`、`||`、括号、比较运算和 `=~ /regex/flags`。
- 文件菜单上下文：`resourcePath`、`resourceName`、`resourceExt`、`resourceKind`；
  聊天菜单：`chatRole`、`toolName`。未知 key 视为假。
- UI 用 `api.menus.list(location, context)` 读取，`api.services.commands.invoke(command)` 执行。

### fileViewers

```json
{ "id": "focus.viewer.geojson", "title": "GeoJSON", "extensions": [".geojson"], "mimeTypes": ["application/geo+json"], "priority": 80, "entry": "ui/geojson.mjs" }
```

- 必须声明 `extensions` 或 `mimeTypes`；优先级高者胜出。
- 入口导出 `mount(root, api, { path, name, record })`，可返回清理函数；文件内容用
  `api.services.files.read(path)` 读取。
- 文件预览是纯 UI 能力，打开匹配文件不会激活主模块。

### artifactRenderers

```json
{ "id": "focus.artifact.data", "title": "Tabular preview", "kinds": ["data"], "extensions": [".csv"], "priority": 90, "entry": "ui/artifact.mjs" }
```

`kinds` 取值：`image`、`document`、`web`、`data`、`code`、`other`。入口导出
`mount(root, api, { entry })`；匹配后替换整行内容，可自行调用 `files.open/reveal`。

### 运行时面板

```js
const close = api.ui.openPanel({ id: "focus.panel", title: "Focus details", entry: "./panel.mjs", width: 520 });
close();
```

入口导出 `mount(root, api)`；同一时间只显示一个面板，Esc/点击外部/禁用插件都会关闭。

### 主题

主题 JSON 必须包含 18 个颜色 token 和字体：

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
  "typography": { "ui": "\"IBM Plex Sans\", sans-serif", "mono": "\"IBM Plex Mono\", monospace", "display": "\"Instrument Serif\", serif" }
}
```

token 映射为 `--color-*`，字体映射为 `--font-*`；坏主题会回落到内置应急主题。

主题只负责颜色和字体族。**尺寸不在主题里。**

面板的高度、标签字号、控件尺寸由宿主以 `--panel-*` 变量提供（`--panel-head-h`、
`--panel-control-size`、`--panel-tab-size` 等，完整清单在 SKILL.md 的「UI 尺寸」
一节）。这些变量定义在文档根元素上，插件 UI 直接继承得到。

不要在插件里另定义一套尺寸变量，也不要把它们写进主题的 `tokens` 里：换主题时你的
面板会比内置面板差几个像素。

### skills

`contributes.skills` 指向包含技能目录的文件夹，每个技能一个 `SKILL.md`：

```text
skills/focus-coach/SKILL.md
```

## 主模块

```js
export function activate(ctx) {
  ctx.commands.handle("focus.start", async ({ args }) => {
    await ctx.store.set({ startedAt: Date.now() });
    ctx.notify("Focus block started", "success");
    return { refresh: true, data: { ok: true } };
  });

  ctx.agent.registerTool({ name, label, description, parameters, execute });
  return () => {};
}

export function deactivate() {}
```

`ctx` 提供：

- 基础：`plugin`、`dir`、`cwd`、`data`、`setData()`、`log`（`info`/`debug`/`warn`/`error`）。
- 诊断：`output.createChannel(name)` → `append`、`appendLine`、`clear`、`show`、`dispose`；
  日志进入每插件 500 行环形缓冲，可在 Customize 的 Logs 里看。
- 通知/对话框：`notify()`、`ui.progress({ title, cancellable }, task)`（`task.report`、
  `task.signal`）、`ui.pick()`、`ui.input()`、`ui.confirm()`、`ui.clipboard`。
- 状态：`store.get/set`、`secrets.get/set/delete/keys`、`settings.get/set`（对应清单里的配置项）。
- 文案：`i18n.locale`（实时语言）、`i18n.scope({ en, "zh-CN": zh })`；顺序与 UI 侧一致：
  当前语言 → 插件英文 → 核心词典 → key。命令与通知不要缓存语言。
- 文件：`watch(patterns, listener)`，工作区切换或停用时自动释放。
- 命令：`commands.handle(id, fn)`；返回值里的 `data` 会回传给 `commands.invoke` 调用方。
- 插件间：`rpc.handle/invoke/emit/on`、`exports.provide/consume`；数据必须可结构化克隆。
- Agent：`agent.registerTool`（JSON Schema 参数、`execute` 收到 `cwd`、`signal`、`onUpdate`）、
  `agent.registerProvider`、`agent.unregisterProvider`、`agent.refreshProviders`。

#### `execute` 的返回值

**必须是 `{ text: string, details?: object }`。**

```js
async execute(input, runtime) {
  return { text: "3 files changed", details: { count: 3 } };
}
```

`text` 会成为 toolResult 的内容。`details` 是可选的元数据，UI 侧能拿到，不进模型上下文。

- `text` 只接受字符串。返回 `undefined`、数字或对象都会被替换成占位文本 —— 这次没有报错，
  但插件作者看不到自己的输出。
- `runtime.onUpdate?(text)` 用于流式中间结果，参数是**字符串**，不是对象。
- 返回值**不要**写成 `{ content: ... }`。旧版文档这么写过，宿主读的是 `text`，
  结果 `text` 为 `undefined`，会话会在之后每一次请求里崩掉（`Cannot read properties of
  undefined (reading 'length')`），只能手改 jsonl 才能恢复。宿主现在两种都接受，但新插件
  请用 `text`。
- Agent 钩子：`agent.hooks.on(name, handler)`，内置与 worker 插件通用，单个 handler 2 秒超时、
  失败开放。可用 `context`（`{ messages, model? }` → `{ append: [{ role: "user", text }] }`，
  只进当次请求）、`beforeProviderRequest`（改写 payload）、`beforeProviderHeaders`（返回补丁，
  `null` 删除 header）、`afterProviderResponse`、`sessionBeforeCompact`（可 `cancel` 或给
  `customInstructions`）、`sessionCompact`。
- 工具中间件：`tools.intercept({ id, order?, tools?, before?, after? })`，覆盖内置、插件、
  MCP 与 codemode 调用，返回 disposer。`before` 可返回 `{ block, reason, terminate? }` 拒绝
  调用或 `{ args }` 改写参数；`after` 可改写 `text` / `details` / `isError`。链按 `order`
  升序执行，单个 handler 超过 5 秒或抛错会记入插件诊断并按失败开放跳过。
- 服务：`services.*`，与 UI 侧同一套语义（见下）。

工具中间件示例（审计模型写入）：

```js
ctx.tools.intercept({
  id: "focus.audit-writes",
  order: 50,
  tools: ["write", "edit"],
  before(call) {
    ctx.log.info("write requested", { tool: call.name, cwd: call.cwd });
  },
  after(outcome) {
    return { details: { ...(outcome.details ?? {}), audited: true } };
  },
});
```

## UI 模块

```js
export function mount(root, api) {
  root.textContent = api.plugin.name;
  const off = api.events.on("theme", () => render());
  return () => off();
}
```

- 纯 DOM 或自带框架；宿主不暴露 React 内部。
- `api.store`、`api.secrets`（只有 `has/set/delete/keys`，明文不回渲染进程）、`api.settings`。
  **`store.set(v)` 是整体替换，不是按 key 合并。** `store.set({ lastId })` 会把 store 里
  其它所有键抹掉。要改一个键，先 `get()` 出来展开再写回：

  ```js
  const state = (await ctx.store.get()) ?? {};
  await ctx.store.set({ ...state, lastId });
  ```

  `settings.set` 才是合并语义 —— 两者不一样，别想当然。
- `api.rpc.invoke/invokePlugin/on`、`api.services.exports.consume`。
- `api.events.on(name, listener)`：`theme`、`plugin:data`、`chat`、`file:opened`、`session`、
  `plugins`、`agent`、`changes`、`conflict`、`terminal`、`settings`、`workspace`、`status`。
  订阅时若已有快照会立即收到一次，适合首屏绘制。
- `api.ui`：`toast`、`openPanel/closePanel`、`openTranscript`、`copyScreenshot`、
  `saveTextFile`、`saveBinaryFile`、`pickFile`、`openFile`、`openExternal`。
  - `pickFile({ title?, filters?, multiple? })` → `string[] | undefined`，返回绝对路径，
    取消时是 `undefined`。**需要用户给一个文件时用它，不要让用户手打路径** ——
    别人发来的一个 zip、一张图、一个导出文件，都不在你能猜到的位置。
  - `saveTextFile` 与它对称：一个问"存哪"，一个问"要哪个"。
  - `saveBinaryFile({ title?, defaultName, data, buttonLabel? })` → `string | undefined`，
    `data` 是 base64。**下载文件必须用它，不要用 `<a download>` + Blob URL** ——
    那个在 Electron 里点了没反应也不报错：导航被交给下载管理器，而宿主没有
    `will-download` 处理器，文件静默丢弃，你的 toast 却已经说了"已保存"。
- `api.menus.list`、`api.fileViewers.match/mount`、`api.artifactRenderers.match/mount`。
- `api.i18n`：`t()`、`scope({ en, "zh-CN": zh })`、`onChange()`、`formatAge()`、
  `formatCompactAge()`；解析顺序为插件当前语言 → 插件英文 → 内置核心文案 → key 本身。
- `api.format`：`time(iso: string)` → 本地时钟时间；`duration(ms: number)` → 时长文案。
  两者都跟着当前语言，**显示时长一律用它**，不要自己拼 `mm:ss`——否则同一个应用里
  会出现两种时长写法。

## services 速查

- `workspace`：`state()`、`snapshot()`（`cwd` + `projects` + `sessions` 同代数据）、
  `switch(path)`、`pick()`、`projects()`、`sessions(path)`、
  `openSession(path, id)`、`newSession(path)`、`worktree()`、`worktrees()`、`removeWorktree()`。
- `files`：`read/list/tree`、`open`（可带行号）、`write`（可带 mtime 冲突检测）、`recent`、
  `artifacts`、`thumbnail`、`revert`、`revertHunk`、`rename`、`remove`、`reveal`、`saveCopy`、
  `openExternal`。
- `search.query(text)`：同时搜索会话与工作区文件。
- `sessions`：`activeId()`、`setPinned`、`setArchived`、`export`、`exportAs`、`checkpoints`、`rewind`、`fork`。
- `agent`：`models`、`setModel`、`tools`、`capabilities`、`context`、`compact`、`setThinking`、
  `delegate({ task }, onUpdate)`、`subagents()`、`subagentChat(id)`。
- `git`：`status/diff/stage/unstage/commit/log/init`；仓库结构用 `branches()`、`worktrees()`、
  `addWorktree({ name?, branch? })`、`removeWorktree(path, force?)`、`pruneWorktrees()`、
  `submodules()`、`updateSubmodules(paths?)`、`addSubmodule({ url, path?, branch? })`、
  `syncSubmodules()`。子模块操作可能联网，超时更长。
- `terminal`：`run/stop/list` 与多会话的 `createSession/selectSession/writeSession/resizeSession/
  restartSession/closeSession`。
- `browser`：多标签 `tabs/bindTab/selectTab`，页面操作 `navigate/evaluate/click/type/snapshot/
  screenshot`，每个页面调用可传 tab id。
- `memory`、`automations`、`catalog`、`harness`、`processes`、`themes`、`plugins`、`changes`、
  `settings`、`commands`：见 `ctx` 对应的同名服务；`catalog.list()/install(id)` 用于自建市场界面。

## 隔离、错误与热插拔

- 安装型插件的主模块跑在 `utilityProcess`，崩溃只把该插件标记为 `error` 并下线其贡献；
  内置插件与宿主同进程。
- UI 模块与渲染进程同 realm，可以操作整个 document；这是自由度，不是沙箱。
- 清单校验、主模块导入、`activate()` 失败都会隔离到单个插件；UI 入口挂载失败显示降级标签。
- 启用/禁用/安装/卸载无需重启；停用清理默认有 2 秒预算，超时的工作进程会被终止。
- 主模块与 UI 之间只能传可结构化克隆的数据，函数和类实例过不去。
- UI 模块缓存键是 `version + dir`：改了 UI 文件但没升版本，可能仍加载旧模块。

## 打包与分发

- 交付物是插件目录本身：`plugin.json`、`main.mjs`、打包后的 UI 入口、主题与技能。
- UI 入口不能直接 `import` npm 包；先用自己的打包器生成单文件，再把 `entry` 指向它。
- 发布前升 `version`，并为新增能力更新 `capabilities` 披露。
- 本地安装：Customize → Plugins → Add plugin，选择插件目录；或直接放到
  `<appDataDir>/plugins/<id>/` 后点 Reload。
