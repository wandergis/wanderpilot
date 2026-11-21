# Plugin API 能力差距分析

对照对象：VS Code、Obsidian、Figma、Chrome MV3、Raycast、Zed。结论先行：

与 dsh（Cordis）插件体系的对照、已落地范围与局限另见
[plugin-systems.md](plugin-systems.md)；本文只讨论与主流扩展模型的 API 差距。

我们缺的不是“能做什么”的 API。当前插件在主进程能直接用 Node，在渲染进程能直接操作
DOM，终端、浏览器、Git、文件、Agent、进程、MCP 都已开放，自由度接近 Obsidian，明显
高于 VS Code。P0 的**激活模型、配置、密钥、能力披露**与**故障隔离**已经落地；真正缺的
是生态组合与分发信任：**产物渲染器与动态面板、市场签名与更新**。

这不是企业产品，不建议先上重权限模型。更合适的是“自由优先 + 知情信任 + 可恢复”：
默认全信任，不弹权限请求；安装时披露插件能做什么；出问题时能一键禁用、看审计、回滚。

## 自由优先的取舍（推荐）

- **默认全信任**：内置、本地目录安装、开发链接的插件拥有完整 Node 与 DOM，不拦截能力，
  对齐 Obsidian 的模型。
- **市场插件也默认全信任**：首次安装展示能力披露与来源，用户点一次“信任并启用”即可；
  不做逐项权限弹窗，避免把个人工具做成企业 MDM。
- **四件事必须有**：
  1. 披露：manifest 的 `capabilities` 只用于安装说明、搜索过滤和设置页展示，不在运行时阻断。
  2. 隔离故障：社区插件主模块放进 Electron `utilityProcess`，仍是完整 Node，但崩溃或死循环
     不会拖垮主进程；内置插件保留进程内加载。
  3. 可恢复：审计日志（启动进程、写工作区外文件、访问密钥、打开外部链接）、插件禁用/卸载、
     密钥轮换、已有文件快照。
  4. 可选严格模式：需要的人再在设置里开启 sandbox / 域名白名单 / 只读工作区，不默认强加。
- **风险要说清**：全信任意味着没有安全边界。插件能读 SSH key、对话记录、API Key，也能
  执行任意命令。只装信得过的插件；不要对不可信来源开启自动更新。
- **密钥文件只防误泄漏**：`secrets.json`（0600）不是沙箱，恶意插件在主进程仍可绕过；不要把它
  宣传成安全隔离。应用不调用系统钥匙串，避免未签名构建反复弹窗。

## 主流规范在解决什么

| 平台 | 核心机制 | 对我们的启示 |
| --- | --- | --- |
| VS Code | `contributes` 声明式贡献点、`activationEvents` 惰性激活、`engines.vscode` 兼容声明、`configuration` / `menus` / `views` / `keybindings`、`when` 上下文键、`ExtensionContext` 的 `globalState` / `workspaceState` / `secrets`、`extension.exports`、独立 extension host 进程 | 生态标准最完整；我们最缺的是它的“声明 + 生命周期 + 兼容”三层 |
| Obsidian | `addCommand` / `addRibbonIcon` / `addStatusBarItem`、`registerView` / `registerMarkdownPostProcessor` / `registerEditorExtension`、`loadData` / `saveData`、`SettingTab`（1.13 起有声明式设置 API）、完整 DOM 与桌面端 Node | 自由度与我们最接近；它证明“全信任 + 丰富 API”可以长出生态，但代价是没有权限边界 |
| Figma | manifest 声明能力、`documentAccess`、`networkAccess` 域名白名单、主线程沙箱 + UI iframe、`showUI` + `postMessage` | 高自由度和可审计可以并存：UI 在 iframe，能力按 manifest 授权 |
| Chrome MV3 | `permissions` / `host_permissions` / `optional_permissions`、service worker、content scripts | 权限分“安装时声明”和“运行时申请”，适合插件市场 |
| Raycast | 类型化 React 组件、命令 manifest + 偏好设置、`LocalStorage`、`Clipboard`、`OAuth`、`AI` | 面向作者的“小而稳”API 更容易写出高质量扩展；OAuth/密钥是标配 |
| Zed | `extension.toml`、`schema_version`、WASM 宿主、`process` / `http` / 下载路径的能力白名单 | 用 WASM + 细粒度 allowlist 做隔离，适合不可信扩展 |

参考：

