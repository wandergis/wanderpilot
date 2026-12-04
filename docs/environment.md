# 环境变量

`WANDERPILOT_*` 全部是**本机开关**，不参与网络协议，也不会被发送到任何地方。
按用途分四组：**脚本/自动化**、**启动定位**、**开发调试**、**构建发布**。

新加一个变量时先回答两个问题：它属于哪一组？如果不设，默认行为对吗？
默认值必须让人**什么都不配也能正常用**——变量只用来改变行为，不该是使用前提。

## 脚本与自动化

这些存在的唯一理由是：**没有人坐在那里回答对话框**。手工启动不要设。

| 变量 | 作用 | 默认 |
|---|---|---|
| `WANDERPILOT_CONFIRM_QUIT=off` | 跳过「还有会话在跑，确定退出？」的确认 | 会确认 |
| `WANDERPILOT_DIALOG_TIMEOUT_MS` | 模型弹问（`AskUserQuestion`）的等待时间（毫秒） | 2 分钟 |
| `WANDERPILOT_PLUGIN_TOOL_TIMEOUT_MS` | 插件工具调用的上限；超时即失败，不会让一轮对话永久挂住 | 10 分钟 |

两个都是脚本跑起来必需的：不设第一个，`app.close()` 会卡在无人可答的确认框上；
不设第二个，模型中途弹一个问题就把排队中的消息卡满两分钟。

## 启动定位

| 变量 | 作用 | 默认 |
|---|---|---|
| `WANDERPILOT_DATA_DIR` | 应用数据目录（`plugin-state.json`、`settings.json`、会话库都在这里） | `~/Library/Application Support/WanderPilot/workbench` |
| `WANDERPILOT_CWD` | 启动时打开的工作区，优先于上次记住的那个 | 上次的工作区 |
| `WANDERPILOT_NATIVE=off` | 不加载原生外观（Ghostty 主题等） | 加载 |

`WANDERPILOT_DATA_DIR` 是**测试的整个隔离机制**：指向临时目录就等于一个全新安装。
它指向的目录里直接放 `plugin-state.json`，不要再拼一层 `workbench/`。

## 开发调试

| 变量 | 作用 |
|---|---|
| `WANDERPILOT_ONBOARDING=force` | 在源码启动时也弹首次引导（默认会跳过，见下） |
| `WANDERPILOT_DUMP_PROMPT` | 把每次发给模型的完整 prompt 写到文件 |
| `WANDERPILOT_CDP_PORT` | 远程调试端口，默认 `9333`；设成 `0` 关闭。只监听 `127.0.0.1` |
| `WANDERPILOT_SHOW_INTERNALS` / `WANDERPILOT_HIDE_INTERNALS` | 显示/隐藏只在开发时关心的面板 |
| `WANDERPILOT_EXPERIMENTAL` | `1` 显示未完成的功能（DSH 市场），`0` 隐藏。默认：打包版隐藏，开发版显示 |
| `WANDERPILOT_MEMORY_DELAY_MS` | 记忆写入的延迟，用来观察竞态 |
| `WANDERPILOT_PROJECT_ROOT` | 覆盖项目根（默认取仓库所在目录） |
| `WANDERPILOT_EXPORT_DIR` | 会话导出的落点 |

`WANDERPILOT_ONBOARDING` 值得单说：`onboarding/main.mjs` 在
`process.defaultApp === true`（源码启动）时**默认不弹**引导，否则每次跑 dev 都会被
自己的引导窗挡住。`=force` 是唯一的例外入口。

## 构建与发布

| 变量 | 作用 |
|---|---|
| `WANDERPILOT_TARGET` | 打包目标：`mac` / `win` / `linux` |
| `WANDERPILOT_ARCH` | 目标架构：`arm64` / `x64` |
| `WANDERPILOT_PLATFORM` | 目标操作系统：`darwin` / `win32`。交叉构建时用，默认取当前系统 |
| `WANDERPILOT_SKIP_OBFUSCATE` | 打包时跳过混淆（排障用） |
| `WANDERPILOT_RELEASES_URL` | 更新检查指向的发布页 |
| `WANDERPILOT_PLUGIN_REPO` | 选装插件 zip 发到哪个仓库（`owner/name`），默认 `wandergis/wanderpilot`。只在有插件声明 `distribution: "release"` 时才用得上 |

## 导入（读别人的配置）

| 变量 | 作用 |
|---|---|
| `WANDERPILOT_IMPORT_HOME` | 扫描其他工具配置时的 home 根目录 | 本机 `~` |
| `WANDERPILOT_IMPORT_CONFIG_HOME` | 配置类目录的根（`~/.config` 那类） | 本机常规位置 |
| `WANDERPILOT_IMPORT_DATA_HOME` | 数据类目录的根 | 本机常规位置 |
| `WANDERPILOT_IMPORT_SYSTEM_DIR` | 系统级配置目录 | 本机常规位置 |
| `WANDERPILOT_MCP_DEFAULTS` | MCP 默认服务器列表的来源 |

这些只在「导入提供商」时读取，用来让 `scanProviderImports` 在一个可控的目录树里跑。