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

### 4.7 dsh client 插件的加载协议（实测）

之前把 `dsh.client` 一律判成「无法运行」，依据是「它是 Cordis 进程内 React 模块」。
**这个判断是错的**，实测推翻了它。

一个 dsh client 插件的全部加载约定就是：

```js
window.__ModuleLoader__.load({
  id: "dsh-status-rotator",
  factory: (require) => { … return module.exports; }
});
// module.exports = { apply(ctx), inject, name }
```

测量结果：

| 事实 | 值 |
| --- | --- |
| 整包唯一 `require` | `react`（多数）/ 再加 `@deepseek-ai/dsh-client-ui-primitives`（少数） |
| 该 primitives 库的自述 | 「Cordis-free React primitives styled only through `--dsw-*` tokens」 |
| 体积 | 653 KB（bundle 后）与 464 KB |
| 第三方运行时依赖 | **没有** |

也就是说：**不需要 Cordis 容器**。需要一个 `__ModuleLoader__`、一份 React、和一个
`ctx`。`packages/plugin-api/src/dsh-client-runtime.ts` 实现了这三样。

用真实社区包验证（三个，来自市场不同分类）：

| 插件 | 加载 | `apply(ctx)` |
| --- | --- | --- |
| dsh-session-bell | ✔ | ✔ 只差 `slots.inject` |
| dsh-tiny-aquarium | ✔ | ✔ 只差 `configForms` / `theme` |
| dsh-status-rotator | ✔ | 需要 DOM（宿主要在渲染进程里给真实 `document`） |

三个**全部加载成功**，两个 `apply` 在不接任何真实服务的情况下就跑通了。

### 4.8 已经实现的服务，和为什么只有这几个

| 服务 | 状态 | 依据 |
| --- | --- | --- |
| `locale` | 真实实现 | 三个包全部用到 |
| `effect` | 真实实现 | 三个包全部用到 |
| `theme` | 真实实现（只读） | tiny-aquarium 用到；工作台本来就有主题 |
| 其余 | 惰性占位 | 没有第二个包证明需要 |

规则：**这个文件不给「我们自己插件也需要」的能力加功能。** 那种东西属于
`PluginUiServiceApi`，两条路径都该受益。兼容层允许不完整，但不允许变成 API 本身。

未建模的服务不会抛错——返回一个可调用、可链式的空实现，并把调用路径记下来。
这既是「一个坏插件不能拖垮整个 slot」，也是兼容性报告能说清「缺哪一处」的原因。

两个踩到的坑，都是实测出来的：

1. **占位对象被当原始值用时会抛错。** `locale.getLocale`（未实现的成员）被拿去
   做字符串比较，Proxy 返回的对象没有 `Symbol.toPrimitive`，直接
   `Cannot convert object to primitive value`，`apply` 整个中断。
2. **trace 不能在创建时快照。** 第一版在 `createDshContext` 返回时把 `used`
   复制了一份，于是报告永远显示「没有用到任何服务」——包括那些跑通的插件。

### 4.9 slots 桥接（改用官方 SlotCore）

**2026-11-24 修正**：这一节原来描述的是我手写的槽位表（250 行）。读上游源码后换成
官方 `@deepseek-ai/dsh-client-ui-slots` 的 `SlotCore`——**292 行、运行时零 import**
（实测：`lib/index.js` 里 `import` 语句 0 条、`require` 调用 0 个；`cordis` 只出现在注释文字里）。

换掉的真实理由不是「更干净」，是手写版少了四件事：

| 能力 | 手写版 | 官方 `SlotCore` |
| --- | --- | --- |
| 按 `order` 排序 | 自己 sort | 注册即有序 |
| 往未声明的 slot 注册 | 静默通过 | **抛错**并提示由父 entry 声明 |
| 重复 id | 覆盖前一个 | **抛错** |
| 版本号（供 React 订阅） | 无 | `getVersion()` 单调递增 |
| children 级联清理 | 无 | dispose 递归塌陷 |

声明语义是官方的一条硬规则：**declaring is claiming**——slot 必须先由父 entry 的
`children` 表声明，才能往里注册。桥接层在构造时把白名单里的 slot 一次性声明在 `root`
下，插件仍然只调 `ctx.slots.inject/register`，感知不到这层。