- https://code.visualstudio.com/api/references/contribution-points
- https://code.visualstudio.com/api/working-with-extensions/extension-host
- https://docs.obsidian.md/Plugins/Getting+started/Build+a+plugin
- https://docs.obsidian.md/Plugins/User+interface/Views
- https://developers.figma.com/docs/plugins/manifest/
- https://developer.chrome.com/docs/extensions/reference/manifest/permissions
- https://developers.raycast.com/api-reference/storage
- https://zed.dev/docs/extensions/developing-extensions

## 我们已有什么

| 能力 | 现状 |
| --- | --- |
| 命令与快捷键 | `contributes.commands` + `keybinding`，支持冲突检测、用户覆盖、命令面板 |
| UI 挂载 | 15 个固定 slot；`right.panel` 支持多插件多标签页 |
| 对话卡片 | `chatBlocks` 按工具名或自定义 block 接管，支持流式参数 |
| 输入框上下文 | `contributes.context` 提供 `@` 文件/自定义来源 |
| 主题 | `contributes.themes`，Pi 主题可转换 |
| 技能 | `contributes.skills`，支持启停 |
| Agent 工具 | `ctx.agent.registerTool`，带 JSON Schema、`AbortSignal`、流式进度 |
| 模型提供商 | `ctx.agent.registerProvider`，支持 OpenAI 兼容与原生协议 |
| MCP / Pi 扩展包 | `services.harness` 安装、启停、移除 |
| 插件自带 MCP 服务器 | `contributes.mcpServers` 声明 stdio / http，宿主按 `plugin-<id>-<键>` 内存注册，插件开关走差异重连，不写用户 `mcp.json` |
| 一次性补全 | `ctx.services.agent.complete`，无工具、不读 transcript、不进入会话；每次 60s、每插件每分钟 8 次 |
| 宿主服务 | workspace / files / search / git / terminal / browser / sessions / memory / processes / automations |
| 事件 | `theme`、`chat`、`session`、`files`、`terminal`、`settings`、`workspace` 等 |
| 工具中间件 | `ctx.tools.intercept`：`before` 可拦截或改写参数，`after` 可改写结果，覆盖内置 / 插件 / MCP / codemode 调用 |
| Agent 钩子 | `ctx.agent.hooks.on`：上下文注入、Provider 请求/响应/请求头、压缩前后，六个钩子，内置与 worker 插件通用 |
| 持久化 | 插件级 `store`，主进程与 UI 共享 |
| i18n | 插件自带 `ui/locales.mjs`，缺语言回退英文 |
| 激活 | `activationEvents`：`onStartup` / `onCommand` / `workspaceContains` |
| 能力披露 | manifest `capabilities`，Customize 展示，不拦截 |
| 配置 | `contributes.configuration` + `ctx.settings` / `api.settings`，自动表单 |
| 密钥 | `ctx.secrets`（0600 文件），UI 只读写不读明文 |
| 诊断 | 四级日志 + output channel + 每插件环形缓冲，Customize 内置 Logs/Reload |
| 进度 | `ctx.ui.progress`，可取消、可增量，宿主渲染进度卡 |
| 认证 | `services.auth.oauth`，系统浏览器 + 回环地址 + PKCE |
| 文件监听 | `ctx.watch(patterns, listener)`，随工作区切换自动释放 |

## 差距清单

### P0：自由生态的地基

**1. 能力披露（不拦截）— 已实现**

- manifest 现在接受 `capabilities`（`fs`、`process`、`network`、`secrets`、`clipboard`、
  `agent`、`browser`、`terminal`、`ui`），Customize 页按插件展示。
- 只做披露，不在运行时阻断；严格模式仍未实现，也仍不建议默认开启。
- 剩余：市场来源的一次性“信任并启用”交互、审计日志与“最近动作”。
- 参考：Obsidian 默认全信任、Chrome 的可选权限只作为“严格模式”的实现参考。

**2. 激活事件与惰性加载 — 已实现**

- manifest 接受 `activationEvents: onStartup | onCommand:<id> | workspaceContains:<path>`；
  省略时按 `onStartup` 处理，现有插件行为不变。
- 只有惰性事件的插件启动后为 `status: "inactive"`：清单里的 UI、主题、技能和命令仍然可见，
  首次执行命令或工作区命中时才加载主模块。
- 工具和 provider 在激活时注册，所以贡献这两类能力的插件必须保留 `onStartup`；目前没有
  声明式工具清单，因此不支持 `onAgentTool` / `onView`。

**3. 密钥存储 — 已实现**

