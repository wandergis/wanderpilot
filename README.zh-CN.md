# WanderPilot

[English](README.md) · [简体中文](README.zh-CN.md) · [官网](https://wandergis.github.io/wanderpilot/)

建在 Pi 编码代理之上的桌面工作台。不是「一个恰好能改文件的聊天窗口」，而是代理能读、
能跑、能交付的工作区——每一步都看得见，每一块界面都可以替换。

![WanderPilot](docs/screenshots/02-welcome-zh.png)

## 为什么做这个

多数 agent 界面是「一段对话 + 一个输入框」。WanderPilot 把对话当成若干界面之一：有代理
可以浏览的文件树、可以驱动的终端、可以检查的浏览器、可以逐块审查的 diff，以及答案还在
流式输出时就出现的页面。

三条原则撑起整个设计：

- **插件到底。** 活动栏、会话列表、文件检查器、设置、主题，全都是插件。没有哪块
  「官方界面」拥有特权 API——内置插件用的就是公开的那一套。
- **生成式界面。** 模型可以直接渲染 HTML 或 SVG，边生成边显示，跑在沙箱里。对比表、
  图表、小工具，出现在对话里，而不是被文字描述一遍。
- **基于 Pi，而不是 fork。** WanderPilot 通过公开 SDK 驱动
  `@earendil-works/pi-coding-agent`。你现有的 `~/.pi` 和 `~/.agents/skills` 原样可用，
  只读加载。

## 能力

- **生成式 UI**：流式 HTML/SVG 卡片，按实际绘制尺寸自适应，可截图、可导出独立文件
- **插件体系**：UI 插槽、命令、快捷键、主题、代理工具、provider、skill；运行时安装与开关，不需重启
- **子代理**：输入框上方的代理队列，显示任务、耗时、token 与子会话记录
- **计划与干预**：由待办驱动的折叠计划卡，加一个可以在执行中调整方向的浮动面板
- **记忆**：全局与项目两级作用域，自动提取，发送时注入
- **改动审查**：行内 diff、键盘驱动的审查浮层、按 hunk 回退
- **真工具**：可访问 DevTools 协议的浏览器、多路 PTY、Git 暂存与提交
- **用量**：token、成本、速度、缓存命中率，直接读 Pi 自己的会话文件，不做任何埋点
- **双语**：中英文可实时切换；回复语言与界面语言互不影响

完整清单见 [docs/features.md](docs/features.md)，内置插件见 [docs/plugins.md](docs/plugins.md)。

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

内置的 Models 插件注册了一个名为 `magpie` 的 OpenAI 兼容提供商，模型列表在激活时从网关
的 `/models` 端点拉取，网关暴露的任何模型都能在输入框的模型选择器里选到。

这个提供商自带 key 和 URL，所以从 Dock 启动、没有 shell 环境时也能用。要换网关，设置
`WANDERPILOT_GATEWAY_URL` / `WANDERPILOT_GATEWAY_KEY`，或走 设置 → 提供商。

其他端点都在 设置 → 提供商：选一个预设，base URL、协议、模型 id 就自动填好，只剩 key 要输。
Pi 的 `unknown/unknown` 占位符会被过滤掉，也不会被持久化；网关提供商被禁用时，应用会
回落到第一个真实模型，而不是显示 `unknown`。

### 环境变量

| 变量 | 含义 |
| --- | --- |
| `OPENAI_BASE_URL` | OpenAI 兼容网关地址 |
| `OPENAI_API_KEY` | 网关 key |
| `WANDERPILOT_DATA_DIR` | 应用私有数据目录（默认 Electron `userData/workbench`） |
| `WANDERPILOT_CWD` | 展示给 Pi 的工作区 |
| `WANDERPILOT_NATIVE=off` | 跳过 `~/.pi` / `~/.agents` 发现，用于隔离测试 |
| `WANDERPILOT_HIDE_INTERNALS=1` | 在 DMG 之外强制显示发布态视图 |
| `WANDERPILOT_SHOW_INTERNALS=1` | 打包版里保留内置插件与扩展 |
| `WANDERPILOT_GATEWAY_URL` | 覆盖 Models 插件使用的提供商地址 |
| `WANDERPILOT_GATEWAY_KEY` | 覆盖网关 key（默认 `magpie`） |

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

[MIT](LICENSE)