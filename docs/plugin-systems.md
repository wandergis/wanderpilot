# dsh 插件体系与工作台插件体系：取舍、现状与局限

本文记录我们对 dsh（DeepSeek Harness）插件体系与工作台自有插件体系的判断：
哪些能力值得承接、已经做到什么程度、哪些明确不做。实现细节分别见
[dsh-import.md](dsh-import.md)（导入器）、[plugin-api.md](plugin-api.md)（插件契约）与
[plugin-api-gaps.md](plugin-api-gaps.md)（与主流扩展模型的差距）。

更新于 2026-11-18。结论先写在前面。

## 结论

- **不追求 Cordis 二进制兼容**。dsh 插件是 Cordis 进程内插件，绑定
  `@deepseek-ai/cordis` 的依赖注入、client 运行时与设计系统；把整套内核搬进工作台，
  成本和不可控性都超过收益。
- **能力分两层承接**：agent 能力面（工具、命令、Provider、MCP、上下文与请求钩子）
  落到 Pi harness；UI 面落到 Workbench 插件（固定 slot + 自有 UI 入口）。
- **导入器只搬能机械转换的数据资产**：技能、主题调色板、MCP 配置。带宿主代码或
  client UI 的插件只生成移植提示词，由 agent 按我们的插件规范重写，不伪装成兼容层。
- **组合机制停在 exports / RPC**，不复制 Cordis 的服务容器、作用域与销毁顺序。
- **不开放任意 rail 页面与任意 React 组件树**，导航结构与页面归属仍由宿主收敛。

## 1. 两套体系各自是什么

### dsh（Cordis）

- 以 **profile** 为单位组织：`package.json` 的依赖与 `dsh.profile.bundles` 决定加载哪些
  bundle，`cordis.patch.yml` 按层覆盖插件条目，可选 HMR；插件通过 pnpm 安装、升级、
  移除，并受 `engines.dsh` / peer 依赖与版本豁免约束。
- 一个插件可以有 **host half** 与 **client half**：host 侧用 `ctx.tools`、`ctx.commands`、
  `ctx.skills`、`ctx.providers`、`ctx.mcp` 注册能力，用 `inject` 声明依赖；
  client 侧通过 `window.__ModuleLoader__.load` 注入 React 模块，使用 `ctx.slots` 注册
  UI、`ctx.effect` 管理销毁、`ctx.locale` 注册文案，并依赖
  `@deepseek-ai/dsh-client-ui-primitives`。
- **agent preset** 把工具集、提示词与模型绑成一组，是 dsh 里“人格 / 工作模式”的载体。
- 插件安装、更新、启用与工具调用受权限模式约束（例如 `danger-full-access` 或逐次审批）。

### 工作台

- **Pi 原生能力只读接入**：extensions、skills、MCP、providers、themes 通过公开 SDK 使用，
  不修改也不迁移 `~/.pi`、`~/.agents` 等用户目录。
- **Workbench 插件**是目录式声明：`plugin.json` 声明贡献，`main.mjs` 跑宿主侧逻辑，
  `ui/*.mjs` 负责固定 slot 的界面；安装型插件的主模块运行在 Electron
  `utilityProcess`，崩溃不拖垮主进程（可靠性隔离，不是安全沙箱）。
- **宿主服务**覆盖 workspace / files / search / git / terminal / browser / sessions /
  memory / processes / automations / harness，插件在主进程侧拥有完整 Node 能力。
- **组合**靠 `ctx.exports`（值级契约）与 `ctx.rpc`（调用与事件），没有依赖注入容器。
- **配置与密钥**：`contributes.configuration` 提供 global / workspace 两级 schema；
  密钥写在 0600 的 `secrets.json`，不调用系统钥匙串。

### 结构对照

| 维度 | dsh / Cordis | 工作台 |
| --- | --- | --- |
| 打包与版本 | profile + pnpm bundle 图，`engines.dsh`、peer、版本豁免 | 插件目录 + 本地注册表，`engines.workbench`、`extensionDependencies` |
| 组合方式 | `ctx.<service>` + `inject`，有作用域与销毁顺序 | 固定宿主 `services` + `exports` / `rpc`，无容器 |
| 生命周期 | Cordis fork / dispose，可 HMR | `activate → disposer`、Reload；安装型插件进程退出即失效 |
| UI | 任意 client 模块、设计系统、slot、overlay | 固定 slot、`ui.openPanel({ entry })`、主题与文件/产物渲染器 |
| 导航 | 插件可注册 client 页面 | 插件不能新增 rail 页面，只往宿主 slot 挂 |
| 配置 | schema + patch 层 + HMR | schema（global / workspace），无 `onDidChange` |
| 隔离 | 进程内 + 工具权限模式 | 内置进程内；安装型主模块 `utilityProcess`；UI 在 renderer |
| 分发 | 官方目录、pnpm 安装/更新/回滚、构建脚本审批 | 本地静态目录、sha256 校验；签名仅记录，无自动更新 |

