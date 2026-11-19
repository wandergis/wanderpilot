# Pi Workbench

[English](README.md) · [简体中文](README.zh-CN.md)

Pi Workbench 是一个围绕 Pi 编码智能体构建的插件优先桌面工作台。Electron 在主进程内托管
`@earendil-works/pi-coding-agent`；界面是四栏对话工作区（活动栏、会话侧边栏、对话流、检查器），
所有功能界面都由插件在运行时贡献。

第一版刻意保持纯本地：没有后端、账号、云同步、沙箱、容器或虚拟机。应用只使用自己数据目录下
的一份 Pi profile，不改写用户的 `~/.pi` 与 `~/.agents`（共享的 `~/.agents/skills` 仅只读加载），
并且绝不把代码推送到任何公网托管。

![默认主题](docs/evidence/01-default-theme.png)

| 中文界面 + 设置 | English interface |
| --- | --- |
| ![中文设置](docs/evidence/i18n-zh-settings.png) | ![英文会话](docs/evidence/i18n-en-sessions.png) |

## 已实现能力

Pi Workbench 提供了全面的 AI 辅助编程功能。详细功能描述请参阅 **[docs/features.md](docs/features.md)**。

核心亮点：

- **国际化**：简体中文与英文支持，可运行时热切换；回复语言独立于界面语言
- **生成式 UI**：模型可渲染 HTML/SVG 组件，支持流式输出
- **并行会话**：多个会话可同时运行，支持后台任务
- **跨项目切换**：项目间快速切换，保持运行中的引擎
- **文件操作**：内联统一差异、语法高亮、多文件变更审查
- **集成工具**：内置浏览器（支持 DevTools Protocol）、终端（多 PTY）、Git 集成
- **插件系统**：完整的插件 API，支持 UI 插槽、命令、主题、智能体工具，运行时安装
- **记忆系统**：项目级记忆，自动从对话中提取

## 快速开始

```bash
cd ~/wanderpilot
pnpm install
pnpm rebuild:native   # 针对 Electron 43 重建 node-pty（pnpm package 也会做）
pnpm build

export OPENAI_BASE_URL=http://127.0.0.1:3425/v1
export OPENAI_API_KEY=magpie
pnpm dev
```

`pnpm dev` 会从 `.workbench/runtime` 启动一份 clonefile 复制的 Electron bundle，并把
`CFBundleName` 改为 Pi Workbench——macOS 的应用菜单标题取自运行中的 bundle，而不是菜单模板。
因此开发态的菜单栏同样显示 **Pi Workbench**，应用菜单里也有 **设置…**（⌘,）。打包产物则
由 `Info.plist` 提供同名。

`pnpm dev:hidden` 用 `PI_WORKBENCH_HIDE_INTERNALS=1` 启动同一份开发构建，不用打 DMG 就能
预览分发视图（不显示内置插件、随包扩展与运行环境信息）。

内置 Models 插件注册一个名为 `workbench` 的 OpenAI 兼容 provider，默认模型是
`qoder/dfmodel`。网关暴露的任何模型都可以在输入框的模型选择器中选择。该 provider 内置了
本地字面量 key（`magpie`）与 URL，因此从 Dock 启动、没有 shell 环境时也能工作。Pi 的
`unknown/unknown` 占位模型会被选择器过滤，且绝不会被持久化为首选模型；如果网关 provider
被禁用，应用回退到第一个真实模型，而不是显示 `unknown`。

更多端点放在 Customize → Providers。它们保存在应用数据目录下的插件 store 中，激活时注册，
停用或删除后立即从运行中的会话移除。

常用环境变量：