同一轮还发现 dsh 自己的 **slot 目录**（`packages/extensions/cordis-client-runner/src/client/slot-catalog.ts`，
122 个 slot，5 种 kind：44 single / 49 list / 21 keyed / 3 hoc / 5 chain）。
导出成数据放在 `packages/plugin-api/src/dsh-slot-catalog.json`，桥接层按它推导 kind，
不再手写猜测——把 `shell.overlay` 写成 `single` 曾导致第二个 ambient 插件注册被拒。

原始用法（仍然有效）：


dsh 的扩展点是 `ctx.slots`，用法实测如下（来自 dsh-tiny-aquarium）：

```js
ctx.effect(() => ctx.slots.inject("sidebar.panellist", () =>
  ctx.slots.register(
    { name: "sidebar.panellist", id, order: 40, label: () => t("title") },
    Component,          // ← React 组件
  )));
```

关键点：**`register` 的第二个参数是 React 组件**。我们的插件 UI 本来就跑在渲染进程里、
React 可用，所以 dsh 组件可以直接渲染，不用重写——这是整件事便宜的原因。

映射表（`DSH_SLOT_MAP`）是有意做窄的白名单：

| dsh slot | 落到我们的 | 说明 |
| --- | --- | --- |
| `shell.overlay` | `overlay` | 整窗装饰、浮动小部件 |
| `sidebar.panellist` | `sidebar.primary` | 侧栏列表项 |
| `composer.actions` | `composer.actions` | 同名 |
| `statusbar.left` / `.right` | 同名 | |
| `shell.sidebar` | `right.panel` | 右侧检查器 |

**拒绝的 slot 会明说**：`main`、`settings.section`、`chat.composer` 没有等价位置。
把它们塞进别的地方会得到「能点到但是错的」界面，比诚实拒绝更糟。所以遇到未知
slot 时**不调用回调**，并记进 `unsupported()`，报告里能看到具体名字。

实测（真实包）：

    dsh-tiny-aquarium  apply ✔   2 处界面已挂载；无法挂载：main
                                shell.overlay     => overlay        (order -100)
                                sidebar.panellist => sidebar.primary (order 40)
    dsh-session-bell   apply ✔   无法挂载：settings.section

`inject` 的语义要注意：在 dsh 里它是「等这个 slot 就绪」的生命周期承诺，在我们这里
所有支持的 slot 都已存在，所以回调**立即执行**——但它返回的 disposer 仍然要
精确撤销这次回调注册的那几条，不能误删邻居的（同一 slot 会被多个插件共用）。

### 4.10 服务清单（本轮结束时的实际状态）

| 服务 | 状态 | 依据 |
| --- | --- | --- |
| `locale` | 真实实现 | 三个包全部用到 |
| `effect` | 真实实现 | 三个包全部用到 |
| `theme` | 真实实现（只读） | 形状按实测：`getTheme().active.colorScheme` |
| `slots` | 真实实现 | tiny-aquarium 挂了 2 处，plan-note 挂 2 处 |
| `configForms` | 真实实现 | 带 revision 的持久化文档，不是表单渲染器 |
| `sessions` | 真实实现（只读） | 形状按实测：`sessions.list.getSnapshot().ids` |
| `on` | 真实实现（白名单） | 只有 `theme/change`、`locale/change`；未知名字接受但不触发 |
| `sidebarRightTabs` | 真实实现 | **独立台账**：它声明的是 tab 类型，不是 pane 内容（见下） |
| 其余 | 惰性占位 | 没有包证明需要 |

`sidebarRightTabs` 和 `slots` 不能共用一个表。`dsh-plan-note` 分两步：

```js
ctx.sidebarRightTabs.register({ id: "plan-note", kind: "plan-note", title })  // 声明 tab 类型
ctx.slots.register({ name: "sidebar.right.pane.tab", key: "plan-note" }, Pane) // 挂 pane 内容
```

第一版把两者塞进同一个 keyed slot，第二行就被当成重复 key 拒掉了。类型是声明，
内容是贡献，两份台账。

`ctx.on(name, handler)` **必须把 payload 交给 handler**，而且形状由我们自己保证。
宿主 `PluginRuntime.emit("theme", ...)` 发的是主题 id 字符串，而 dsh 插件读的是
`payload.active.colorScheme`——直接透传会让插件在第一次主题切换时崩掉
（就是 aquarium 的 `Cannot read properties of undefined (reading 'colorScheme')`）。

