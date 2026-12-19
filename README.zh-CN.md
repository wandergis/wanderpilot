# WanderPilot

[English](README.md) · [简体中文](README.zh-CN.md)

一个基于 Pi 编码代理的桌面工作台。它不只是一个碰巧能改文件的聊天窗口，而是一个完整的
工作区：代理在里面读代码、跑命令、交付结果，每一步都看得见，每一块界面都能替换。

![WanderPilot](docs/screenshots/02-welcome-zh.png)

## 为什么做这个

多数 agent 界面就是一个对话框加一个输入框。WanderPilot 把对话看成整个工作区的一部分：
代理可以在这里浏览文件、运行终端命令、用内置浏览器查看网页、逐个差异块地审查代码改动，
还能在回答过程中就把图表之类的界面直接画出来。

### 外壳几乎是空的

这里的插件不是「附加支持」，而是**整个界面都由插件构成**。每个面板、设置页、命令面板、
状态栏都是插件。应用外壳只负责画出一个窗口，其余全部交给插件。

关掉活动栏，它的图标会消失，但设置齿轮还在，因为那属于另一个插件。左侧那一列只是变空，
不会出问题：宿主代码里没有任何一处写着「活动栏」，也就不需要拆。内置插件能占的位置，
第三方插件同样能占——面板、对话卡片、命令、快捷键、主题、代理工具、模型来源、技能、
MCP 服务都可以。应用运行期间装上插件立刻生效；卸载时它贡献的内容会被干净地撤掉。

插件要遵守的约定本身就是一个包，而不是一页说明文档：清单里有哪些字段、界面插槽怎么定义、
多语言文案和主题变量，都放在 `packages/plugin-api` 里，宿主校验插件时用的就是这个模块。
所以在这个仓库里写插件，类型检查依据的定义和实际校验用的定义是同一份。

![每个界面都是插件](docs/screenshots/10-plugins.png)

列表里每一行都是可以关掉的插件——活动栏、命令面板、浏览器、diff 卡片。没有哪一项被特殊
对待。

### 让模型直接画界面，不需要预定义格式

多数所谓的「生成式界面」，其实是让模型往一个预先定好的格式里填内容。这里更直接：
模型自己写 HTML，而且还没写完，画出来的东西就已经显示在屏幕上了。

- **不需要预定义格式。** 模型交出来的就是一段 HTML、样式和可选的脚本，不是填表。
- **边生成边显示。** 模型还在组织工具调用参数的时候，卡片已经开始渲染了，图表是一点点
  长出来的，不用等全部生成完才出现。
- **局部更新，不整体重绘。** 每来一段新内容都就地更新，所以滚动位置、输入焦点和图表
  状态在多次更新之间都能保留。

![模型自己写的卡片](docs/screenshots/05-widget.png)

这张卡片是模型当场写的 HTML。它按自己实际画出来的内容决定高度，在需要人判断的地方
写明了假设，也可以导出成一个独立的 HTML 文件。

### 站在 Pi 上，但不碰你的 Pi

WanderPilot 通过官方 SDK 调用 `@earendil-works/pi-coding-agent`，不修改它本身。你现有的
扩展、技能、MCP 服务和主题都继续可用，`~/.pi` 和 `~/.agents` 也不会被改写。

在一台本来就装着 Pi 的机器上打开它，你已经配好的东西直接就能用：不用导入，没有迁移
对话框，也不会多出一份需要同步的配置。

### 长任务也看得清

任务一长，多数助手就开始出问题：你跟丢了进度，中途也没法纠正，最后只能读一段总结，
然后祈祷它做得对。

- **子代理**有自己的上下文窗口和会话文件，互不干扰。委派的层数相对主会话有上限，
  每个子代理的步骤会收进同一张卡片里。
- **随时打断纠正**：它跑着的时候你直接打字就行。消息会等当前这一步做完再交给模型，
  而不是把整轮工作中断、前面做的全部丢掉。
- **进度看得见**：代理自己维护一份待办清单，对话里折叠着一份，角落的面板里停靠一份，
  不用问它也能知道做到哪了。

![一轮对话展开的样子](docs/screenshots/04-conversation.png)