| 变量 | 含义 |
| --- | --- |
| `OPENAI_BASE_URL` | OpenAI 兼容网关地址 |
| `OPENAI_API_KEY` | 网关 key |
| `PI_WORKBENCH_DATA_DIR` | 应用私有数据目录（默认：Electron `userData/workbench`） |
| `PI_WORKBENCH_CWD` | 展示给 Pi 的工作区 |
| `PI_WORKBENCH_NATIVE=off` | 跳过 `~/.pi` / `~/.agents` 原生发现，用于隔离测试 |
| `PI_WORKBENCH_HIDE_INTERNALS=1` | 在非 DMG 环境强制使用分发视图（隐藏内置插件 / 扩展） |
| `PI_WORKBENCH_SHOW_INTERNALS=1` | 打包版仍显示内置插件与扩展 |
| `PI_WORKBENCH_GATEWAY_URL` | 覆盖 Models 插件使用的 provider URL |
| `PI_WORKBENCH_GATEWAY_KEY` | 覆盖 Models 插件使用的网关 key（默认 `magpie`） |

如果 Electron 的安装脚本被网络阻塞，可以显式下载二进制：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
```

`pnpm package` 使用同一个下载器。如果网络访问 `github.com` release 资源超时，也可以加镜像前缀：
`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ pnpm package`。

## 架构

```text
Electron main
  WorkbenchCore
    PluginHost  ── 发现插件、校验清单、持有状态与主题
    PiEngine    ── 持有 AgentSession、ModelRuntime、DefaultResourceLoader
    IPC         ── bootstrap、会话、文件、主题、插件、命令、agent

Electron renderer
  App shell     ── 标题栏 / 分栏 / 输入框 / 状态栏 / 浮层宿主
  PluginRuntime ── 暴露给插件 UI 的服务与事件总线
  Slot host     ── 导入 piw-plugin://<plugin>/<entry>，调用 mount(root, api)
```

主进程暴露带路径约束的 `piw-plugin://` 特权协议。插件 UI 以 ES module 加载并挂载到指定插槽。
卸载时调用 `mount` 返回的 disposer 并清空 DOM。损坏的插件渲染内联兜底界面，而不是拖垮整个
工作台。

由于该协议只提供原生 ESM，导入 npm 包的插件入口会声明 `build/<name>.mjs`，由
`scripts/build-plugins.mjs`（esbuild，代码分割）打包。两个渲染库都遵循这一约定：
`@pierre/diffs` 用于变更卡片与审查，`@pierre/trees` 用于工作区浏览。

详见 [docs/architecture.md](docs/architecture.md) 与 [docs/pi-integration.md](docs/pi-integration.md)。
整页界面的视觉契约（页头、留白、分区、按钮）统一在
[docs/ui-conventions.md](docs/ui-conventions.md)；新增页面复用
`plugins/builtin/shared/page.mjs`，不要各自复制页头 CSS。

## 插件 API

契约集中在一个地方：`packages/plugin-api`。

```json
{
  "id": "example.focus",
  "name": "Focus Studio",
  "version": "0.3.0",
  "apiVersion": "1.0",
  "main": "main.mjs",
  "capabilities": ["fs", "agent", "ui"],
  "activationEvents": ["onStartup", "onCommand:focus.start"],
  "contributes": {
    "commands": [{ "id": "focus.start", "title": "Start a focus block", "keybinding": "Mod+Alt+F" }],
    "ui": [{ "id": "focus.hud", "slot": "chat.aside", "entry": "ui/hud.mjs", "order": 10 }],
    "chatBlocks": [{ "id": "focus.diff", "entry": "ui/diff.mjs", "tools": ["write", "edit"] }],
    "context": [{ "id": "files.workspace", "title": "Workspace files", "entry": "ui/context.mjs" }],
    "themes": ["themes/botanical.json"],
    "skills": ["skills"],
    "configuration": {
      "properties": {
        "duration": { "type": "number", "default": 25, "minimum": 1, "maximum": 180 },
        "mode": { "type": "string", "enum": ["light", "deep"], "default": "light" }
      }
    }
  }
}
```

插槽：`titlebar.right`、`sidebar.header`、`sidebar.primary`、`sidebar.bottom`、`chat.header`、
`chat.aside`、`chat.floating`、`composer.actions`、`right.panel`、`statusbar.left`、
`statusbar.right`、`overlay`。

`chatBlocks` 条目可以按 Pi 工具名（`tools`）或自定义块名（`block`）认领对话卡片。未匹配的项
回退到外壳，因此渲染插件可以在运行时移除而不丢记录。