**四个真实社区插件的最终结果**（真实 React，服务全部接通）：

| 插件 | apply | 界面 | 落空 |
| --- | --- | --- | --- |
| dsh-tiny-aquarium | ✔ | 2 处 | 无 |
| dsh-session-bell | ✔ | 拒绝 1 处 | 无 |
| dsh-plan-note | ✔ | 2 处 | 无 |
| dsh-status-rotator | 需 DOM | — | 只有环境限制 |

三个插件请求的每一个 `ctx` 服务都有真实实现，`summary` 的输出是
「用到的服务都有实现」——不是靠放宽判定，是确实接上了。

`primitives` 走 shim（`dsh-primitives.ts`）：只实现实测用到的那一个
`MarkdownText`，未知成员返回**可被 `extends` 的 class**——`dsh-plan-note` 会
`class X extends Dialog`，箭头函数没有 prototype，会抛
`Class extends value undefined`，而且错误落在 bundle 深处，很难关联到这里。

另外加了一道 `assertDshReact`：宿主的 React 必须带 `Component`/`useState` 等。
缺了的话 dsh 组件一 `extends` 就炸，报错指向 bundle 里的行号；在 seam 处检查能把
它变成一句人话。

### 4.10.5 为什么有的插件装上什么都不发生

`dsh-theme-holo` 装得上、`status: active`、`error` 为空，界面上一点变化都没有。
它不是坏的，是我们没有它的**挂载面**：

```
[data-composer-input]          dsh 的输入框
[data-sidebar-right-panel]     dsh 的右栏
[data-sidebar-right-guide]     dsh 的引导条
[class*="sidebarCol"]          dsh 的侧栏列
```

**这暴露了一条比 slot 更底层的分界线：**

| 插件怎么接触界面 | 我们能接吗 |
| --- | --- |
| `ctx.slots.register(...)` | ✅ 能。slot 是抽象接口，谁实现都可以 |
| `document.querySelector("dsh 的类名")` | ❌ 不能。它美化的是 dsh 那张脸 |

后者不是「插件」，是**给 dsh 的 DOM 做的皮肤**。要支持它就得把我们的节点伪装成 dsh
的结构（挂 `data-composer-input` 之类），那样每个选择器都要一个个对，而且 dsh 一改版
就全部失效。

所以做的是**诚实提示**，不是兼容：

```
1/3 可用 · 已下载
⚠ 按 dsh 的界面结构写死的（[data-holo-kind]、[data-composer-input]、
  [class*="sidebarCol"] 等 6 处），这里认不出这些节点
```

判定用 `packages/pi-bridge/src/dsh-dom-deps.ts`，它区分两种选择器：

- **self**：插件自己 `className = "x"` / `setAttribute("x", …)` 建的节点，不算依赖
- **foreign**：bundle 里没有任何地方创建它 → 是 dsh 的

两个方向的错都要防，两个方向都写了测试：

- 漏判 → 用户装了个什么都不做的插件
- 误判 → 把能用的插件标成坏的（第一版就是这么错的：`dsh-tiny-aquarium` 用
  `button:not(:disabled)` 做焦点陷阱，被算成「依赖 dsh」，一个正常工作的插件被判死）

于是加了通用选择器过滤：不含 class、不含 data 属性的选择器（`button`、`[role=x]` 之外
的纯标签组合）不参与判定。

### 4.10.55 修正：主题配色不是死路（我之前的判断是错的）

先记一个被推翻的结论。昨天我写「118 个 `--dsw-*` 变量和我们的 token 是两套
设计系统，硬映射会得到四不像，所以救不活」。**那个测量是在样式表根本没注入的时候
做的**（`holoStyles: 0`），所以量到的是「没有」，不是「对不上」。

theme 分支修好之后重新量：

```
199 条规则里，只有 11 条用 --dsw-*，188 条写死具体颜色
补上一个属性后，184 条里有 48 条命中我们的 DOM
116 个自定义属性落在 <body> 上，--dsw-alias-bg-base 读出来是 #FBF7EF
```

**变量一直都在，是我们没读。** 而且不是 118 条映射——是 **18 条**，因为我们只有
18 个 token。dsh 主题共用一套变量名，所以一张表服务所有主题包。

