# WanderPilot

[English](README.md) · [简体中文](README.zh-CN.md)

建在 Pi 编码代理之上的桌面工作台。不是「一个恰好能改文件的聊天窗口」，而是代理能读、
能跑、能交付的工作区——每一步都看得见，每一块界面都可以替换。

![WanderPilot](docs/screenshots/02-welcome-zh.png)

## 为什么做这个

多数 agent 界面是「一段对话 + 一个输入框」。WanderPilot 把对话当成若干界面之一：有代理
可以浏览的文件树、可以驱动的终端、可以检查的浏览器、可以逐块审查的 diff，以及答案还没
流完就已经出现在屏幕上的页面。

### 外壳几乎是空的

不是「支持插件」，而是**界面本身就是插件**。每个面板、设置页、命令面板、状态栏都是。
外壳只画一个窗口，然后让开。

关掉活动栏，图标消失，设置齿轮还在——因为它是另一个插件。那一列变空，但不会坏，宿主里
没有任何一行「活动栏」的代码需要拆。内置插件能占的位置，第三方插件同样能占：面板、对话
卡片、命令、快捷键、主题、代理工具、模型来源、技能、MCP 服务。应用运行中装上就立即生效，
卸掉时它的贡献会被干净地撤回。

契约是一个包而不是一页文档：清单 schema、UI 插槽、多语言文案和主题 token 都在
`packages/plugin-api` 里，宿主校验插件时引用的就是同一个模块。在这个工作区里写的插件，
按它将来被检查的那份定义做类型检查。

![每个界面都是插件](docs/screenshots/10-plugins.png)

列表里每一行都是可以关掉的插件——活动栏、命令面板、浏览器、diff 卡片。没有哪一项被特殊
对待。

### 生成式界面，没有 schema 层

多数所谓「生成式界面」是让模型去填一个 schema。这里是更直接的做法：模型写 HTML，而它在
模型还没写完的时候就已经出现在屏幕上了。

- **没有 schema 层。** 就是一段 HTML、CSS 和可选 JS，不是让模型填的表单。
- **参数还没传完就开始渲染。** 工具调用的参数还在传输时卡片已经在画了，图表是一点点长
  出来的，不是等半天然后一次性出现。
- **原地修改，不重绘。** 每一块新内容都就地更新，滚动位置、焦点和图表状态在每次更新后
  都还在。

![模型自己写的卡片](docs/screenshots/05-widget.png)

这张卡片是模型自己写的 HTML。它按自己画出来的内容定了尺寸，在需要人判断的地方写明了假设，
也能导出成独立文件。

### 站在 Pi 上，但不碰你的 Pi

WanderPilot 通过公开 SDK 驱动 `@earendil-works/pi-coding-agent`。你已有的扩展、技能、
MCP 服务和主题继续生效，而且不会改写 `~/.pi` 或 `~/.agents`。

在一台本来就在用 Pi 的机器上打开，你配过的一切都在。没有导入步骤，没有迁移对话框，也
没有第二份需要同步的副本。

### 长任务也看得清

长任务正是多数助手露怯的地方：你跟丢了，没法纠偏，最后只能读一段总结然后祈祷它是对的。

- **子代理**有独立的上下文窗口和会话文件。嵌套委派相对主会话有深度上限，每个子代理的
  步骤收进一张卡片。
- **转向**：运行中直接打字纠正。消息会等当前工具调用结束再交给模型，而不是中断这一轮、
  把已有工作全丢掉。
- **看得见的计划**：代理自己维护清单，行内折叠一份、角落停靠一份，不用问它也能知道进行
  到哪。

![一轮对话展开的样子](docs/screenshots/04-conversation.png)

步骤收进一张卡片，带各自的耗时和 token 花费；改动直接显示成 diff；侧边栏记的是这一轮的
真实账目，不是估算。

## 能力

**跟代理一起干活**

- **改动审查**：行内 diff、键盘驱动的审查浮层、按 hunk 回退
- **子代理**：输入框上方的代理队列，显示任务、耗时、token 与子会话记录
- **计划与干预**：由待办驱动的折叠计划卡，加一个可以在执行中调整方向的浮动面板
- **记忆**：全局与项目两级作用域，自动提取，发送时注入

**它驱动的工具**

- **真工具**：可访问 DevTools 协议的浏览器、多路 PTY、Git 暂存与提交
- **生成式 UI**：HTML/SVG 卡片边生成边渲染，按自己画的内容定尺寸，可导出成独立文件