- `ctx.secrets.get/set/delete/keys()` 按插件命名空间存于主进程，写入
  `<dataDir>/secrets.json`（0600），不调用 Electron `safeStorage` 或系统钥匙串。
- UI 侧只暴露 `has/set/delete/keys`，明文不回传 renderer。
- 剩余：Provider 插件仍通过 Pi profile 管理 `apiKey`，尚未迁移到 `secrets`；迁移需要同时
  改 `pi-bridge` 的 provider 快照，避免 UI 继续拿到明文。
- 参考：VS Code `SecretStorage`、Raycast `OAuth`。

**4. 配置 schema 与作用域 — 已实现**

- `contributes.configuration` 支持 `string | number | boolean`、`default`、`enum`、
  `minimum`、`maximum` 和 `scope: global | workspace`。
- `ctx.settings.get/set` 与 `api.settings` 读取合并结果；宿主拒绝未知 key、类型不符、
  enum 未命中和越界值，并按工作区保存覆盖值。
- Customize 的插件列表自动渲染配置表单；管理页通过 `services.plugins.settings(id)` /
  `setSettings(id, patch)` 编辑其他插件。
- 剩余：没有 `onDidChange`；插件在 `set` 后需要自行重新读取。
- 参考：VS Code `configuration`、Obsidian 1.13 的声明式设置。

### P1：生态组合与体验

**5. 插件自有 RPC 与跨插件导出 — 已实现**

- `ctx.rpc.handle/invoke/emit/on` 与 `api.rpc.invoke/invokePlugin/on` 已打通主进程、worker 与
  渲染层；目标插件未激活时按需激活。`plugin-rpc` 事件按 pluginId + event 过滤，停用或崩溃时
  清理全部通道。
- `ctx.exports.provide/consume` 与 `api.services.exports.consume` 提供只读值级契约；禁用插件
  不再暴露旧导出，避免拿到过期模块状态。
- 剩余：动态 `ui.openPanel({ entry })` 还没有声明式面板入口，仍以 manifest 的 `ui` 贡献为
  准；流式 RPC 返回与取消留到出现真实需求再加。
- 参考：VS Code webview 的 `postMessage` + `extension.exports` 组合。

**6. 社区插件故障隔离（可靠性，不是权限）**

- 状态：已实现。内置插件保持进程内；安装在用户目录的插件主模块运行在 Electron
  `utilityProcess`，仍然是完整 Node 权限。worker 崩溃、未捕获异常或退出时，宿主把插件标记为
  `error` 并撤下贡献，禁用再启用即可重启。
- 剩余：UI 运行时错误目前按 `wander-plugin://` 栈归属，安装型插件一分钟内三次失败会自动禁用；
  内置插件只记录日志。若要做“无感重启”，再补自动重启与退避。
- 参考：VS Code extension host 的进程模型，但不收紧能力。

**7. 版本兼容与插件间契约 — 已实现**

- manifest 接受 `engines.workbench`（裸版本与 `^ ~ >= <= > < =` 范围）和
  `extensionDependencies`；版本不满足、依赖缺失/禁用/失败都会让插件停在 `error`，依赖按
  深度优先激活并防环。
- 导出注册表见第 5 项；`activate` 仍只返回 disposer，契约不混入生命周期语义。
- 剩余：宿主尚未实现 N-1 兼容矩阵与弃用警告，`apiVersion` 仍是字面量 `1.0`。
- 参考：VS Code `engines.vscode`、`extensionDependencies`、`extension.exports`。

**8. 主进程可用的宿主 UI 原语 — 已实现**

- `ctx.ui.pick/input/confirm` 与 `ctx.ui.clipboard.writeText/readText` 已可用，主进程与 worker
  都走同一套宿主实现；`pick`/`input` 由渲染层弹层阻塞返回，取消、Esc、超时都返回
  `undefined`，`confirm` 走原生对话框。
- worker 侧同样暴露这组原语，安装型插件不需要额外 IPC。
- `ctx.notify({ message, tone, actions })` 已支持带命令按钮的 toast；
  `ctx.ui.progress({ title, message, cancellable }, task)` 已实现，宿主渲染可取消的进度卡，
  任务通过 `report(message, percent?)` 增量更新，取消时 `signal` 中止。
- 参考：VS Code `window.showQuickPick` / `withProgress`、Raycast `Clipboard`。

**9. 菜单与 `when` 上下文 — 基础能力已实现**

- `contributes.menus` 支持 `files.context` / `chat.message` / `chat.tool` / `editor.title`
  四个位置，命令必须与同一插件的 `contributes.commands` 对齐；非法 `when` 在清单校验期
  直接报错。