方向是关键：**dsw → color**，不能反过来。插件继续拥有自己的调色板，它在运行时
切换主题也能生效（它重写 dsw 的值），没提供调色板的包则通过 `var()` 回退链完全
不受影响。

接的时候踩了两个坑：

1. **桥接要写在 `body`，不是 `:root`**。dsh 把调色板写在 `<body>` 上，`html` 上的
   属性读不到下层的定义 —— 每个 `var()` 都落到 `currentColor`，界面整个变黑。
2. **素材要走插件 id，不是包名**。`wander-plugin://` 用 `dsh.theme-holo` 匹配，
   而 `LABEL` 是包名 `dsh-theme-holo`；文件在 `client/assets/` 而不是 `assets/`
   （staging 把 bundle 旁边的一切都搬进 `client/`）。

实测结果：`body #FBF7EF`、文字 `#33291C`、116 个 token 在位、零破图、插件
`active` 无错误，主题自己的立绘也显示出来了。

### 4.10.6 社区实测：三类依赖，不是一类

拿真实的社区包跑下来，插件与宿主的关系有三种，**它们的失败长得完全不一样**，
混在一起说「不兼容」是没用的：

| 依赖 | 界面表现 | 能不能修 | 例子 |
| --- | --- | --- | --- |
| `ctx.slots` | 正常 | —— | 大多数 |
| `document.querySelector` | 运行但看不到变化 | 需要补 `data-*` 别名 | dsh-theme-holo |
| `fetch('/route')` 调自己的 host 端 | 界面正确，报错是插件自己的 | 需要跑 dsh host | dsh-restart-dock |

第三种最容易误判：它渲染得好好的，只是没人应答。扫描阶段就能测出来，
所以在卡片上说清楚，而不是让人装完才发现。

**第三种已经修掉了** —— 见 4.10.7。它不需要 dsh，需要一个 HTTP server。

**实测通过的包**（全部 `status: active`、零控制台错误）：

```
dsh-artcraft-preview-panel   sidebar.panellist
dsh-emoji-panel              conversation.input.*  -> composer.actions
dsh-plugin-ui-zoom           overlay.persistent
dsh-quick-send               composer.actions
dsh-model-quick-selector     conversation.input.right
dsh-restart-dock             overlay.persistent（host 端缺失，见上）
dsh-ui-alt                   主题 + 客户端
dsh-ui-enhancer              改了页面结构（body 多 3 个节点）
dsh-code-rag-index-panel     composer.actions
dsh-sidebar-sections         cordis 依赖，仅 client 部分
dsh-tiny-aquarium / dsh-plan-note / dsh-session-bell
```

市场索引 6717 个条目；抽样 25 个名字像 UI 的包里 **24 个带 client bundle**。
所以「客户端插件」是主流形状，不是边缘情况。

**批量验收**（`scripts/check-dsh-batch.mjs`，同一个窗口连续装）：

```
8/8  OK          零渲染错误
     落到 5 种 slot：sidebar.primary / composer.actions /
     right.panel / overlay.persistent
```

三种桩答案，每一个都是被一次崩溃教出来的：

| 场景 | 返回 | 为什么 |
| --- | --- | --- |
| 顶层调用 `directoryFor(id)` | `null` | 插件有 `if (!x) return` 保护 |
| 嵌套调用 `a.b.c()` | 真 Promise | 它链 `.then/.catch/.finally` |
| resolve 出来的值 | 桩对象 | 它读字段（`if (result.ok)`） |

手写 thenable 连踩三次（then、catch、finally 各缺一次），
`Promise.resolve(桩)` 因为桩自身是 thenable 而无限递归到爆栈。
用真 Promise 一次解决。

**已知救不了的**：`@breey05/dsh-balance-widget` 需要真实的模型目录数据，
把桩填进去它从 TypeError 变成 React #482 —— 假装服务存在能让组件渲染，
但不会让它工作。这个边界要认。

### 4.10.7 host 半段：不用装 dsh，一个 http server 就够

4.10.6 里那 19 个「界面对、请求没人应答」的插件，卡点在于主进程没有任何
东西在监听。读了 dsh 的 `packages/host/webserver` 源码之后，这一层不需要 dsh：

```ts
register({ kind: 'exact' | 'prefix', path, handler })
// handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
```

`IncomingMessage`/`ServerResponse` 就是 Node 原生的，没有任何 dsh 私有类型。
所以实现是：一个 127.0.0.1 监听 + 一张路由表（最长前缀匹配、逐条 disposer）。