**工作台本身**

- **插件体系**：UI 插槽、命令、快捷键、主题、代理工具、模型来源、技能；运行时安装与开关，不需重启
- **用量**：token、成本、速度、缓存命中率，直接读 Pi 自己的会话文件，不做任何埋点
- **双语**：中英文可实时切换；回复语言与界面语言互不影响

审查浮层走 Vim 键位，任意一行可以留言，回退以 hunk 为单位而不是整个文件。

![改动审查](docs/screenshots/06-change-review.png)

完整清单见 [docs/features.md](docs/features.md)，内置插件见 [docs/plugins.md](docs/plugins.md)。

## 隐私：不收集你的任何信息

**这是底线，不是可选项。**

WanderPilot 没有遥测、没有崩溃上报、没有使用统计、没有设备指纹——应用不会向任何
服务器发送你的数据。没有账号体系，不需要登录，也不需要联网才能启动。

- **不收集**：使用行为、崩溃信息、错误日志、功能偏好、设备信息
- **不上报**：没有后端，没有埋点，代码里没有任何上报端点
- **不外传**：会话、文件、密钥、日志全部只在本机。密钥保存在系统钥匙串里，
  插件拿不到别人的数据
- **不联网也能用**：只有你主动调用模型、更新检查或浏览网页时才会产生网络请求，
  而且都是你配置的地址

### 出问题时怎么办

诊断日志**只写在本机**，你自己看、自己导出。要给开发者反馈时，由你决定发什么：

设置 → 诊断 → 复制诊断信息（或导出文件），然后贴进 issue。

我们不主动拿，也不暗自上传。

## 快速开始

需要 **Node 24** 和 **pnpm 10**。Electron 43 内置的就是 Node 24，让测试和运行跑在同一个
大版本上，免得上线才发现用了 24 才有的 API。`.nvmrc` 钉住 Node 版本，
`package.json` → `packageManager` 钉住 pnpm（`corepack enable` 会读到）。

```bash
git clone git@github.com:wandergis/wanderpilot.git
cd wanderpilot
pnpm install
pnpm rebuild:native   # node-pty 对齐 Electron 的 ABI，首次必做
pnpm dev
```

`pnpm dev` 会从 `.workbench/runtime` 复制一份 Electron bundle 再启动，并设置
`CFBundleName = WanderPilot`。macOS 的菜单栏标题取自运行中的 bundle，而不是菜单模板，
所以在开发态菜单栏也显示 **WanderPilot**，并且带 **设置…**（⌘,）。

不打包 DMG 就想看发布态的样子：

```bash
pnpm dev:hidden   # WANDERPILOT_HIDE_INTERNALS=1，隐藏内置插件、扩展与运行时管道
```

### 模型

所有模型来源都是 设置 → 提供商 里的一条提供商记录：选一个预设，base URL、协议、模型 id
就自动填好，只剩 key 要输。

没有内置网关，也没有第二条配置路径 —— 保存、探测、注册走的是同一段代码，所以在一个环境里
验证过的行为，在另一个环境里同样成立。

Pi 的 `unknown/unknown` 占位符会被过滤掉，也不会被持久化；某个提供商被禁用时，应用会
回落到第一个真实模型，而不是显示 `unknown`。

### 环境变量

| 变量 | 含义 |
| --- | --- |
| `WANDERPILOT_DATA_DIR` | 应用私有数据目录（默认 Electron `userData/workbench`） |
| `WANDERPILOT_CWD` | 展示给 Pi 的工作区 |
| `WANDERPILOT_NATIVE=off` | 跳过 `~/.pi` / `~/.agents` 发现，用于隔离测试 |
| `WANDERPILOT_HIDE_INTERNALS=1` | 在 DMG 之外强制显示发布态视图 |
| `WANDERPILOT_SHOW_INTERNALS=1` | 打包版里保留内置插件与扩展 |