每一步的耗时和 token 消耗都收在同一张卡片里；代码改动直接显示成逐行的差异对比；
右侧记的是这一轮真实的开销，不是估算值。

## 能力

**和代理一起干活**

- **改动审查**：对话里直接显示差异，另有全屏审查界面，支持键盘操作，可以只撤销某一个差异块
- **子代理**：输入框上方显示正在运行的子代理，带任务、耗时、token 用量和子会话记录
- **计划与干预**：由待办清单驱动的折叠计划卡片，角落还有一块可以随时调整方向的浮动面板
- **记忆**：分全局和项目两级，自动提取，发送时注入

**它能驱动的东西**

- **真实工具**：内置浏览器（支持 DevTools 协议）、多个终端、Git 暂存与提交
- **生成式界面**：HTML/SVG 卡片边生成边显示，高度按实际内容自适应，可导出为独立文件

**工作台本身**

- **插件体系**：界面插槽、命令、快捷键、主题、代理工具、模型来源、技能；运行中即可安装和开关，不用重启
- **用量统计**：token、花费、吞吐、缓存命中率，直接读 Pi 自己的会话文件，不需要额外埋点
- **双语界面**：中英文可实时切换；回复语言和界面语言各管各的

审查界面支持 Vim 快捷键，任意一行都能留言，撤销时以一个差异块为单位，而不是整个文件。

![改动审查](docs/screenshots/06-change-review.png)

完整清单见 [docs/features.md](docs/features.md)，内置插件见 [docs/plugins.md](docs/plugins.md)。

## 隐私：不收集你的任何信息

**这是底线，不是可以关掉的选项。**

WanderPilot 没有遥测、没有崩溃上报、没有使用统计，也不做设备指纹。应用不会把你的
任何数据发到服务器上。它不需要账号，不用登录，不联网也能启动。

- **不收集**：使用习惯、崩溃信息、错误日志、功能偏好、设备信息
- **不上报**：没有后端，没有埋点，代码里找不到任何上报接口
- **不外传**：对话、文件、密钥、日志全部只留在本机。密钥存在系统钥匙串里，
  插件也读不到别的插件的数据
- **不联网也能用**：只有你主动调用模型、检查更新或浏览网页时才会联网，而且只连你
  自己配置过的地址

### 出问题时怎么办

诊断日志**只写在本机**，由你自己查看和导出。要反馈问题时，发什么由你决定：

设置 → 诊断 → 复制诊断信息（或导出成文件），然后贴进 issue。

我们不会主动来拿，也不会偷偷上传。

## 快速开始