**提供的服务**（`packages/pi-bridge/src/dsh-host-*.ts`）：

| 服务 | 实现 |
| --- | --- |
| `webServer` | 共享 loopback server，`register` 返回 disposer |
| `settings` | 按命名空间存 `dsh-plugin-settings.json`，读时合并 schema 默认值 |
| `credentials` | **只读 `process.env`**，碰不到工作台的 provider key |
| `systemPrompt` | 注册/收集，接进 Pi 的注入点 |

**刻意不做的**：`sessions` / `workspaceRegistry` / `sessionPersistence` / `jobs` /
`loader` —— 那是 dsh 的 agent 模型，我们的会话是 Pi 的。做个壳子只会给出形状对、
内容错的答案，比缺席更糟。服务提供不了就不提供，插件用
`typeof ctx.webServer?.register === 'function'` 自己守卫。

**四个坑，每个都表现为「装上了但什么都没发生」**：

1. **已安装插件走 worker 进程。** host 半段要开 listener、持有 handler，过不了
   进程边界，`activate` 静默不执行。带 host 半段的插件现在留在主进程。
2. **包装器 import workspace 包。** 插件目录在 workspace 之外，解析不到。改成
   主进程把 ctx 通过 `api.dshHostContext` 递进去。
3. **IPC 通道名。** 注册 `dsh:host-base`，renderer 的 `invoke` 自动加
   `workbench:` 前缀。拿不到 base、fetch 改写不装，错误还被 catch 吞掉。
4. **正则又跨两层转义。** `baseURI` 是 `.../index.html`，所以要剥掉文档名，
   而这条正则经过模板和 esbuild 各一次转义，两次都静默匹配错。改成按 `/` 切分。
   这是同一个坑的第三次。

**host 半段的 npm 依赖**（`dsh-host-deps.ts`）：

多数 host 半段至少带一个依赖（`yaml`、`schemastery`、`@deepseek-ai/*`），而
staged 目录没有 `node_modules`。四个坑，每个都是「终端能过、应用里过不了」：

| 坑 | 现象 | 修法 |
| --- | --- | --- |
| 只读 `dependencies` | 数出 0，跳过安装 | 连 `peerDependencies` 一起读 |
| 抄原始 `package.json` | `EUNSUPPORTEDPROTOCOL` | 只写 name/version/type/deps |
| 抄原始 lockfile | 同上，且污染下次 | 一个都不抄，已有的删掉 |
| **`cwd` 用 workspace 根** | 同上（根因） | 在插件目录跑 |

最后一条是根因：前三条修完后错误一模一样，直到看了 `.npmrc`——那是给 pnpm 写的
（`node-linker`、`shamefully-hoist`），npm 读它就崩。

安装是 best-effort：离线、registry 挂了都不该让导入失败，失败原因写进
`.dsh-deps.json`。

**结果**：`dsh-reasoning-tiers`（原 INACTIVE）、`dsh-vps-manager`（原 ERR）、
`dsh-shell-wallpaper`、`@zzerx/dsh-plugin-daily-log`、`@ai-galaxy/dsh-sound`、
`dsh-qq-stack` 全部从 `OK*` 变成 `OK`。

**仍然缺的一类**：插件 import 了自己没声明的包（`dsh-auto-compaction` 用
`@deepseek-ai/schemastery` 但没写进任何字段），靠 main 的传递依赖碰巧工作。
这是插件的问题，不是我们的。

### 4.11 端到端实测（第三轮）：水族箱的场景 chunk 真的加载了

前两轮的「装上就能看到界面」只到挂件为止。点开浮层、场景要按需加载
`require.async("./client.scene.js")` 那一步一直是坏的，而且**没有任何错误冒出来**——
界面看起来正常，只是缸里没鱼。

真实 Electron 里的结果（`scripts/check-dsh-aquarium.mjs`）：

```
imported: [ 'skill:market:dsh-tiny-aquarium' ]   skipped: []
plugin:   { id: 'dsh.tiny-aquarium', status: 'active' }
[dsh-chunk] dsh-plugin://dsh-tiny-aquarium/client.js ok
[dsh-chunk] wander-plugin://dsh.tiny-aquarium/client/client.scene.js ok   ← 2.4 MB
点开浮层后: buttons 1 → 4, canvases 0 → 1 (2527×1498)
界面文案: tank / dimensions / stats 0 particles · foodStock 5 scoop / feed / lightOff
点 feed 后: feed → feeding
```