插件主代码可用的核心能力包括命令、通知、浮层、插件作用域数据、会话、主题循环、插件生命周期、
agent prompt/abort、智能体工具注册、模型 provider 注册、插件作用域 `secrets`（主进程
0600 profile 文件、不碰系统钥匙串）与声明式 `settings`。UI 入口获得同样的服务，外加文件访问、设置、命令调用、
插件 store、密钥写入、事件订阅与格式化辅助函数。

`activationEvents` 支持 `onStartup`、`onCommand:<id>` 与 `workspaceContains:<path>`。只声明惰性
事件的插件启动后为 `inactive`：清单里的 UI、主题和命令仍然可见，主模块首次使用时才加载。
`contributes.configuration` 让宿主按 schema 自动渲染、校验并按工作区保存设置，不必每个插件
自己画设置页。

清单之外的扩展点：

- `ctx.rpc.handle/invoke/emit/on` 与 `api.rpc.*` 提供插件自己的主进程↔UI 通道；
  `ctx.exports.provide/consume` 让插件之间共享只读值。安装型插件在 worker 中运行，载荷必须
  可结构化克隆。
- `engines.workbench` 与 `extensionDependencies` 声明版本范围与激活顺序；依赖缺失、被禁用或
  激活失败都会让插件停在 `error` 并给出原因。
- `ctx.ui.pick/input/confirm` 与 `ctx.ui.clipboard` 使用宿主弹层和剪贴板，命令插件不必为了
  一个输入框自建面板；需要完整界面时用 `api.ui.openPanel({ entry })` 打开插件自有面板，
  `ctx.notify({ actions })` 可以给 toast 挂命令按钮。
- `contributes.menus` + `when` 把命令挂到宿主右键菜单（文件树已接入）；
  `contributes.fileViewers` 与 `contributes.artifactRenderers` 可按扩展名/MIME/产物类型接管
  文件预览与产物行，并按 `priority` 排序。
- 注册表条目支持 `minAppVersion`、`apiVersion`、`capabilities`、sha256 `checksums`、
  `signature` 与 `changelog`；安装前校验版本并在复制前逐个文件核对哈希。

安装型插件的主模块运行在 Electron `utilityProcess`，保留完整 Node 权限；内置插件仍在主进程内。
worker 崩溃、退出或未捕获异常时，宿主只把该插件标记为 `error` 并撤下贡献，不会停掉工作台。
UI 运行时错误按 `piw-plugin://` 栈归属，安装型插件一分钟内三次失败会自动禁用。

`ctx.log`（debug/info/warn/error）、`ctx.output.createChannel()` 与 `ctx.ui.progress()` 共用每插件
的环形缓冲，Customize → 插件页直接提供 Reload 与日志面板；`ctx.watch()` 监听工作区 glob，
`ctx.services.auth.oauth()` 通过系统浏览器完成 PKCE 授权。加载失败的插件有独立错误页
（错误信息、堆栈、插件目录、能力与实时日志）；清单可用 `plugin.nls.json` + `%key%` 占位符
按语言本地化展示文案。

完整说明：[docs/plugin-api.md](docs/plugin-api.md)。从空目录开始写插件的分步教程见
[docs/plugin-development-guide.md](docs/plugin-development-guide.md)。
与 dsh / Cordis 插件体系的对照、导入器覆盖范围与不可兼容之处见
[docs/plugin-systems.md](docs/plugin-systems.md)。

### 内置插件

