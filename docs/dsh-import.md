# 从 dsh 导入

两套插件体系的取舍、已完成范围与局限见 [plugin-systems.md](plugin-systems.md)；本文只讲
导入器本身的扫描、分类与结果。

入口是「插件」页里的「实验性」tab（与插件列表并列），导入内容直接渲染在同一页，
不再跳转独立页面，也没有自己的 rail 按钮。导入是一次性动作，来回切换 tab 不会丢失
插件列表、搜索词或折叠状态；只有「新建移植会话」会离开设置页进入对话，这是用户
主动的动作。

## 为什么不追求 Cordis 二进制兼容

dsh 插件是 Cordis 进程内插件，依赖 `@deepseek-ai/cordis` 的依赖注入、client
运行时和 dsh 的设计系统。直接加载这些代码需要把整套 Cordis 与 dsh client 搬进
工作台，既重又不可控。

工作台有两层可落点：

- **Pi extension / harness package**：工具、命令、Provider、钩子等宿主能力。
- **Workbench 插件**：固定 slot 的 UI、设置表单、文件/产物渲染器、主题、技能。

导入器只做能可靠机械转换的部分，其余生成移植提示词交给 agent；不伪装成
“兼容层”。

Pi 扩展能补上的 dsh 能力：

| dsh | 工作台落点 |
| --- | --- |
| `ctx.tools` / 工具注册 | `ctx.agent.registerTool`（JSON Schema、AbortSignal） |
| `ctx.commands` / 斜杠命令 | `contributes.commands` + `ctx.commands.handle` |
| `ctx.skills` | `contributes.skills` 或 `SKILL.md` 目录 |
| `ctx.providers` / LLM 适配器 | `ctx.agent.registerProvider` |
| `ctx.mcp` / mcp-manager | profile `mcp.json` |
| 宿主事件 / 生命周期 | Pi extension hooks；插件侧用 `ctx.rpc` / `ctx.exports` 组合 |
| `dsh.client` React UI | Workbench 插件 `ui/*.mjs` + 固定 slot |
| agent preset / persona | 技能或系统提示词；没有等价 preset，需改写 |

### 三档能力边界

**能直接补（语义等价，机械映射即可）**

- 工具、命令、快捷键、CLI flag：`registerTool` / `registerCommand` /
  `registerShortcut` / `registerFlag`。
- Provider 与模型：`registerProvider`，支持 OpenAI 兼容、Anthropic messages、
  自定义 `streamSimple` 与 OAuth。
- MCP server：`registerMcpServer` 或 profile `mcp.json`。
- 会话上下文注入：`ctx.agent.hooks.on("context", …)` 在每次请求前追加用户消息，
  等价于 dsh 的 prompt 层中间件；`context_with_system` 故意不开放，避免插件接管
  系统提示与工具声明。
- 工具调用拦截：Pi 的 `tool_call` / `tool_result`，工作台再用
  `ctx.tools.intercept` 统一成可组合链。
- 消息渲染：`registerMessageRenderer` / `registerEntryRenderer` /
  `registerMarkdownTransformer` 可以接管消息与 Markdown 展示。
- 模型请求改写：`ctx.agent.hooks` 的 `beforeProviderRequest` /
  `beforeProviderHeaders` / `afterProviderResponse`，对应 dsh 的 LLM 请求扩展。

**只能补一半（形式可转，语义要改写）**

- 插件间组合：dsh 用 Cordis 的 `ctx.<service>` + `inject` 做类型化依赖注入；
  我们没有容器，只有宿主固定 `services`、`ctx.exports`（值级契约）和
  `ctx.rpc`。能力可以被别的插件消费，但没有注入、作用域与销毁顺序。
- 生命周期：dsh 有 Cordis fork/dispose 与 `hmr`；我们有 `activate → disposer`、
  Reload 和安装型插件的 `utilityProcess` 隔离，够用但没有细粒度服务生命周期。
- preset / persona：dsh 把工具集、提示词、模型绑成一个 preset；我们只有技能与
  系统提示词，需要拆成「技能 + provider 默认模型 + 会话提示」三件事。
- 配置：dsh 的 schema 校验我们已有（`contributes.configuration`），但没有
  `onDidChange`，插件改完要自己重读。

**补不了（必须留在 Workbench 层或直接放弃）**

- `dsh.client` 的 React 页面与设计系统：我们的 UI 入口是固定 slot 的
  `ui/*.mjs`，没有任意组件树，也没有 dsh 的 client 组件库。
