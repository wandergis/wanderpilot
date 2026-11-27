# 能力清单

宿主提供的所有扩展点。**全部可选** —— 你需要哪个再看哪个。

## 目录

1. [贡献点](#贡献点)
2. [面板 slot 完整清单](#面板-slot-完整清单)
3. [services：宿主的数据](#services--宿主自己的数据)
4. [交互原语](#交互原语)
5. [主题 token](#主题-token)
6. [尺寸阶梯](#尺寸阶梯)
7. [框架和图标](#框架和图标自己装)

---

## 贡献点

在 `plugin.json` 的 `contributes` 里声明。

### `commands` — 命令与快捷键

```json
"commands": [
  { "id": "focus.start", "title": "%command.start%", "keybinding": "Mod+Alt+F" }
]
```

在 `activate(ctx)` 里用 `ctx.commands.handle(id, fn)` 接住。返回值可以是
`{ refresh: true }`（让 UI 重绘）、`{ overlay: "id" }`（打开浮层）等。

命令 id 全小写点分隔，`title` ≤ 80，`description` ≤ 240，`keybinding` ≤ 40。

### `ui` — 面板、状态条、入口

```json
"ui": [
  { "id": "focus.hud", "slot": "chat.aside", "title": "%panel.title%",
    "entry": "ui/hud.mjs", "order": 10 }
]
```

`entry` 指向的模块导出 `mount(root, api)`，返回清理函数。`order` 控制同 slot 内的排序。

一个插件可以有多个 `ui` 项（上限 20）。**面板 + 状态栏摘要**是很常见的组合。

### `chatBlocks` — 接管工具输出

```json
"chatBlocks": [
  { "id": "focus.block", "entry": "ui/block.mjs", "order": 20,
    "tools": ["focus_timer"], "standalone": true }
]
```

`tools` 列出要接管的工具名。有它的时候，那个工具的**每一次调用**都用你的模块渲染，
而不是默认的工具卡片。

入口导出 `mount(root, { item, api })`。`item` 是 `ChatItem`（带 `args` / `output` /
`status` / `details`）。流式参数可以用 `streamArgs: true`。

### `context` — `@` 上下文来源

给 `@` 菜单加一项。入口导出 `createProvider(api)`，返回一个带 `provide()` 的对象。

### `menus` — 右键菜单

```json
"menus": [
  { "id": "focus.menu", "command": "focus.start", "location": "files.context",
    "when": "resourceExtname == .md", "group": "focus", "order": 10 }
]
```

`location` 取值见 `api.md`。`when` 是条件表达式。

### `fileViewers` — 自定义文件预览

给某种扩展名或 MIME 类型定义预览方式。入口导出 `mount(root, api, context)`，
`context` 含 `path` / `name` / `record`。

### `artifactRenderers` — 产物展示

和 `fileViewers` 类似，但作用于「产物」列表里的条目。可以有 `embed`（内嵌在列表行）
和 `preview`（点开预览）两种模式。

### `themes` / `skills` — 主题与技能

```json
"themes": ["themes/paper.json"],
"skills": ["skills"]
```

主题是 JSON（格式见 `api.md`）。技能是 `skills/<name>/SKILL.md`。

### `configuration` — 用户可配置项

```json
"configuration": {
  "title": "%config.title%",
  "properties": {
    "duration": { "type": "number", "default": 25, "title": "Minutes" }
  }
}
```

用户能改的值用 `ctx.settings` 读；密钥用 `ctx.secrets`。

---

## 面板 slot 完整清单

`ui[].slot` 的取值。这张表是**选项**：

| slot | 位置 | 适合 | 注意 |
| --- | --- | --- | --- |
| `titlebar.right` | 标题栏右侧 | 全局按钮 | 空间很窄，只放图标 |
| `app.rail.top` | 左侧图标栏上半 | 主功能入口 | 只有图标 |
| `app.rail.bottom` | 左侧图标栏下半 | 设置、帮助 | 同上 |
| `sidebar.header` | 会话列表顶部 | 筛选、搜索 | 高度有限 |
| `sidebar.bottom` | 会话列表底部 | 统计、账户 | 高度有限 |
| `chat.header` | 对话区顶部 | 会话级工具栏 | 和标题抢空间 |
| `chat.aside` | 对话区侧边 | 和当前会话强相关 | 窄，切会话会换内容 |
| `chat.floating` | 对话区悬浮层 | 可拖动的浮窗 | 会遮住内容 |
| `chat.activity` | 对话区活动条 | 进度、状态 | 只在跑任务时出现 |
| `composer.actions` | 输入框按钮区 | 发送前的快捷动作 | 一行放不下几个 |
| `right.panel` | 右侧面板 | 主力工作面板 | 和浏览器/终端共用标签栏 |
| `statusbar.left` / `.right` | 状态栏 | 一行状态文字 | 长度有限 |
| `overlay` | 模态浮层 | 弹窗、向导 | 模态，会挡住操作 |
| `overlay.persistent` | 常驻图层 | 装饰、氛围 | 默认 `pointer-events: none` |

`sidebar.primary` 是会话列表本体 —— **放进去会把列表挤变形**，是唯一一个不建议的位置。

---

## services —— 宿主自己的数据

`api.services.*` 是**宿主能干的事**，比你自己去读文件系统靠谱。下面每个签名都是从
`packages/plugin-api/src/types.ts` 抄的，不用去源码里猜。

### `api.services.files` —— 工作区文件

```ts
list(path?: string): Promise<FileTreeEntry[]>   // 一层目录，不递归
tree(): Promise<string[]>                       // 整个工作区，相对路径的扁平数组
read(path: string): Promise<FilePreview>        // { content, name, kind, … }
open(path: string, line?: number): Promise<void> // 在编辑器里打开，可选跳到某行
write(path: string, content: string, expectedModified?: string): Promise<FilePreview>
recent(): Promise<string[]>
artifacts(): Promise<ArtifactEntry[]>
thumbnail(path: string): Promise<string | undefined>
reveal(path: string): Promise<void>             // 在 Finder 里显示
openExternal(path: string): Promise<void>
rename / remove / revert / revertHunk / saveCopy
```

`tree()` 返回的是**相对 cwd 的路径**，不递归读取内容 —— 想要某个文件的内容还得
`read()` 一次。

### `api.services.workspace` —— 工程与会话

```ts
state(): Promise<WorkspaceState>                // { cwd, projects, … }
snapshot(): Promise<WorkspaceSnapshot>
pick(): Promise<string | undefined>             // 让用户选一个目录
projects(): Promise<ProjectSummary[]>
sessions(path: string): Promise<SessionSummary[]>
openSession(path: string, id: string): Promise<void>
newSession(path: string): Promise<string>
switch / remove / setAlias / worktree / worktrees / removeWorktree
```

### `api.services.search`

```ts
query(text: string)   // 同时搜会话和工作区文件
```

### `api.services.commands`

```ts
invoke(id: string, args?: string): Promise<CommandResult>
list(): Promise<CommandSnapshot[]>
```

UI 里调别的插件的命令用这个。

### `api.services.browser`

```ts
open / close / navigate / evaluate / screenshot / reload …
```

截图是 `screenshot(tabId, { mode: "viewport" | "full" })`。

---

## 交互原语

不要自己用 `<div>` 拼这些：

| 原语 | 用途 |
| --- | --- |
| `api.ui.pick(items, opts)` | 从列表挑一个，带键盘导航 |
| `api.ui.input(opts)` | 要用户填一个值，已含校验和取消 |
| `api.ui.confirm(opts)` | 破坏性操作前确认 |
| `api.ui.clipboard.writeText(text)` | 复制（注意是对象，不是函数） |
| `api.ui.clipboard.writeImage(dataUrl)` | 复制图片 |
| `api.ui.openPanel(req)` | 开一个临时面板，返回关闭函数 |
| `api.ui.openTranscript({ items })` | 展示一段对话，复用主对话样式 |
| `api.ui.openFile(path)` / `openExternal(url)` | 打开文件或外链 |
| `api.ui.saveTextFile({ … })` | 走原生保存对话框 |
| `api.format.duration(ms)` | 时长文案，跟当前语言 |
| `api.format.time(iso)` | 时钟时间 |
| `api.i18n.scope(messages)` | 做一个翻译函数 |
| `api.events.on(name, fn)` | 订阅主题、会话、插件状态等 |

---

## 主题 token

**写死颜色会在深色主题下变成白斑** —— 这是唯一一件建议你一定要做的事。

| 变量 | 用途 |
| --- | --- |
| `--color-text` / `-muted` / `-dim` | 三级文字，从亮到暗 |
| `--color-panel` / `-raised` | 面板底色 / 浮起层底色 |
| `--color-border` / `-strong` | 分割线，两级 |
| `--color-accent` / `-contrast` / `-soft` | 强调色及其前景、淡底 |
| `--color-success` / `warning` / `danger` | 语义色 |
| `--color-selection` | 选中/悬停底色 |
| `--color-code-bg` | 代码块底色 |
| `--font-ui` / `-mono` | 界面字体 / 等宽字体 |

字体大小用 `--reader-size`（正文 14px）、`--reader-line`（行高 1.45）。

---

## 尺寸阶梯

面板里的高度和字号。**可选** —— 图表、时间轴、仪表盘本来就不该套行高。

| 变量 | 值 | 用在哪 |
| --- | --- | --- |
| `--panel-head-h` | 26px | 面板头部 / 工具栏行高 |
| `--panel-tab-size` + `-weight` | 10.5px / 600 | 面板名 |
| `--panel-subtab-size` + `-weight` | 10px / 500 | 面板内子视图 |
| `--panel-control-size` | 20px | 方形图标按钮 |
| `--panel-row-h` | 22px | 列表行高 |
| `--panel-code-size` + `-line` | 12.5px / 1.55 | 代码预览 |
| `--panel-icon-size` | 15px | 面板图标 |

**两级标签要同时降字号和字重**。只缩字号不降字重，读起来仍是同级标题。

要大数字（倒计时、总计）时阶梯不够用 —— `calc(var(--panel-code-size) * 2.4)`，
倍数 2.2–2.8。

---

## 框架和图标：自己装

**宿主不提供 React，也不提供图标集。** 它们是普通依赖。

```bash
npm install react react-dom
npm install lucide-react        # 或者 @heroicons/react、@tabler/icons-react……
```

用 Vite / esbuild / 你习惯的任何打包器打进产物即可。React、Vue、Svelte、Solid、
原生 Web Component 都一样 —— 唯一的硬要求是 `entry` 导出的模块形状（见 SKILL.md）。

> 宿主内部自己也在跑 React，但它**不对外暴露实例**。不要读 `globalThis.__wanderReact`
> 或任何宿主内部全局 —— 那样写出来的插件依赖实现细节，宿主一改代码就坏。

图标也一样：`lucide` 是个 npm 包，`import { Pencil } from "lucide"` 就好。
用别的图标库、自己画 SVG、或者直接上 emoji —— 都行。