- `when` 解析器支持裸键、`!`、`&&`、`||`、括号、字符串/数字比较与 `=~ /regex/`；未知上下文
  键按 false 处理，不会抛错。
- UI 通过 `api.menus.list(location, context)` 读取已过滤的条目；文件树右键已接入
  `files.context`。会话消息、工具卡与编辑器标题栏的宿主菜单面还未接入。
- 剩余：`workspaceFolder` / `panelId` / `hasSelection` 等更多上下文键，以及分组排序的视觉
  呈现（现在按 `order` 扁平排）。
- 参考：VS Code `menus` / `when` clauses。

**10. 自定义文件与产物渲染器 — 已实现**

- `contributes.fileViewers` 支持按扩展名/MIME 声明、`priority` 排序；文件面板在内置预览前
  询问 `api.fileViewers.match(path)` 并用 `api.fileViewers.mount(root, viewer, context)` 挂载
  胜出的渲染器，入口导出 `mount(root, api, context)` 即可。
- 渲染器是纯 UI 入口：不激活插件主模块，惰性插件也能提供；清理函数在切换标签时调用。
- `contributes.artifactRenderers` 支持按 `kinds` / 扩展名匹配并挂载插件行渲染器，
  `api.artifactRenderers.match/mount` 与预览器共用同一套入口约定。
- 动态面板已补齐：`api.ui.openPanel({ id, entry, title, width })` 在宿主浮层挂载插件自带
  模块并返回关闭函数；插件被禁用或快照丢失时自动关闭。

**11. 注册表信任与更新 — 校验已实现**

- 注册表条目支持 `minAppVersion`、`apiVersion`、`capabilities`、`checksums`（相对路径 →
  sha256）、`signature`、`changelog`。安装前校验最低版本与 API 版本，逐文件核对 sha256，
  路径逃逸和哈希不符都会中止复制。
- `capabilities` 只做安装披露，`signature` 仅记录；没有引入远程下载、签名验签与自动更新。
- 剩余：更新检查、版本回滚、签名验证；`downloadUrl` 仍未加入，本地注册表是唯一来源。
- 参考：Obsidian 社区插件、VS Code Marketplace / OpenVSX。

**12. 工具中间件 — 已实现**

- `ctx.tools.intercept({ id, order, tools, before, after })` 提供可组合的工具链，覆盖内置、
  插件、MCP 与 codemode 调用；`before` 返回 `{ block, reason, terminate? }` 拒绝调用或
  `{ args }` 改写参数，`after` 可按顺序改写 `text` / `details` / `isError`。
- 链按 `order` 升序解析，参数改写对后续中间件与内置危险命令守卫同时生效；安装型插件在
  worker 内执行，单个 handler 超过 5 秒或抛错时按失败开放跳过并记入插件诊断。
- 剩余：没有声明式清单（只能在 `activate` 里注册），也不对中间件做逐项权限披露。
- 参考：dsh（DeepSeek Harness）的 Cordis 中间件链；我们只取拦截语义，不搬它的内核。

**13. 插件自带 MCP 服务器与一次性补全 — 已实现**

- `contributes.mcpServers`：清单里声明 `stdio`（裸命令 + `args`/`env`）或 `http`（`url` +
  `headers`），上限 10 个。宿主用 `pi.registerMcpServer()` 在内存注册，名字是
  `plugin-<pluginId>-<id>`（Pi 生成的工具名形如 `mcp__plugin_probe_capabilities_probe__echo`），
  绝不写入用户 `mcp.json`；插件开关是一次差异同步：不变保持连接、改过重连、禁用注销。
- `services.agent.complete({ model?, system?, messages, maxTokens?, temperature? })`：一次性
  补全，不带工具、不读 transcript、不进会话。上限 16 条消息 / 24000 字符，`maxTokens`
  默认 512 裁到 4096，60s 超时，每插件每分钟 8 次（超了抛错而不是排队）；引擎未启动时
  抛 `the Pi engine is still booting`，`onStartup` 激活的插件需要重试。
- 剩余：插件服务器不出现在 Settings → Providers（那里只编辑用户的 `mcp.json`）；补全没有
  流式、没有 `includeSessionContext`，也没有“这个插件这个月花了多少”的用量归账。
- 参考：PI-Desktop 的 `contributes.mcpServers` / `pi.agent.complete`（它额外做了 90s 与
  每分钟 8 次的同类限制，以及把插件设置注入 server env 的能力，我们没有做后者）。