如果 Electron 的安装脚本被网络挡住，可以显式下载：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
```

`pnpm package` 用的是同一个下载器，镜像前缀同样适用。

## 写一个插件

清单就是全部契约：

```json
{
  "id": "example.focus",
  "name": "Focus Studio",
  "version": "0.3.0",
  "main": "main.mjs",
  "contributes": {
    "commands": [{ "id": "focus.start", "title": "Start focus", "keybinding": "Mod+Alt+F" }],
    "ui": [{ "slot": "chat.aside", "entry": "ui/hud.mjs" }]
  }
}
```

`plugins/example-focus/` 一次覆盖了所有贡献类型——清单与 UI 本地化、设置 schema、命令、
UI 插槽、文件树菜单、主题、skill 和代理工具。可以从 定制 → 插件 → 市场中安装，也可以用
本地安装指向该目录。

插件 UI 是一个 ES 模块，通过 `wander-plugin://` 加载，用 `mount(root, api)` 挂载，
返回值在卸载时调用。插件出错会渲染成内联的失败卡片，而不是把整个工作台拖垮。

- [插件 API 参考](docs/plugin-api.md)
- [插件开发指南](docs/plugin-development-guide.md)
- [界面约定](docs/ui-conventions.md)——所有面板共享的尺寸阶梯

## 架构

```text
Electron 主进程
  WorkbenchCore
    PluginHost  ── 发现插件、校验清单、持有状态与主题
    PiEngine    ── 持有 AgentSession、ModelRuntime、DefaultResourceLoader
    IPC         ── bootstrap、会话、文件、主题、插件、命令、代理

Electron 渲染进程
  App shell     ── 标题栏 / 分栏 / 输入框 / 状态栏 / 浮层宿主
  PluginRuntime ── 暴露给插件 UI 的服务与事件总线
  Slot host     ── 加载 wander-plugin://<plugin>/<entry>，调用 mount(root, api)
```

渲染进程通过一个带路径约束的特权协议加载插件入口，按普通 ESM 执行。需要引 npm 包的入口
声明 `build/<name>.mjs`，由 `scripts/build-plugins.mjs`（esbuild，带代码分割）打包——
`@pierre/diffs` 负责改动卡片与审查，`@pierre/trees` 负责工作区浏览器。

- [架构](docs/architecture.md)
- [Pi 集成](docs/pi-integration.md)

## 打包

```bash
pnpm dist                        # release/ 下的 .app + DMG
pnpm dist:fast                   # 同上，跳过混淆
DMG_PASSWORD='…' pnpm dist:encrypted   # AES-256 加密 DMG
```

流程会把内置插件打包、混淆主进程/预加载/渲染进程以及每个插件的 `main.mjs`，再用 Electron
fuses 打包（禁用 `ELECTRON_RUN_AS_NODE`、`NODE_OPTIONS`、`--inspect`，开启 ASAR 完整性校验
与 asar-only 加载）。

**应用未签名。** 首次启动需要右键打开确认。也因为 Squirrel 会比对签名，应用内自动更新不可用
——菜单只会告诉你有没有新版本，然后打开下载页。

- [分发与签名](docs/distribution.md)
- [运行时与内置工具](docs/runtime.md)

## 开发

```bash
pnpm typecheck    # tsc --noEmit
pnpm lint         # oxlint + 面板 chrome token 检查
pnpm test         # vitest，114 个文件 / 834 个用例
pnpm build:plugins
```

`pnpm e2e` 会驱动真实应用、跑真实模型并截图，一次约五分钟，所以只在跨模块改动和发布前跑，
不当作日常保险。验证顺序见 [CONTRIBUTING.zh-CN.md](CONTRIBUTING.zh-CN.md)；在本仓库里改代码
必须遵守的约束见 [AGENTS.md](AGENTS.md)。

## 已知限制

- **Electron 锁定 43.3.0**：45 在 macOS 上启动即被终止，43 是已验证的版本
- **未签名**：Gatekeeper 需要手动确认；这是本地构建，不是签名发布版
- **插件没有沙箱**：插件代码在渲染进程中运行，拥有完整应用权限，只安装你信任的插件
- **纯本地**：没有后端、账号、云同步、容器或虚拟机

## 许可证

[MIT](LICENSE) —— 现在就定下来，是为了以后不用改。

仓库目前是私有的，因为功能还在动。MIT 是它开源时会采用的协议，不是「现在已经开源」的声明——
此刻没有授予任何权利。把选择提前定死，是为了等到开放那天不需要宣布重新授权、不需要挨个问贡献者、
也不会让插件作者怀疑自己做的东西还算不算数。

选 MIT 而不是 Apache-2.0：Apache 多出来的那些条款——专利授权和它的报复性条款——保护的是专利组合，
这个项目没有。而它为此付出的代价是摩擦：要额外带一个 `NOTICE` 文件，要标注修改。
对一个「第三方不用打招呼就能写插件」为前提的项目，更短的那个协议更合适。