## 2. 能力映射与三档边界

| dsh | 工作台落点 |
| --- | --- |
| `ctx.tools` / 工具注册 | `ctx.agent.registerTool`（JSON Schema、AbortSignal） |
| `ctx.commands` / 斜杠命令 | `contributes.commands` + `ctx.commands.handle` |
| `ctx.skills` | `contributes.skills` 或 `SKILL.md` 目录 |
| `ctx.providers` | `ctx.agent.registerProvider` |
| `ctx.mcp` / mcp-manager | profile `mcp.json` |
| 宿主事件 / 生命周期 | Pi extension hooks；插件侧 `ctx.rpc` / `ctx.exports` |
| `dsh.client` React UI | Workbench 插件 `ui/*.mjs` + 固定 slot |
| agent preset / persona | 技能 + provider 默认模型 + 会话提示，需改写 |

导入判定固定为三档，代码在 `packages/pi-bridge/src/dsh-import.ts`：

- **auto**：技能目录、可解析的主题调色板、MCP server 配置，直接生成插件或写入
  `mcp.json`。
- **partial**：同时含可导入资产与 Cordis 工具 / preset / client UI，先导入资产，其余
  生成移植提示词。
- **port**：只有宿主代码或 client UI，不执行源码，只生成移植提示词，可一键新建会话。

## 3. 已完成现状

### 3.1 dsh 导入器

- 扫描 `$DSH_HOME`（默认 `~/.dsh`）下的 profile 依赖、`dsh.profile.bundles`、
  `~/.dsh/skills`，以及 `cordis.patch.yml` 中的 `mcp-manager` / `mcpServers`。
- 技能与主题生成普通工作台插件（id 形如 `dsh.<package>`），可在插件页停用、Reload、
  移除；MCP 条目合并进 `agent/mcp.json`，同名默认跳过。
- 导入幂等：已存在的插件标为「已导入」，不会覆盖；`partial` / `port` 条目附带中文
  移植提示词（源目录、版本、检测到的能力、建议落点、禁止引入 Cordis 的约束）。
- 入口在「插件」页的「实验性」tab，导入与列表同页完成；只有「新建移植会话」会主动
  离开设置页，创建会话并发送提示词。
- 单测覆盖：技能资产、双主题调色板、MCP 归一化与合并、client 插件判定为 port、
  技能与 port 共存，共 5 条（`dsh-import.test.ts`）。

### 3.2 为承接 dsh 能力补齐的宿主 API

这部分不是 dsh 专用，而是让移植后的插件有等价表达：

| 能力 | 状态 |
| --- | --- |
| 工具注册 / Provider / 命令 / 技能 / 主题 | 已有 |
| Agent 钩子：上下文注入、Provider 请求/响应/请求头、压缩前后 | 已有（6 个钩子） |
| 工具中间件：`before` 拦截/改写参数，`after` 改写结果 | 已有，覆盖内置/插件/MCP/codemode |
| 插件间 RPC 与 exports | 已有，目标未激活时按需激活 |
| `activationEvents` 惰性激活 | 已有 |
| 配置 schema（global / workspace） | 已有，无 `onDidChange` |
| 菜单与 `when` 上下文 | 已有四个位置 |
| 文件 / 产物渲染器、动态面板 | 已有 |
| 故障隔离与诊断（worker、日志、错误页、Reload） | 已有 |
| 清单本地化 `plugin.nls.json` | 已有 |
| 注册表校验和 / 最低版本 / API 版本 | 已有；签名未验签 |
| 自带 MCP 服务器（`contributes.mcpServers`） | 已有；内存注册，不写用户 `mcp.json` |
| 一次性补全（`services.agent.complete`） | 已有；无工具/无 transcript，每插件每分钟 8 次 |