| 插件 | 贡献 |
| --- | --- |
| `builtin.rail` | 最左活动栏：会话、搜索，以及分别打开设置分区的插件/技能/MCP |
| `builtin.sessions` | 新建会话行 + 项目优先的会话树（点项目行切换、行首箭头展开、跨项目打开），创建/重命名/删除，从列表移除项目（不动磁盘与会话记录），带运行态/待处理标记与模糊搜索的跨项目会话切换器，带 rewind/fork 的历史浮层，`Mod+N`、`Mod+Shift+H`、`Mod+Shift+O` |
| `builtin.workspace` | `Projects` 分组头：项目计数与唯一的添加目录按钮；项目切换由会话树承担，`workspace.switch` / `workspace.open` / `workspace.worktree` |
| `builtin.files` | 产物记录、工作区浏览（`@` 上下文 provider）、带换行的文件预览、快速打开（`Mod+P`）、右侧面板 |
| `builtin.git` | 分支跟踪、暂存、逐文件 diff、提交；最近提交可展开查看作者、文件统计与 patch |
| `builtin.browser` | 沙箱 webview 标签、逐标签 CDP 工具、DevTools、截图 |
| `builtin.terminal` | 多个持久 PTY 标签（xterm.js），新增/切换/关闭、重启/清屏、字体设置 |
| `builtin.settings` | 活动栏底部入口与作者头像快捷入口 + 六个设置分区：通用、外观、模型来源（唯一的 Provider 管理面：添加/导入/接管原生项/编辑/测试/启停/移除，按 Provider 分组、可搜索的模型目录，模型行可直接跳到上下文参数）、工具、快捷键、关于（标注作者）；`Mod+,` |
| `builtin.customize` | 全窗口 Customize 页：插件、技能、扩展、MCP 的计数、搜索、启用/删除、MCP Form/JSON 编辑器与安装表单；插件列表以英文清单名为主标题、本地化名称为副标题；分类 Registry 支持一键安装，已安装条目同样带启用开关；插件错误页可「让 Agent 修复」（新开会话）；`customize.plugins` / `customize.skills` / `customize.extensions` / `customize.mcp` |
| `builtin.themes` | 23 套主题（GitHub Light/Dark、Carbon Ember、Paper Ink、Tidepool，外加 18 套精选 Ghostty 调色板）与可搜索的状态栏主题切换器（覆盖内置、插件与 Ghostty 目录） |
| `builtin.palette` | 命令面板浮层，`Mod+K` |
| `builtin.search` | 会话 + 工作区全文搜索浮层（`Mod+Shift+F`），带项目标签与跨项目打开，外加对话内查找（`Mod+F`） |
| `builtin.plugins` | 打开 Customize → Plugins 的 `Manage plugins` 命令，没有独立可见界面 |
| `builtin.models` | 上下文计量、思考等级、`Compact conversation`；`workbench` 开发网关只在源码运行或显式设置 `OPENAI_BASE_URL` / `PI_WORKBENCH_GATEWAY_URL` 时注册，打包版从零 provider 起步并交给首次引导 |
| `builtin.providers` | 设置 → 模型来源（以及首启引导）背后的 Provider 引擎：四种协议、按来源（Pi / opencode）分组且可逐来源勾选导入、导入即复制并保留来源标记（原生项一键接管为可编辑，支持显式「从来源更新」而不是隐式跟随）、自动拉取的模型 chips（视觉/推理标记）、可搜索的来源图标、支持 `128k`/`1m` 写法与预设 chips 的上下文/输出上限（可逐模型覆盖）与实时重新注册；不再有第二个 Provider 页面需要同步 |
| `builtin.onboarding` | 打包版首次启动的三步提供商引导；主按钮打开 Provider 编辑器，保存的第一个 provider 会成为默认模型 |
| `builtin.changes` | 内联 diff、状态栏变更 chip、键盘驱动的审查浮层、`Mod+Shift+G` |
| `builtin.plan` | 由 todo 驱动的折叠计划卡与右上角浮动计划停靠区 |
| `builtin.delegate` | 内置 subagents 包的 `Agent` 对话卡片 |
| `builtin.agents` | 输入框上方的子智能体状态条（任务、耗时、token、工具数与子对话抽屉） |
| `builtin.harness` | 内置 Pi 生态包（Subagents / Ask / Todo / MCP / Processes / Fast search）与 Ask / Process / Search / MCP 紧凑卡片 |
| `builtin.processes` | 输入框上方常驻的进程状态条：实时列表、合并输出、启动/停止/清理，跟随当前会话；与 composer 同宽对齐，stdout/stderr 同色（普通访问日志不会看起来像报错） |
| `builtin.scripts` | 输入框上方的脚本卡片：扫描工作区根目录以及 `workspaces` / `pnpm-workspace.yaml` 包的 `package.json`，识别 pnpm / npm / yarn / bun，并在该包目录里通过进程条运行脚本 |
| `builtin.widgets` | `show_widget` 智能体工具：沙箱 iframe 中流式渲染 HTML/SVG，按绘制内容收缩、760×440 内联预览、最大化、截图复制与独立 HTML 导出 |
| `builtin.overview` | Overview 环境栏：Session、Changes、Repository、Artifacts、Local servers、Usage |
| `builtin.plugin-dev` | 只带技能的插件：随应用分发 `plugin-development` 技能，让 agent 用插件扩展工作台（自举开发） |