这一轮修掉的四个真问题，都不在单测覆盖范围内：

1. **模块系统换成官方的。** bundle 是 classic `<script>` 加载（不是 `import()`、不是
   `new Function`）；chunk 的模块 id 是 `${ownerId}/${fileName}`；注册与物化分离。
   旧的「比较前后快照取新增的那个」是猜的，取不到 `createScene`。
2. **生成器里的反引号和 TS 语法。** `clientShellModule` 整个是模板串，注释里一个
   反引号就把它截断；`Promise<void>` / `as unknown` 会原样写进 `.mjs`。
   现在 `scripts/check-shell-generator.mjs` 挂在 `pnpm lint` 里，
   **反向验证过**：把三种历史 bug 分别注回去，检查器都报红。
3. **`mount` 必须同步返回 disposer。** 加载本质是异步的，所以 loader 同步装好，
   入口加载并进 `prime` 那条 Promise 链——`async mount` 会让宿主拿着一个 Promise
   当清理函数，永远不 await。
4. **`ctx.on` 的 payload 形状。** 见 4.10。

### 4.11 端到端实测（第二轮）：两个真实插件

| 插件 | 导入 | apply | 界面 | 技能 |
| --- | --- | --- | --- | --- |
| `dsh-plan-note` | ✔ | ✔ 零缺失 | ✔ **右侧面板出现插件标签，内容正常** | — |
| `dsh-tiny-aquarium` | ✔ | ✔ 零缺失 | ✔ **右下角常驻挂件** | ✔ **6 个** |

`dsh-plan-note` 是完整的成功：右侧面板多出一个 `dsh-plan-note` 标签，点开是插件
自己的中文界面 ——「计划正文 · 批注 0 条 / 在计划里选中文字，就能加批注。」。
DOM 里 `children: 2`，`dsh-slot-item: 2`。

`dsh-tiny-aquarium` 一开始「装了但看不见」，因为两个 `overlay` 语义不同：

- dsh 的 `shell.overlay` 是**常驻**的装饰层（水族箱一直挂在角落）。
- 我们的 `overlay` 槽是**模态**的：`overlayId` 有值才渲染，点背景就关。

新增 `overlay.persistent` 槽解决：全窗口、**默认 `pointer-events: none`**、一直挂载。
插件要交互就在自己的子树上重新开启。现在水族箱挂在右下角，界面其余部分照常可点。

修的过程中撞到 **React #185（无限更新）**，两个原因叠加：

1. `configForms.getSnapshot()` 每次返回新对象。React 的 `useSyncExternalStore`
   按**引用**比较，于是每次渲染都判定「变了」，一直重渲染到中断。
   现在缓存快照，只在写入后失效。
2. 数据不存在时用 `?? {}` 兜底 —— **每次都是一个新 `{}`**，同一个坑。
   改成一个共享的冻结空对象。

还有一个设计错误：壳每次 `render()` 都 `unmount` 再重建 React root，组件因此
重新跑 effect、重新注册，React 视作循环。改成按 `slot:id` 增量挂载，只有新条目
才创建 root。

### 4.12 还差什么才能「装上就能用」

按工作量从小到大：

1. **`sessions`**。tiny-aquarium 读完会话列表画「养鱼进度」。我们有会话系统，
   缺的只是把它包成 `sessions.list.getSnapshot()/subscribe` 的形状。
2. **`@deepseek-ai/dsh-client-ui-primitives` 的替代**。那个库 Cordis-free，理论上
   可以直接打进运行时；代价是 464 KB 和一套我们控制不了的视觉。更稳的做法是提供
   同名导出、用我们的组件实现，让 `require` 解析到 shim。
3. **真正把组件渲染出来**。目前 `slots.register` 收到组件、记下它、算好了映射，
   但还没有一个宿主渲染器把它挂进真实 DOM。这是最后一段路：在 `Slot.tsx` 里读
   `dshSlots.list()`，按 `target` 分组渲染。
4. **`inject` 的顺序保证**。dsh 的 `inject: ["locale","slots"]` 表示「这些服务
   就绪后再 apply」。我们是同步给齐的，暂时不需要，但服务变多后需要。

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