- 新增 activity rail 页面：rail 由宿主页面与 overlay 组成，插件只能往 slot 里挂，
  不能自己开一页。
- Cordis 服务容器、`using` 依赖声明、bundle 级插件图：不引入。

结论：Pi extension 覆盖 dsh 的「agent 能力面」（工具、命令、Provider、MCP、
上下文与请求钩子、消息渲染），Workbench 插件覆盖「UI 面」；插件编排这一层
只做到 exports/RPC 的组合，不复制 Cordis。所以 UI 插件必须移植到 Workbench
插件，而不是套一层 Pi extension。

## 分类

| 分类 | 判定 | 处理 |
| --- | --- | --- |
| `auto` | 技能目录、可解析的主题调色板、MCP server 配置 | 直接生成工作台插件或写入 `mcp.json` |
| `partial` | 有技能/主题，但同时有 preset、Cordis 工具或 client UI | 先导入数据资产，其余生成移植提示词 |
| `port` | 只有 Cordis 宿主代码或 dsh client UI | 不执行源码，只生成移植提示词，可一键新建会话 |

主题的 `skin.json` + `LIGHT` / `DARK` 调色板会被提取成 WorkbenchTheme；若
`client.js` 还包含动画、Canvas、背景图等装饰层，则降级为 `partial`，只自动
导入颜色。

## 扫描范围

- `$DSH_HOME`，未设置时用 `~/.dsh`；实验性 tab 的输入框可以直接改写，选择目录后
  会持久化到应用设置。
- 每个 `profiles/<name>/package.json` 的 `dependencies` 与 `dsh.profile.bundles`；
  包目录从该 profile 的 `node_modules` 解析。
- `$DSH_HOME/skills` 下的用户技能。
- `profiles/<name>/cordis.patch.yml` 与 `$DSH_HOME/cordis.patch.yml` 里的
  `mcp-manager` / `mcpServers` 配置。

不扫描项目级 `.dsh/skills`：把它装进全局 profile 会改变作用域，留到需要时再
显式导入。

## 来源二：社区插件市场

用户不必先装好 dsh。tab 顶部可以切换到「插件市场」，索引来自 dsh 社区维护的
format-1 JSON（`dsh-plugin-catalog`，镜像按顺序降级），只在内存里做搜索与分类
过滤，索引缓存 10 分钟。

流程是**先多选获取、再逐条导入**：

1. 搜索或按分类浏览，勾选想要的插件（可多选）。
2. 「获取」按 npm registry 元数据下载 tarball 到 `<appData>/dsh-market/packages/`，
   解包前校验每个条目都在 `package/` 下、没有绝对路径或 `..`。
3. 复用本机扫描同一套分类器，结果进入上方「已从市场获取」分组。
4. 只有点导入才会写插件目录或 `mcp.json`，下载与分类都不会执行 dsh 代码。

市场条目只记录名字、版本、来源与本地缓存目录；没有签名、校验和与供应链审计，
因此它定位为「找插件 + 机械导入」的入口，不是可信安装器。

## 导入结果

- 技能与主题会生成一个普通插件（id 形如 `dsh.<package>`），放进工作台 profile
  的插件目录，因此可以在「插件」页停用、Reload 或移除。
- MCP 条目合并进 `agent/mcp.json`，同名条目默认跳过；下次会话启动时生效。
- 导入是幂等的：已存在的插件会显示「已导入」，不会重复覆盖。

## 移植提示词

`port` / `partial` 条目会生成一段中文提示词，包含源目录、版本、检测到的能力
（`ctx.tools`、`ctx.commands`、`ctx.skills`、`dsh.client`、preset 等）、建议
目标（Workbench 插件或 Pi extension）以及必须遵守的移植约束。页面提供「复制
提示词」和「新建移植会话」两个动作。

提示词要求 agent 先读内置的 `plugin-development` 技能，再按能力逐项映射；
禁止引入 Cordis、复制 DI 容器或把 dsh 的 client 运行时塞进工作台。

## 已验证样本

- `dsh-network-engineer`：识别为 `partial`，技能 `network-command-kb` 与 `kb/`
  资产完整导入，preset 留给移植会话。
- `dsh-warm-charcoal-theme`：识别为 `auto`，light/dark 两套调色板转成合法
  WorkbenchTheme。
- `dsh-mcp-diff`：识别为 `port`，生成包含 `ctx.tools` / `dsh.client` 映射的
  移植提示词。