### P2：长尾补齐

- **诊断 — 已实现**：`ctx.log` 支持 `debug/info/warn/error` 四级；`ctx.output.createChannel()`
  提供 `append/appendLine/clear/show/dispose`，与日志共用每插件 500 条环形缓冲。Customize →
  Plugins 每行都有 Logs 面板（级别、时间、消息、detail、清空/刷新）；`status: "error"` 的
  插件额外提供独立错误页：失败信息、捕获的堆栈（`PluginSnapshot.errorStack`）、插件目录、
  能力列表、实时日志与 Reload/禁用按钮（`services.plugins.reload(id)` 重新从磁盘加载）。
  剩余：UI 运行时错误仍只有消息（没有源码映射后的堆栈）。
- **可选严格模式**：`strictPlugins` 打开后，社区 UI 走 sandbox iframe，主模块按
  `capabilities` allowlist 过滤网络/进程；默认关闭，不影响现有插件。
- **清单本地化 — 已实现**：插件可提供 `plugin.nls.json`，在 `name`、`description`、命令、
  UI、菜单、预览器与配置的展示字段里使用整串 `%key%`；宿主按当前语言解析，缺失回退
  `en`，再回退裸 key，切换语言后即时重新本地化并刷新插件快照。
  内置插件已全部补齐 `name` / `description` 的中英文清单；打包脚本会把
  `plugin.nls.json` 与清单一起复制，DMG 里不会再出现裸 `%key%`。
- **OAuth / 认证 — 已实现**：`services.auth.oauth(options)` 走系统浏览器 + 回环地址的
  authorization-code + PKCE 流程（`ports` 可选，默认临时端口，5 分钟超时），返回
  `{ accessToken, tokenType?, refreshToken?, expiresAt?, scopes? }`。宿主不落盘 token，
  由插件配合 `ctx.secrets` 保存。Provider 插件尚未迁移到这条路径。
- **文件监听 — 已实现**：`ctx.watch(patterns, listener)` 基于 `fs.watch(recursive)` 与
  简化 glob（`**` / `*` / `?`，裸路径匹配任意深度），回调收到
  `{ event: "change" | "rename", path }`；切换工作区与停用插件时自动释放。
- **URI handler**：`registerUriHandler`，支持 `piw://` 深链打开会话/面板。
- **可操作的 toast — 已实现**：`ctx.notify({ message, tone, actions })`，按钮通过
  `commands.invoke` 执行命令。
- **树项贡献**：如果侧栏要出现“多个插件共同贡献节点”，再补 `contributes.treeItems`；
  当前整块 slot 已够用，不必提前抽象。
- **Cordis 风格服务注册 — 不做，留 exports/RPC 兜底**：dsh 插件用 `ctx.<service>` +
  `inject` 做类型化依赖注入，还能声明销毁顺序。我们没有容器，插件间组合只到
  `ctx.exports`（值级契约）与 `ctx.rpc`（调用与事件）；再往上是复制 Cordis，收益不抵
  复杂度。对应关系写在 `docs/dsh-import.md` 的能力边界一节。
- **插件新增 activity rail 页面 — 不做**：rail 是宿主页面与 overlay 的固定集合，插件
  通过 slot、`ui.openPanel({ entry })` 与 overlay 挂载；开放任意 rail 页会把导航结构交给
  第三方，和“点谁看谁”的收敛导航冲突。

## 建议里程碑

1. **M1 自由生态地基（核心已完成）**：能力披露、激活事件、secrets、配置 schema、故障
   隔离与一键禁用已实现；剩余市场来源的一次性信任与审计日志。
2. **M2 组合与体验**：插件自有 RPC、插件导出/依赖、宿主 UI 原语、菜单与 `when`、
   文件预览器、产物渲染器与动态面板、工具中间件、插件自带 MCP 服务器与一次性补全已完成。
3. **M3 分发与可选治理**：注册表版本/校验和已完成；剩余签名验证、更新检查与回滚、
   可选严格模式、诊断完善、清单本地化。

## 不建议现在做

- 不做 VS Code 扩展 API 的兼容层：表面积过大，且我们的优势是 AI/终端/浏览器原生能力。
- 不为“API 数量”堆接口：P0 已完成，下一步按 P1 顺序补 RPC、插件间契约与宿主 UI 原语。
- 不引入云端市场后端：本地签名注册表 + 静态索引足够验证生态。
- 不默认做权限拦截：`capabilities` 先只做披露；严格模式留给需要的用户手动开启。