### 3.3 明确没做

- 不加载、不执行 dsh 的 Cordis 宿主代码与 client 模块。
- 不复制 dsh 的 pnpm bundle 图、patch 层与 HMR 语义。
- 不实现 agent preset 的一等对象。
- 不开放任意 rail 页面或任意 React 组件树。
- 不做 VS Code / dsh 扩展 API 的兼容层。

## 4. 局限

### 4.1 导入器

- **只搬数据，不搬行为**：`ctx.tools`、`ctx.commands`、`ctx.providers` 的注册代码不会
  被自动执行或转译；能否移植取决于 agent 对源码的改写。
- **不做项目级扫描**：不扫描项目内 `.dsh/skills`，避免把项目作用域资产装进全局
  profile；需要时只能手工指定。
- **主题只保留颜色**：`skin.json` + `LIGHT` / `DARK` 调色板可转；动画、Canvas、
  背景图等装饰层降级为 `partial`，不会自动重建。
- **MCP 合并按名字跳过**：同名条目不会被覆盖，也没有逐字段 diff 或迁移报告。
- **单向导入**：dsh 侧后续升级不会同步进来；没有“重新扫描并升级已导入插件”的流程。
- **无 dsh 版本兼容矩阵**：不校验源插件声明的 `engines.dsh`，只按当前能读到的
  结构和能力判定；社区市场卡片会展示 `engines.dsh`，但只是提示，不阻止获取。
- **市场来源无供应链校验**：社区索引只提供名字与版本，包体来自 npm，没有签名、
  校验和或许可证审计；导入前也只做归档路径校验，不执行 dsh 代码。
- **没有自动转换与验收**：`port` 依赖一次人工/agent 会话；移植结果是否等价，目前
  只能靠插件诊断、日志与手工验证，没有对照测试夹具。

### 4.2 运行与组合

- 没有 Cordis 式依赖注入：插件不能声明 `inject`、不能获得类型化 `ctx.<service>`、
  没有作用域与确定的销毁顺序；跨插件组合只到 exports / RPC。
- 没有 HMR：安装型插件改动后要 Reload 或重启；插件 UI 的 `build/*.mjs` 也不走 HMR。
- 没有 agent preset：工具集、提示词、模型需要拆成技能、Provider 默认模型与会话提示。
- 配置没有变更通知，插件 `set` 后要自己重读。
- 安装型插件仍是完整 Node 权限；`utilityProcess` 只隔离崩溃，不是安全边界，
  也没有可选严格模式或审计日志。
- Provider 的 API Key 仍走 Pi profile，尚未迁到 `ctx.secrets`，UI 侧仍可能拿到明文。

### 4.3 UI

- 插件不能新增 rail 页面，只能挂固定 slot、overlay 与动态面板；这是为了保持
  “点谁看谁”的导航收敛，代价是 dsh client 页面必须重写成 slot 组件。
- 没有 dsh 的 client 设计系统与组件库，也没有任意组件树；视觉必须遵守
  [ui-conventions.md](ui-conventions.md) 与主题 token。
- UI 运行时错误只有消息，没有源码映射后的堆栈（主模块错误有堆栈）。

### 4.4 分发与治理

- 本地静态注册表，没有远程市场、自动更新、版本回滚。
- `signature` 只记录不验签；`capabilities` 只做披露，不在运行时拦截。
- 没有“最近动作”审计，也没有安装来源的一次性信任交互。

### 4.5 实测：社区市场的真实分布

23 个分类各取第一个插件，下载并按当前导入器分类，结果如下（2026-11-23）。

| 分类 | 插件 | 结果 | 能用什么 |
| --- | --- | --- | --- |
| 主题 | dsh-theme-holo | partial | 配色（亮/暗两套） |
| 主题 | dsh-cyber-green-theme | partial | 配色（暗） |
| 技能 | dsh-tiny-aquarium | partial | 6 个 SKILL.md |
| 技能 | dsh-desktop-sidecar | partial | 1 个 SKILL.md + 工具 |
| 技能 | dsh-video-skills | port | 工具注册（技能运行时注册，无文件） |
| 工具 | dsh-scrape-webpage | port | 工具注册 |
| 模型 | dsh-reasoning-tiers | port | Provider 注册 |
| UI | dsh-status-rotator | port | 无 |
| 通知 | dsh-session-bell | port | 无 |
| 工作流 | dsh-plan-note | port | 无 |
| 会话 | dsh-auto-compaction | port | 无（还有 preset） |
| AGI | dsh-living | port | 无（还有 preset） |
| 安全 | dsh-telemetry-redactor | port | 无 |