现成的 macOS 安装包在 [Releases](https://github.com/wandergis/wanderpilot/releases)
（没有签名，第一次启动时 Gatekeeper 会让你确认一次）。

从源码构建需要 **Node 24** 和 **pnpm 10**。Electron 43 内置的正好是 Node 24，这样测试和实际运行
用的是同一个大版本，不会出现「测试能过、跑起来却用了新 API」的问题。Node 版本写在
`.nvmrc` 里，pnpm 版本写在 `package.json` 的 `packageManager` 字段里
（`corepack enable` 会读它）。

```bash
git clone https://github.com/wandergis/wanderpilot.git
cd wanderpilot
pnpm install
pnpm rebuild:native   # node-pty 对齐 Electron 的 ABI，首次必做
pnpm dev
```

`pnpm dev` 会从 `.workbench/runtime` 复制一份 Electron 再启动，并把 `CFBundleName`
设成 `WanderPilot`。macOS 的菜单栏标题取自正在运行的 bundle，而不是菜单模板，所以开发时
菜单栏同样显示 **WanderPilot**，也带有 **设置…**（⌘,）。

如果不想打包 DMG，只想看正式版的样子：

```bash
pnpm dev:hidden   # WANDERPILOT_HIDE_INTERNALS=1，隐藏内置插件、扩展和运行时内部组件
```

### 模型

每个模型来源都是 设置 → 模型来源 里的一条记录：选一个预设，接口地址、协议和模型列表
就自动填好，只需要再填密钥。

没有内置网关，也没有第二条配置路径——保存、探测、注册走的是同一段代码，所以在一种环境里
验证过的行为，换一种环境同样成立。

Pi 的 `unknown/unknown` 占位符会被过滤掉，也不会存进配置。某个来源被禁用后，应用会
自动切到第一个真实可用的模型，而不是显示 `unknown`。

### 环境变量

| 变量 | 含义 |
| --- | --- |
| `WANDERPILOT_DATA_DIR` | 应用私有数据目录（默认 Electron `userData/workbench`） |
| `WANDERPILOT_CWD` | 展示给 Pi 的工作区 |
| `WANDERPILOT_NATIVE=off` | 跳过 `~/.pi` / `~/.agents` 发现，用于隔离测试 |
| `WANDERPILOT_HIDE_INTERNALS=1` | 不在 DMG 里也强制使用正式版界面 |
| `WANDERPILOT_SHOW_INTERNALS=1` | 打包版里保留内置插件与扩展 |

如果 Electron 的安装脚本被网络挡住，可以显式下载：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
```

`pnpm package` 用的是同一个下载器，镜像前缀同样适用。

## 写一个插件

一个插件要遵守的全部约定，就在它的清单文件里：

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

`plugins/market/example-focus/` 一次用到了所有扩展点：清单和界面的多语言文案、设置项定义、
命令、界面插槽、文件树右键菜单、主题、技能和代理工具。可以从 插件 → 市场 安装，也可以在
本地安装里指向这个目录。

插件界面是一个 ES 模块，通过 `wander-plugin://` 加载，挂载时调用 `mount(root, api)`，
它返回的函数会在卸载时执行。插件出错时只在那块区域显示一张错误卡片，不会把整个工作台
带崩。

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

渲染进程通过一个受限的特权协议加载插件入口，按普通 ES 模块执行，并限制在工作目录内。
如果插件要引用 npm 包，就把入口声明成 `build/<name>.mjs`，由 `scripts/build-plugins.mjs`
用 esbuild 打包（带代码分割）——改动卡片和审查界面用的是 `@pierre/diffs`，工作区文件树
用的是 `@pierre/trees`。

- [架构](docs/architecture.md)
- [Pi 集成](docs/pi-integration.md)

## 打包

```bash
pnpm dist                        # release/ 下的 .app + DMG
pnpm dist:fast                   # 同上，跳过混淆
DMG_PASSWORD='…' pnpm dist:encrypted   # AES-256 加密 DMG
```

打包流程会先构建内置插件，再混淆主进程、预加载脚本、渲染进程和每个插件的 `main.mjs`，
最后用 Electron fuses 加固：禁用 `ELECTRON_RUN_AS_NODE`、`NODE_OPTIONS` 和 `--inspect`，
开启 ASAR 完整性校验，并且只允许从 asar 加载。

**应用没有代码签名。** 第一次启动要右键选择「打开」确认一次。也因为 Squirrel 更新时会
比对签名，应用内自动更新走不通——菜单只能告诉你有没有新版本，然后打开下载页。

- [分发与签名](docs/distribution.md)
- [运行时与内置工具](docs/runtime.md)

## 开发

```bash
pnpm typecheck    # tsc --noEmit
pnpm lint         # oxlint + 面板 chrome token 检查
pnpm test         # vitest，168 个文件 / 1585 个用例
pnpm build:plugins
```

`pnpm e2e` 会启动真实的应用、调用真实的模型并截图，一次大约五分钟，所以只在跨模块改动和
发布前跑，不作为日常检查。验证该按什么顺序做见 [CONTRIBUTING.zh-CN.md](CONTRIBUTING.zh-CN.md)；
在本仓库里改代码必须遵守的约束见 [AGENTS.md](AGENTS.md)。

## 已知限制

- **Electron 固定在 43.3.0**：45 在 macOS 上启动就会退出，43 是验证过的版本
- **没有代码签名**：首次启动需要手动确认；这是本地构建的版本，不是签名发布的
- **插件没有沙箱**：插件代码在渲染进程里运行，拥有和应用一样的权限，只安装你信得过的插件
- **只在本机运行**：没有后端，没有账号，没有云同步，也不提供容器或虚拟机

## 许可证

[MIT](LICENSE)。