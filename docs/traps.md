# Traps already hit

坑的记录。每一条都是花过时间的：症状、原因、现在怎么做。
**动到某一块之前，先看对应小节。** 规则和流程在 [AGENTS.md](../AGENTS.md)。

- [改代码用 Edit，不要用 Python 拼字符串](#改代码用-edit不要用-python-拼字符串)
- [提交信息](#提交信息)
- [环境与构建](#环境与构建)
- [发布与上传](#发布与上传)
- [快捷键](#快捷键)
- [模型与用量](#模型与用量)
- [插件与浮层](#插件与浮层)
- [产物与文件](#产物与文件)
- [字体与样式](#字体与样式)
- [内置浏览器的预览宽度](#内置浏览器的预览宽度)
- [测试与断言](#测试与断言)

## 改代码用 Edit，不要用 Python 拼字符串

用 Python 的 `str.replace` 改 JS/TS 文件，反复在转义上翻车，每次都要多花一轮：

- 正则里的 `\n` 在 Python 字符串里被吃掉一层，写进文件变成字面反斜杠 + n
- 模板字符串里的 `\\` 要根据 Python 的转义规则再猜一次
- 想改一行，结果把整个文件按 `json.dumps` 重排

**改代码用 Edit 工具，或者 `node -e` / heredoc 直接写 TS。** Python 只用来改数据
文件（JSON/YAML）和分析文本，不碰源码里的字符串字面量。

## 提交信息

- 格式 `type(scope): 中文描述`，scope 可选。`scripts/check-commit-msg.mjs` 挂在
  `pnpm lint` 里；`--range origin/main..HEAD` 查未推送的。曾经连续 24 条写成英文句子，
  所以现在是检查，不靠记性。
- 新 scope 要先加进那个脚本的白名单。拼错的 scope 比没有 scope 更糟：它看起来在
  分组，其实什么都没分。
- 标题是摘要，细节放正文。超过 100 字说明该拆。
- **改写历史前先跑 `git log origin/main..HEAD` 确认没推送**。推过的 commit 改写会让
  所有人的分支失效。

## 环境与构建

- `@pierre/diffs` 的 Shiki 目录在构建时被裁剪；新界面必须保持
  `preferredHighlighter: "highlights"`，否则没有语法定义。
- **改完 `plugins/*/ui/*.mjs` 要 `pnpm build:plugins`**（或重启 `pnpm dev`，它启动时会
  先跑）。`build/*.mjs` 不走 HMR。缓存键是 `version + dir` —— 改了 UI 还要升插件
  `version` 并重启，缺一样都还在用旧卡片。
- **改完 `main.mjs` 要 `build:plugins` + `stage-plugins` 再测**。只跑 `build:plugins`
  不会更新 `.workbench/dist`，而应用加载的是后者。
- 工作台数据目录由 `WANDERPILOT_DATA_DIR` 控制；e2e 用独立目录，避免污染真实设置。
- **`rm` 在这里是真删**。人的交互式 shell 可能有 `alias rm='trash'`，但脚本跑的是非交互
  shell，落到 `/bin/rm`。动用户数据前先写到临时目录。
- 原生发现用 `WANDERPILOT_NATIVE=off` 保证测试确定性。
- **跑 Electron 的检查脚本一律用 `launchApp()`**（`scripts/lib/test-profile.mjs`）。
  它会先注入 magpie 提供商、断言 profile 可用、再启动应用。忘了注入的后果不是"少一个
  provider"而是**引擎没有模型、回落到 Pi 目录里的 Amazon Bedrock**，满屏 `unknown`，
  看起来像产品 bug。空 profile 必须写成 `launchApp({ empty: true })` —— 让"我要一个没
  配置的 profile"出现在源码里，而不是从"忘了调用 seedProviders"里猜出来。
- 变更快照只覆盖 `write` / `edit`，且跳过 400 KB 以上文件；不要假设任意工具都可回滚。
- pnpm 默认跳过 `node-pty` 的安装脚本，回落到 `prebuilds/`，那里 `spawn-helper` 无执行
  权限，开终端直接 `posix_spawnp failed`；首次安装后必须跑 `pnpm rebuild:native`。
- pnpm 缺失用 `corepack enable` 补（不要 sudo，也不要 `npm i -g`）；版本由
  `packageManager` 字段决定。
- 安装型插件的主模块运行在 Electron `utilityProcess`：宿主侧是
  `apps/desktop/src/main/plugin-worker-host.ts`，worker 入口
  `apps/desktop/src/main/plugin-worker.mjs` 通过 `extraResources` 复制到包内。改消息协议
  要同时改两端，并保证工具结果/Provider 数据可结构化克隆；内置插件仍走进程内
  `activateMain`。
- **升级 `@earendil-works/pi-*` 时四个包的版本必须完全一致**，且各 workspace 包之间不能
  用 `^` 范围。`packages/pi-bridge` 曾写 `^1.5.2`（根上是固定 `1.5.2`），pnpm 于是装了
  两份副本；`ModelRuntime` 这类带私有成员的类在副本之间不兼容，表现为
  `Types have separate declarations of a private property 'models'`。解：全仓固定同一
  版本，然后 `rm -rf <pkg>/node_modules/@earendil-works` 再 install，最后 `find` 一下
  确认只剩一份。
- **插件里注册 provider 必须 `await` 到 activate 返回之前完成**。engine 在
  `bindExtensions` 时把 `getAgentContributions().providers` **只快照一次**，之后再注册的
  provider 会被永久丢弃。`builtin.models` 原来写 `register().catch(...)`（fire-and-forget），
  网关的 `/models` fetch 慢一拍，provider 就整场会话都不存在的 —— 表现是"模型列表里没有
  网关模型，重存一次凭据才好"，而且**不报错**。修法是 `await withDeadline(register(), 4000)`：
  等它，但别让网关拖死启动。新增插件照这个模式写。
- 判断升级是否成功看状态栏的 `Pi x.y.z` 和一次真实 turn（流式回复 + 工具卡片），不要只看
  `typecheck` 通过。
- `asarUnpack` 除了 `.node`/`.dylib`，还要覆盖从 `app.asar.unpacked` 加载的包的裸依赖：
  `@ff-labs/pi-fff → @ff-labs/fff-node → ffi-rs` 这条链缺了 `node_modules/ffi-rs/**` 会
  静默退回 `@ff-labs/fff-bun`，报 `Cannot find module 'bun:ffi'`。不需要因此内置 Bun。

## 发布与上传

- **发完直接跑 `pnpm release:check`**（`node scripts/check-release.mjs <version>`）。
  判据是四个字段：`isDraft=false`、`releases/latest` 指向本次 tag、tag 哈希 == HEAD、
  每个 asset 的 `.size` == 本地 `stat -f%z`。漏了 `latest` 那一条就发现不了 draft。
- **`gh release create <tag> <files…>` 上传失败会留下 draft**：先建 release 再传文件，
  传一半失败时 `draft: true`，`gh release view` 查得到、也有 URL，但别人看不到，URL 显示
  成 `untagged-…`。`scripts/release-local.mjs` 已改成两步：先建空 release，再逐个 POST。
- 手动修 draft：`gh release edit v<version> --draft=false --latest`。
- `gh release view` 不会告诉你是不是 draft（0.6.0 建完显示正常 URL，`releases/latest`
  却仍指向上一版）。不要靠推断，去查字段：

  ```
  gh release view v<version> --json isDraft
  gh api repos/OWNER/REPO/releases/latest --jq .tag_name
  ```

  第二条返回的不是刚发的版本，就说明没发出去。
- **上传必须显式带 `Content-Length`**。不带的话上传端点在等一个没告诉它大小的请求体，
  连接空闲被掐就 408（同一仓库实测：`gh release upload` 2.5 KB/s 五分钟超时，
  `curl -H "Content-Length: N"` 923 KB/s 五分钟传完）。
- 大文件用 `curl -T file`，不要 `--data-binary @file`（后者把整个包读进内存）。
  `-T` 配 `-X POST` 有效，实测 201。
- **打完包、建 release 之前，先 `git push`。** 0.6.0 时把「commit 版本号」和「开始打包」
  写在同一条命令里，push 忘了 —— 远端 `main` 还停在上一个提交，`gh release create`
  把 tag 建在旧 commit 上，二进制和 tag 指向的源码不是同一份。这类错误不会报错，
  只有比 `git rev-parse HEAD` 和 `git ls-remote --tags` 才看得出来。发布前固定查一遍。
- **Electron 43 不再有 `postinstall`**。`node_modules/electron/index.js` 的
  `downloadElectron()` 是在别人 `require('electron')` 时才触发下载。全新 checkout 上
  `node_modules/electron/dist` 不存在，而 `electron-builder` 直接读 `-c.electronDist`
  不会去 require 它 —— CI 报 `The specified electronDist does not exist`，本机没事
  （跑过 `pnpm dev`）。`dist.mjs` 现在检测到目录缺失就交给 electron-builder 自己下载；
  `release.yml` 也加了一步 `node -e "require('electron')"` 提前预热。
  往 `pnpm-workspace.yaml` 加 `onlyBuiltDependencies: [electron]` **没用** ——
  那个包根本没有 `scripts` 字段。
- 扩展目录按架构清理是必须的。先打 x64 再打 arm64 时，`duckdb-ext/<version>/` 下两个平台
  都会留着，electron-builder 会把 214 MB 塞进每个包 —— 多出来的那份是**跑不了的二进制**。
  注意平台名有两种拼法：release asset 是 `osx-arm64`（连字符），扩展目录是 `osx_arm64`
  （下划线），写错会静默删掉该保留的那个。
- 社区扩展按平台各自发布，不要只测一个架构就下结论。`geography` 曾经 `osx_arm64`
  返回 200 而 `osx_amd64` 是 404，只测 Intel 得出「社区还没跟上 2.x」是错的。
  哈希按平台分别 pin。

## 快捷键

- **Escape 只做「关闭 / 取消」，不中止回合。** 这条是拿一个真实 bug 换来的：七个插件用
  Escape 关面板却不调 `preventDefault`，于是「按 Esc 关面板」会连带把正在跑的回合杀掉，
  而且没有任何提示。
- 中止绑在 **`mod+.`**（macOS `Cmd+.`，其它平台 `Ctrl+.`）和 **Ctrl+C** 上。Ctrl+C 只在
  「没有选中文本」时才是中止 —— `Cmd+C` 永远是复制，判断里必须排除 `metaKey`。
- 判定逻辑在 `apps/desktop/src/renderer/abort-keys.ts` 的 `shouldAbortTurn()`，纯函数，
  所有守卫分支都有单测。**别把它内联回 App.tsx**。
- 端到端验：`node scripts/check-abort-keys.mjs`。注意 **`window.workbenchBridge.invoke`
  是 frozen 的**，想靠替换它来计数会静默失败，只能看可观察的状态。

## 模型与用量

- Pi 的 `cost` 字段是**每百万 token 的单价**，内部还要再除以 `1e6`。网关 `/v1/models`
  给的是每 token 价格，原样传进去会少算一百万倍。转换统一走
  `plugins/builtin/models/main.mjs` 的 `toCost`，不要在别处再写一份换算。

## 插件与浮层

- **`chat.floating` / `right.panel` 里的插件在容器关闭时根本没挂载**。指望插件自己
  `dispatchEvent` 通知外层"我该被展开"行不通：没有代码在运行。判断"里面有没有值得展示的
  内容"要放在宿主侧（React 层读 transcript / snapshot）。
- 浮层打开状态归宿主所有（`FloatingDock` 的 `open`），插件只负责画内容。手动关闭后不要被
  后续状态更新重新弹开。
- 插件清单（`plugin.json`）在进程启动时只读一次；改 `slot` / `id` / `entry` / `version`
  必须重启应用，改 `main.mjs` 代码 reload 就够。
- 清单字段有硬约束，写错会 fallback 成 `invalid:<dir> · v0.0.0` 且 `contributes` 全丢
  （表现为"有日志、有工具数，但没有面板"）。命令 id / UI id 必须全小写点分隔：
  `todo.clear-done` ✅，`todo.clearDone` ❌。详见
  `plugins/builtin/plugin-dev/skills/plugin-development/SKILL.md`。

### dsh 模块分工

```
packages/pi-bridge/src/
  dsh-import.ts        扫描 → 判断每个包是什么      352
  dsh-stage.ts         写出成工作台插件            337
  dsh-shell.ts         生成 ui/mount.mjs           385
  dsh-theme-extract.ts 色板抽取与推导              349
  dsh-compat.ts        兼容性表 + 移植提示         231
  dsh-dom-deps.ts      DOM 依赖与 host 路由探测    149
  dsh-mcp.ts           MCP 配置读与合并            135
  dsh-skills.ts        读 SKILL.md                 117
  dsh-import-types.ts  跨模块共享的形状            119
  dsh-shared.ts        slug / dshPluginId / readJson
  dsh-market.ts        市场索引与下载
packages/plugin-api/src/
  dsh-client-modules.ts  官方模块系统语义
  dsh-client-runtime.ts  ctx 服务与测试 helper
  dsh-slots.ts           SlotCore 桥接
  dsh-theme-bridge.ts    调色板桥 + 素材重试
  dsh-primitives.ts      primitives shim
```

`dsh-import.ts` 曾经是 1904 行、四件事，现在是 352 行、一件事。所有公开名字仍从它导出。

**拆分时的 TS 坑**：同一个名字既 `import` 又 `export { name }` 是重复标识符。
想「引入 + 转发」只能写 `export ... from`（它自己会引入），本文件要用就直接用。

### dsh 插件（`dsh.client`）专属

- **别猜协议，读上游源码**。`deepseek-harness` 是开源的，`packages/client/modules/src/client/system.ts`
  定义了全部加载语义。按插件用法反推的三处全错：bundle 是 classic `<script>`
  （不是 `import()`/`new Function`）、chunk 的 id 是 `${ownerId}/${fileName}`、
  注册与物化是分开的。
- **`clientShellModule` 是一整个模板串**，里面写的是 `.mjs` 源码。三个坑：
  1. **注释里一个反引号就截断整个模板**（踩了 5 次）。
  2. `Promise<void>` / `as unknown as T` / `satisfies` 会原样写进 `.mjs`。
  3. `\n` 在模板里是**真的换行**，要换行用 `String.fromCharCode(10)`。
  `scripts/check-shell-generator.mjs` 挂在 `pnpm lint` 里守这三条，
  **改完务必做反向验证**（把 bug 注回去看它报不报）。
- **`mount` 必须同步返回 disposer**。宿主不会 await 返回值；`async mount` 交出的是
  Promise，清理永远不执行。
- **`ctx.on(name, handler)` 的 payload 形状由我们保证**。宿主 `emit("theme", ...)` 发的是
  主题 id 字符串，dsh 插件读的是 `payload.active.colorScheme`。透传会让插件在第一次主题
  切换时崩。
- **`sidebarRightTabs` 和 `slots` 是两份台账**。前者声明 tab **类型**，后者挂 pane 内容；
  混在一起时第二行注册会被当成重复 key 拒掉。
- **槽位 kind 从官方目录推导，不要手写**。`dsh-slot-catalog.json` 来自上游
  `slot-catalog.ts`（122 个 slot）。
- **chunk 加载失败是静默的**。每条 bundle 执行都打一行 `[dsh-chunk] <url> ok|FAILED`。
- **dsh 插件的依赖有三类，失败长得完全不一样，别混着说「不兼容」**：
  1. `ctx.slots.register` —— 抽象接口，我们实现了。
  2. `document.querySelector('dsh 的类名')` —— 运行但界面上没变化，要补 `data-*` 别名。
  3. `fetch('/route')` 调自己的 host 端 —— 界面完全正确，报错来自插件自己，因为我们不跑
     dsh host。扫描阶段就能测出来（`findHostCalls`）。
- **未实现的服务：lookup 返 null，fetch 返桩**。`directoryFor(id)` 这类查询插件会
  `if (!x) return` 保护，返桩会让它通过检查然后订阅一个每次造新对象的 store，React 抛
  #185；`ctx.get('x')` 这类取对象的接口没有 null 检查，返 null 只是把崩溃挪到下一行。
- **「装得上」不等于「看得出效果」，而且后者可以提前知道**。`dsh-dom-deps.ts` 在扫描阶段
  就把它测出来并写进兼容性报告。
- **判定 DOM 依赖要防两个方向**。漏判 → 用户装了个什么都不做的插件；误判 → 把能用的插件
  标成坏的。第一版把 `button:not(:disabled)`（焦点陷阱）当成 dsh 依赖，冤枉了
  `dsh-tiny-aquarium`。含 class / data 属性的选择器才参与判定，而且要区分「插件自己建的
  节点」和「别人的节点」。两个方向都写了测试。

## 产物与文件

- `referencedArtifacts()` 只做路径规范化，**不检查文件是否存在**。模型说“要不要我生成
  `index.html`？”时那句里就有 `index.html`，直接信它会产生指向空文件的产物行。
  任何从回复文本提取路径的地方都要过一层存在性检查；主进程侧用 `existsSync`，
  渲染侧用 `files:existing` 批量确认（带路径逃逸防护）。
- 产物列表按 session 存（`artifactsBySession`）。`listArtifacts()` 会过滤磁盘上已不存在的
  条目，`recentArtifacts()` **不会**。
- 媒体扩展名有**两个**入口，别只改一个：`protocol.ts` 的 `MEDIA_MIME`
  （`MEDIA_EXTENSIONS` / `MEDIA_VIDEO_EXTENSIONS` 都从它派生）和 `artifacts.ts` 的
  `VIDEO` / `AUDIO` 集合。漏了后者，文件能播但显示成 `other`；漏了前者，识别为视频但
  协议拒播。
- 大文件不能走 data URL：媒体走 `wander-media://` + Range 请求，`readFile` 对媒体在读文件
  **之前**就返回。
- 文件树的过滤分两层：`IGNORED_DIRS`（无论开关如何都不显示）和 `.gitignore`（用户可关）。
  加测试时别拿 `dist/` 验证 gitignore，它根本走不到那一层。
- 文件树只在挂载时读一次磁盘，之后靠 agent 写入的增量同步更新。外部改动要用户点刷新才
  可见 —— 有意为之，watch 整个工作区太贵。

## 字体与样式

- `--font-terminal` 会覆盖 `--font-mono`（终端/代码区读前者）。排查“改了字体没生效”先
  grep 这两个变量。
- 插件里再定义一份 `--reader-code-size` / `--reader-code-line` 会跟根上的打架 ——
  只有一个来源，见 AGENTS.md「渲染与设计约束」。
- 字号、间距、颜色都用 token；个别面板的 chrome 阶梯在
  `docs/ui-conventions.md` 和 `scripts/check-panel-tokens.mjs`。

## 内置浏览器的预览宽度

- 面板实测只有 **307px**（侧栏 + 聊天区都展开时）。桌面网页 1440px，差 4.8 倍。
- **`<webview>` 没有 `enableDeviceEmulation`**（只有 `webContents` 有）。只能靠
  `setZoomFactor`，而 zoom 有 **0.25 硬下限**：`307 / 0.25 = 1228px`，1440 装不进去。
- 更坑的是 `getZoomFactor()` **会骗人**：请求 0.10 它返回 0.10，实际静默截到 0.25。
  要验证真实因子必须读页面的 `window.innerWidth`。
- **CSS `transform: scale()` / `zoom` 是陷阱**：媒体查询仍按面板宽度算，桌面设计会静默
  渲染成移动布局。只有 `setZoomFactor` 和 emulation 的 `viewSize` 能真正改变 CSS 视口。
- zoom 是**同源共享**的：两个预览 tab 指向同一 origin 会互相污染缩放。
  `setZoomMode('isolated')` 在 Electron 43 不存在。
- 要彻底解决只能换 `WebContentsView` + `enableDeviceEmulation`（`scale` 没有下限）。
  成本是手动同步 bounds、改造 CDP 桥和截图。
- 详细实测：`docs/research-embedded-browser-preview.md`；失败方案：
  `docs/plan-browser-preview-modes.md`。

## 测试与断言

- **别在断言里写死会变的值**：模型名、上下文窗口（`205k` → `1.0m`）、插件数量、设置分区
  数量都变过。按实际来源算：窗口用和 `formatTokens` 相同的分支格式化，插件数用
  `plugins:list` 实时读。
- React 重渲染和 CSS transition 是异步的：双击重置宽度、hover 淡入、主题变量写入 —— 都要
  `waitFor` 等状态落地再读值，不能 `click()` 完立刻 `evaluate()`。
- Markdown 文件默认打开预览模式（`.f-md`），针对源码模式的断言要认这两种容器。
- 选择器要认准结构：customize 页标题是 `.pw-page-title`（不是 `data-role="title"`）；
  `.cu-row` 同时用于已安装插件和市场条目，计数要加 `[data-plugin]`。
- 网关模型由 `builtin.models` 异步注册，Pi 读 provider 列表时可能还没注册完；新建会话还会
  丢掉当前模型回落到运行时第一个（真 OpenAI，假 key 401）。e2e 里缺了就重存凭据触发注册，
  新会话后显式 `agent:setModel` 重新 pin。