**能力维度统计**：`native` 6、`none` 12、`partial` 0。

结论有三条：

1. **`dsh.client` 是绝对瓶颈**。12 个里 9 个带它，而它无法机械转换——那是
   Cordis 进程内的 React 模块，依赖 dsh 自己的设计系统。这一项不解决，
   市场上绝大多数带界面的插件都只能「看提示词自己重写」。
2. **纯数据包是最可靠的落点**：技能目录、主题配色。它们不依赖运行时，
   导入即用。
3. **工具/命令/Provider 注册语义可映射，但仍然要人写**。报告里标 `native` 是指
   「有等价 API」，不是「代码能直接抄」——源码还是要改成 Workbench 的注册形式。

**技能不一定在磁盘上**。`dsh-video-skills` 名字里就有 skills，但它把技能存在
`data/skills.json` 并在激活时用代码注册，没有 `SKILL.md`。这类包被正确识别为
「运行时注册，无文件可迁移」，不会假装导入成功。

### 4.6 界面上能看到什么

每个包在列表里有一行兼容性摘要（`1/2 可用`），展开后是逐条能力清单：能力名、
状态（✓ 直接可用 / ◐ 需改写 / ✕ 无法迁移）、原始文件路径、替代方案说明。

**摘要只统计「能用」而不是「完全等价」**。一个主题的配色能搬、扫描线搬不了，
算 1/2 而不是 0/2——按 `native` 计数会让几乎所有包都显示 0，那是没用的信息。

**未下载的包不显示兼容性**，因为市场索引里只有名字、版本、分类、`engines.dsh`，
没有能力信息。要知道能不能用，必须先下 tarball。所以列表上的这一行是
「已下载」标签的一部分，不是安装前的预览。

## 5. 为什么这样取舍

- **复杂度**：Cordis 的 DI、fork/dispose、patch 层与 HMR 是一套完整运行时，复制它
  等于在 Electron 里再养一个框架；我们只需要“能力可注册、可组合、可卸载”。
- **体积与启动**：dsh client 运行时与设计系统会把插件加载路径变成第二套前端框架，
  与工作台已有的 React 外壳和主题体系冲突。
- **一致性**：工作台是单机桌面应用，导航、设置、主题、i18n 需要统一；允许插件自带
  任意页面会破坏刚收敛的交互。
- **可维护性**：导入器只做机械、可验证的转换；语义改写交给 agent，失败时至少不会
  把不可控代码带进宿主。
- **收益判断**：dsh 生态里真正可复用的是技能、主题与 MCP 配置；带 client UI 的插件
  大多绑定 dsh 的页面与设计系统，迁移成本高于重写。

## 6. 演进原则与可选下一步

原则：按真实需求补，不为“兼容”堆抽象；先保证导入可解释、移植可验证，再考虑扩大
自动化范围。

可选下一步（按收益排序）：

1. **导入可观测性**：导入报告（新增/跳过/冲突原因）、重新扫描与“已导入版本落后”
   提示，仍保持单向、不自动覆盖。
2. **移植验收清单**：把“工具 schema、命令 id、错误处理、i18n、权限披露、日志”
   固化成 agent 的移植检查表，减少一次性会话的随意性。
3. **有限机械转换**：只对高频、结构稳定的写法（如纯 `ctx.tools` 注册）做静态解析，
   生成 `registerTool` 草稿；不执行源码，不尝试转 client UI。
4. **项目级导入**：在用户显式选择时导入项目内 `.dsh/skills`，并在报告中标注作用域。
5. **组合能力**：只有当多个插件真实需要共享服务时，再考虑轻量 service registry；
   仍不引入 Cordis 容器。

## 7. 相关文档

- [dsh-import.md](dsh-import.md)：扫描范围、分类、导入结果与移植提示词。
- [plugin-api.md](plugin-api.md)：manifest、贡献点、宿主服务与生命周期。
- [plugin-api-gaps.md](plugin-api-gaps.md)：与 VS Code / Obsidian / Figma 等模型的对照、
  已实现项与差距清单。
- [plugin-development-guide.md](plugin-development-guide.md)：从空目录写一个插件。