## 示例插件

`plugins/example-focus` 是一个第三方风格插件，覆盖当前完整契约：清单/UI 本地化、
设置 schema、命令、UI、文件右键菜单、主题、技能与智能体贡献：

```text
plugins/example-focus/
├── plugin.json                 # 清单：engines、capabilities、激活事件、配置、贡献
├── plugin.nls.json             # 英文 + 中文清单文案
├── main.mjs                    # 命令（ctx.settings + ctx.i18n）、focus_note 工具、focus-lab provider
├── themes/botanical.json       # 自定义浅色主题
├── skills/focus-coach/SKILL.md # Pi 技能
└── ui/
    ├── hud.mjs                 # chat.aside 插槽
    ├── chip.mjs                # statusbar.left 插槽
    ├── composer.mjs            # composer.actions 插槽
    ├── locales.mjs             # 共享中英文词典
    └── shared.mjs
```

从 Customize → Plugins → Registry（`Focus Studio`）安装，或在本地安装表单中指向
`plugins/example-focus`。它贡献：

- UI：`chat.aside` 中的专注 HUD、一个状态 chip 与一个输入框动作。
- 命令：`focus.start`（`Mod+Alt+F`）与 `focus.reset`。
- 菜单：文件树右键的 `Start a focus block with this file`（仅 `.md`）与 `Reset focus block`。
- 主题：Botanical Study。
- 智能体：`focus_note` 工具、`focus-lab` provider 与 `focus-coach` 技能。
- 设置：`duration`（1–180 分钟）、`label` 与 `notify`，由 Customize 自动渲染表单。
- 本地化：清单占位符、UI 词典、主模块通知与注册表 `nls` 覆盖都跟随当前语言。

## 验证

所有功能均已通过全面测试验证。详细验证结果、测试输出与截图请参阅 **[docs/evidence.md](docs/evidence.md)**。

测试结果摘要：

- ✅ `pnpm typecheck` - 通过
- ✅ `pnpm lint` - 通过（仅有警告）
- ✅ `pnpm test` - 104 个文件，701 个用例通过
- ✅ `pnpm build` - main/preload/renderer 构建成功
- ✅ `pnpm package` - 未打包应用位于 `release/mac-arm64/Pi Workbench.app`
- ✅ `pnpm e2e` - `E2E PASS`，含 106 个验证点
- ✅ `node scripts/smoke-packaged.mjs` - `PACKAGED E2E PASS`，27/27 内置插件已验证
- ✅ i18n - zh-CN ↔ en 实时切换已验证
- ✅ 性能 - 会话切换 16–33 ms（热）、约 80 ms（冷跨项目）

## 分发与源码保护

```bash
pnpm dist                                   # 产出 release/ 下的 .app 与 DMG
pnpm dist:fast                              # 同上但跳过混淆，本机自测用
DMG_PASSWORD='…' pnpm dist:encrypted        # AES-256 加密 DMG
```

构建会打包内置插件、混淆主进程 / preload / 渲染层 bundle 与每个插件 `main.mjs`，再启用 Electron
fuses（禁止 `ELECTRON_RUN_AS_NODE`、`NODE_OPTIONS`、`--inspect`，启用 ASAR 完整性校验与仅从
asar 加载）。当前应用未签名，Gatekeeper 需要手动打开。各层保护的真实边界、为什么 V8 字节码在
本项目中不可行，以及签名 / 公证所需环境变量，见 `docs/distribution.md`。
混淆按内容哈希缓存在 `.workbench/cache/obfuscate`，重复打包只处理真正变化的文件；`dist:fast`
则完全跳过混淆。
内置 `rg`/`fd`、登录 shell `PATH` 合并与设置页「运行时」探测的关系见 `docs/runtime.md`。

## 风险与待办

- Electron 固定为 `43.3.0`。Electron 45 曾下载并通过校验和验证，但在这台 macOS 主机上启动时被
  终止（`SIGKILL`）；Electron 43 正常运行。打包路径使用同一固定版本。
- 分发的 macOS 应用未签名也未公证，Gatekeeper 可能需要手动确认。这是本地第一版，不是公开发布。
- 插件代码按设计运行在同一个渲染器里并拥有完整应用权限（无沙箱）。只安装你信任的插件。清单校验
  防的是路径逃逸与错误身份，不是恶意代码。
- 危险命令护栏是交互护栏，不是安全边界。它匹配明显的命令模式，带混淆的 shell、脚本或 `bash`
  之外的工具可以绕过。无人值守会话在超时后拒绝；它不能替代操作系统隔离。
- diff 快照只覆盖 `write` 与 `edit`，跳过大于 400 KB 的文件，且基于行、没有行内高亮。超过 LCS
  预算的重写会渲染为整体替换，截断的二进制/大文件会拒绝回滚而不是猜测。
- Pi 原生扩展与 MCP 服务器默认加载。e2e 使用 `PI_WORKBENCH_NATIVE=off` 获得确定性证据。
  Settings → Capabilities 列出工具、技能、MCP 服务器（仅名称/传输/描述，绝不含命令或 env）与
  原生加载器诊断。
- 对话流尚未虚拟化。脚本化 200 回合回放在本机约 0.1 s 绘制完成，因此不是当前瓶颈，但数千回合的
  文件尚未测试。全局搜索对最近会话文件与工作区使用有序子串匹配（不是排序/FTS 索引）。工作区、
  会话、窗口边界、侧边栏宽度、检查器宽度与当前检查器标签会跨启动记忆。阅读位置按会话为运行中的
  应用记忆（锚定视口顶部消息，因此能承受流式期间行高变化），但不跨重启；也没有自动更新通道。
  对话内查找在每次回合更新时重新遍历已渲染记录（与文本长度线性相关），关闭查找条时释放范围。
  变更审查对每个展开文件挂载一个 `FileDiff`，而不是虚拟化的多文件 `CodeView`。
- 图片附件上限为四个文件、每个 8 MB，并依赖模型声明支持图片输入；纯文本模型会拒绝该回合。附件
  不写入工作区，因此还没有可复用的附件库。
- 审批刻意保持窄边界：应用以完全访问运行，只拦截明显的破坏性 shell 模式。目前没有逐工具策略
  编辑器或可编辑白名单。
- 审查评论按 Pi 会话与绝对文件路径持久化在插件数据中。重新打开 `⌘⇧G` 会恢复线程，但智能体重写
  文件后行锚点不会重基，因此过期线程可能指向偏移后的区间；捕获的代码片段仍会展示给模型。
- 构建时桩掉了 Shiki 的惰性语言/主题目录，因为所有工作台表面都固定使用内置 Highlights 后端；
  `plugins/builtin/changes/build` 约 1.9 MB 而不是 13 MB。若某个插件从内置 bundle 中显式请求
  Shiki 后端，将没有语法定义，因此新表面必须保持 `preferredHighlighter: "highlights"`。
- Pi 原生兼容只通过公开 SDK API 实现。没有修改或 fork Pi 源码，也没有写入任何 `~/.pi` 或
  `~/.agents` 文件。

## 仓库结构

```text
apps/desktop          Electron 主进程、preload 与 React 渲染层
build                 应用图标源文件（SVG）与打包用的 icns/png
packages/plugin-api   公开契约、清单校验、主题 token
packages/plugin-host  插件生命周期、主题注册表、贡献注册表
packages/pi-bridge    Pi SDK 引擎、事件映射、原生资源发现
plugins/builtin       工作台自身功能插件
plugins/example-focus 覆盖全部贡献类型的第三方示例
scripts               headless Pi、插件打包、e2e、打包冒烟、发布打包
docs                  架构、Pi 集成、插件 API、证据
```