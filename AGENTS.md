# WanderPilot · Agent Guide

本文件只记录 agent 改动本仓库时必须知道的约束、入口与验证方式。产品能力、截图和
验证故事以 `README.md` / `README.zh-CN.md` 为准；架构细节见 `docs/`，不要在这里重复。

## 项目边界

- 纯本地桌面应用：不引入后端服务、账号体系、付费、云同步、沙箱、容器或 VM。
- Pi 只通过公开 SDK 使用：不修改、不 fork `@earendil-works/pi-coding-agent`，也不破坏
  extensions / skills / MCP / custom provider / themes 五类原生能力的兼容。
- `~/.pi`、`~/.agents` 及用户其他 Pi 配置只读；不要写入、迁移或“顺手修复”。
- 提交信息用中文约定式：`类型(范围): 描述`（`feat` / `fix` / `docs` / `refactor` /
  `test` / `chore`）。
- 只改与当前任务相关的文件；不要做无关重构或顺手优化。

## 分支与提交

- 新改动先走功能分支，再 `merge --ff-only` 到主分支。
- 部署由 `.github/workflows/release.yml` 负责，打 tag 触发。

## 常用命令

```bash
pnpm install
pnpm rebuild:native          # node-pty 对齐 Electron 43，仅首次或升级后需要

pnpm typecheck
pnpm lint
pnpm test                    # vitest，测试文件与被测代码同目录
pnpm build                   # typecheck + 构建插件 + Electron 三端构建
pnpm dev                     # 开发模式；默认网关 http://127.0.0.1:3425/v1

pnpm watch:plugins           # 只构建插件，且持续监听（改一个文件只重建那一个）
```

**`watch:plugins` 只对改这个仓库里的内置插件有用。** 第三方插件的 UI 是纯 ES 模块，
宿主直接加载源码，改完 `plugin_reload` 就生效，根本没有构建这一步 —— 插件开发技能里
也**不能**写这条命令，那边的读者没有这个仓库。

本地真实会话环境：

```bash
export OPENAI_BASE_URL=http://127.0.0.1:3425/v1
export OPENAI_API_KEY=magpie
# 内置 provider 名为 magpie，模型列表从网关 /models 拉取
```

打包与端到端：

```bash
pnpm e2e
node scripts/smoke-packaged.mjs

# 分发：插件打包 + 混淆 + Electron fuses，产出 .app 与 DMG
pnpm dist
DMG_PASSWORD='…' pnpm dist:encrypted

# 分发层说明与签名/公证变量见 docs/distribution.md

# `pnpm package` 在拉取 Electron 超时时改用本地 dist：
pnpm exec electron-builder --mac dir --publish never \
  -c.electronDist=$PWD/node_modules/electron/dist
```

- Electron 固定 `43.3.0`；不要自行升级来“试试看”。
- 网络拉取 Electron 失败时可加
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`。
- Playwright 临时脚本放在 `.workbench/`（已被 gitignore），用 `tty=true` 运行；
  正式证据脚本放 `scripts/`。

## 代码地图

```text
apps/desktop          Electron main / preload / React renderer
packages/plugin-api   公开契约唯一来源：manifest、类型、主题 token、i18n
packages/plugin-host  插件发现、清单校验、生命周期、主题与贡献注册表
packages/pi-bridge    Pi SDK 引擎、事件映射、原生资源发现、危险命令拦截
plugins/builtin       工作台自身能力，全部以插件实现
plugins/example-focus 第三方插件示例（主题 / UI / 命令 / agent 能力）
scripts               插件打包、e2e、打包冒烟、headless Pi
docs                  architecture / pi-integration / plugin-api / generative-ui / runtime / evidence
```

新增或修改插件能力时：

- 契约、类型与校验集中在 `packages/plugin-api`；同步更新 `docs/plugin-api.md`。
  清单里的数量上限只能写在 `packages/plugin-api/src/manifest-limits.ts`，不要散成字面量：
  契约文档里那张上限表由它生成，`pnpm lint` 会因漂移失败（`pnpm docs:manifest` 重生成）。
- 新增一个贡献点要动四处：`manifest.ts` 的 zod schema、`plugin-host.ts` 的收集、
  `engine.ts`（或渲染层）的接线、`docs/plugin-api.md` 的契约段落。漏掉最后一步的
  表现在「已实现的贡献点」没有文档，别人只能读源码才能发现。
- 工作台自身功能也必须走插件，不要在 React 外壳里新增硬编码功能入口。
- 内置插件目录结构固定：`plugin.json`、`main.mjs`（主进程/agent 侧）、`ui/*.mjs`
  （渲染侧）。UI 入口 import npm 包时，manifest 必须指向 `scripts/build-plugins.mjs`
  产出的 `build/<name>.mjs`，不要直接引用 `node_modules`。
- 新插件至少覆盖：manifest 校验、加载/卸载、贡献注册或事件映射之一；复杂逻辑必须有测试。

## 渲染与设计约束

- 颜色、字体、间距优先使用主题 token；不要在组件里硬编码品牌色。
- 页内子视图用 tab / 分段控件切换，不要用按钮跳另一个全屏页；切换保留列表、搜索与折叠
  状态，只有「新建会话」这类完成性动作才离开当前页。
- 整页视觉契约见 `docs/ui-conventions.md`；新增页面必须复用
  `plugins/builtin/shared/page.mjs` 的 `PAGE_CSS` / `pageHeader()` / `sectionHeader()`，
  不要复制页头样式。
- 禁止用 emoji 当 UI 图标；图标用 Lucide 或内联 SVG。
- 禁止 Inter / Roboto / Arial、白底紫色渐变等模板风。
- 字体以本机自带的常用字体为优先，中文文案要落在系统中文黑体上，不能回退到宋体：
  - UI：`--font-ui` = `system-ui, -apple-system, ... PingFang SC, ...`。macOS 上即 SF Pro，
    与系统原生应用（含 VS Code）一致；用户在设置里填了字体才覆盖。
  - 代码/终端：`--font-mono` = Menlo（VS Code 默认）。`DEFAULT_TERMINAL_FONT`（定义在
    `plugins/builtin/shared/fonts.mjs`）也是 `menlo`，空值/清空选择都回落到它，不要回落到
    Nerd Font 链——没装那些字体的机器会出现难看的等宽回退。
  - `--font-display` 只用于 Latin 展示性文案（welcome hero、boot error），后面必须挂中文
    黑体回退，否则中文会掉到宋体。
- 代码字号只有一个来源：`--reader-code-size: 14px` + `--reader-code-line: 1.5`（根定义）。
  chat、Markdown 预览、文件编辑器必须一致，不要在插件里另外定义一份。
- 所有用户可见文案走 i18n：React 用 `useT()`；插件用 `api.i18n.scope` 读自己
  `ui/locales.mjs` 的词条（缺失语言回退英文，再回退核心词库）。核心词库
  `packages/plugin-api/src/i18n.ts` 只放外壳与跨插件通用文案，新增 key 必须同时补
  `EN_MESSAGES` 与 `ZH_CN_MESSAGES`，否则 typecheck 会失败。
- 工具名、命令 id、模型 id、文件路径保持原文，不翻译；插件清单里的命令标题
  （`plugin.json` 的 `title`）仍是英文，属于待办项。
- 危险命令护栏是 UX 拦截而非安全边界；不要把它描述成沙箱或权限系统。

## 先找到实际实现，再动手

**这一条排在所有验证之前，因为搞错实现位置时，后面每一步都是白做的。**

改任何 UI 之前，先确认它到底由谁渲染。这个仓库里同一个概念常常有两套实现，而只有一
套是活的：

- `ask_user_question` 走 `contributes.chatBlocks` → `plugins/builtin/harness/ui/ask.mjs`，
  **不经过** `MessageStream` 的 `ToolCard`。我在 `ToolCard` 里加了一整套问答卡片、
  样式和测试，全是不可达代码 —— 三轮样式调整都打在空气上，直到用户贴出真实截图才
  发现。
- 插件 UI 有 `ui/*.mjs` 源文件和 `build/*.mjs` 产物，`plugin.json` 指向后者。
  改源文件但没 `pnpm build:plugins`，测的还是旧代码。

所以动手前先回答这三句，答不上就别写：

1. **这个界面元素由哪个文件渲染？** 一次 `grep` 找到具体文件，不是“大概是 MessageStream”。
2. **它注册在哪里？** `plugin.json` 的哪一项、`contributes` 的哪个字段。带 `entry` 的
   看 `entry` 指向谁。
3. **我改的文件真的会被加载吗？** 在运行的应用里确认那个 DOM 节点存在，并带着我加的
   class / `data-testid`。

第 3 步不能省：**改完立刻启动 app，验证那个节点带上了我的改动**，再谈样式好不好。
样式调参也一样 —— 先截图看现在长什么样，不要凭想象改数字。

> 判断依据是实际跑起来的界面，不是代码读起来像不像。读代码得出的“应该是这里”
> 经常是错的，而且错的时候不会有任何报错提示你。

## 验证与证据

改动后的默认顺序：

1. 先跑最相关的单测或聚焦脚本。
2. `pnpm typecheck`。
3. `pnpm lint`。
4. `pnpm test`。
5. 涉及构建产物时跑 `pnpm build`；涉及真实 Pi 行为时启动一次应用。

- UI 改动必须用**当前构建**重新截图，不能复用旧产物；只更新相关截图，不做全量重拍。
- 进版本库的截图放 `docs/screenshots/`（`scripts/capture-landing.mjs` 生成）；
  验证脚本的临时截图落在 `docs/evidence/`，已被 `.gitignore` 排除。
- **截图提交规则**：只提交 README/文档必需的核心截图，其他截图不提交（可通过 `pnpm e2e` 重新生成）。
  - 提交的截图：首页展示图、功能说明必不可少的关键截图
  - 不提交：测试中间态截图、可复现的功能截图、调试用截图
- 行为或能力变化同步更新中英文 README 的对应段落与验证数量。
- 失败先读应用 console / 日志再重试；同类失败出现两次就停下来换思路。
- **默认不跑全量回归**：`pnpm e2e`、`node scripts/smoke-packaged.mjs` 只在跨模块行为变化、
  打包/签名链路改动、发布前才跑，跑之前先说明理由；其余情况只跑相关脚本与单测，别用全量当保险。
- 打包验证优先用便宜的手段：`electron-fuses read` 读 fuse 位、`hdiutil attach` 看产物结构、
  启动一次应用看日志，够用就别起整套冒烟。
- `pnpm e2e` 失败时只复现失败的那一步（或那条断言），不要用“再跑一遍全量 e2e”
  当回归手段；它一次要重拍几十张截图，成本高且会掩盖真正的失败点。

### 跑不到的分支，等于没写

平台分支（`win32` / `linux`）、缺工具时的回退、只在 CI 上走的那条路 —— 它们的
共同点是**在这台机器上永远不会执行**。写的时候看着没问题，因为验证不了；
等到真的跑到，已经是别人的机器上了。

两条做法：

**① 能抽成数据的，就抽成数据。** 平台差异写成表 + 纯函数（`scripts/tool-targets.mjs`
是例子），参数传 `platform`，测试里直接按 `win32` 断言。这比 `if (process.platform)`
散在流程里强的地方不是整洁，是**它能被测**。

**② 调外部命令，优先用系统自带的，并且准备降级。** 一个命令在 macOS 上有，
不代表 Windows 上有 —— `unzip` 就是典型：stock Windows 没有它，而我们那条分支
只在 Windows 上跑。所以解压 zip 的顺序是 `System32\tar.exe`（bsdtar，认 zip）
→ `tar` → PowerShell `Expand-Archive` → `unzip`，每层失败都记原因，全挂时把
试过的命令都打出来。**优雅降级不会报错，硬依赖会在别人机器上报错。**

两个具体的教训：

- **GNU tar 和 bsdtar 不同名同行为**：PATH 里 Git-bash 的 GNU tar 更靠前时，
  `tar xf *.zip` 会静默失败。要认 zip 就用绝对路径调 `System32\tar.exe`。
- **查上游命名不要靠命名规律推。** dugite 的 Linux 构建叫 `Ubuntu-x64` 不叫
  `Linux-x64`；ripgrep 没有 `aarch64-pc-windows-msvc`。都是真发一次请求才知道的，
  猜名字然后 404 会让人得出“上游不支持”的错误结论。

## 已知坑

### 改代码用 Edit，不要用 Python 拼字符串

用 Python 的 `str.replace` 改 JS/TS 文件，反复在转义上翻车，每次都要多花一轮：

- 正则里的 `\n` 在 Python 字符串里被吃掉一层，写进文件变成字面反斜杠 + n
- 模板字符串里的 `\\` 要根据 Python 的转义规则再猜一次
- 想改一行，结果把整个文件按 `json.dumps` 重排

**改代码用 Edit 工具，或者 node -e / heredoc 直接写 TS。** Python 只用来改数据
文件（JSON/YAML）和分析文本，不碰源码里的字符串字面量。

### 提交信息

- 格式是 `type(scope): 中文描述`，scope 可选。**CONTRIBUTING.md 里一直写着**，
  但我有一轮连续 24 个 commit 全写成英文句子 —— 所以现在有检查，不靠记性：
  `scripts/check-commit-msg.mjs` 挂在 `pnpm lint` 里，查最近 20 条。
- 新 scope 要先加进那个脚本的白名单。拼错的 scope 比没有 scope 更糟：它看起来
  在分组，其实什么都没分。
- 标题是摘要，细节放正文。超过 100 字说明该拆。
- **改写历史前先跑 `git log origin/main..HEAD` 确认没推送**。推过的 commit 改写
  会让所有协作者的分支失效。这次 26 条全在本地，所以安全；备份做了两份
  （分支 + `git bundle`）。

### 环境与构建

- `@pierre/diffs` 的 Shiki 目录在构建时被裁剪；新界面必须保持
  `preferredHighlighter: "highlights"`，否则没有语法定义。
- 插件 UI 的 `build/*.mjs` 不会被 HMR 重建：改完 `plugins/*/ui/*.mjs` 要重启
  `pnpm dev`（启动时会先跑 `build:plugins`）或单独执行 `pnpm build:plugins`。
  同时 UI 模块的缓存键是 `version + dir`，改了 UI 还要升 `version` 并重启，缺一样都还在用旧卡片。
- 工作台数据目录由 `WANDERPILOT_DATA_DIR` 控制；e2e 用独立目录，避免污染真实设置。
- **`rm` 在这里是真删**。人的交互式 shell 可能有 `alias rm='trash'`，但脚本跑的是非交互
  shell，alias 不加载，落到 `/bin/rm`。动用户数据前先写到临时目录。
- 原生发现用 `WANDERPILOT_NATIVE=off` 保证测试确定性。
- **跑 Electron 的检查脚本一律用 `launchApp()`**（`scripts/lib/test-profile.mjs`）。它会先
  注入 magpie 提供商、断言 profile 确实能用、再启动应用。忘了注入的后果不是"少一个 provider"
  而是**引擎没有模型、回落到 Pi 目录里的 Amazon Bedrock**，于是满屏 `unknown`，看起来像产品 bug。
  空 profile 是例外状态，必须写成 `launchApp({ empty: true })`——让"我要一个没配置的 profile"
  出现在源码里，而不是从"忘了调用 seedProviders"里猜出来。
- **改完 `main.mjs` 要 `build:plugins` + `stage-plugins` 再测**。只跑 `pnpm build:plugins`
  不会更新 `.workbench/dist`，而应用加载的是后者；不 stage 就等于一直在验旧代码。
- 变更快照只覆盖 `write` / `edit`，且跳过 400 KB 以上文件；不要假设任意工具都可回滚。
- pnpm 默认跳过 `node-pty` 的安装脚本，回落到 `prebuilds/`，那里 `spawn-helper` 无执行权限，开终端直接
  `posix_spawnp failed`；首次安装后必须跑 `pnpm rebuild:native`。
- pnpm 缺失用 `corepack enable` 补（不要 sudo，也不要 `npm i -g`）；版本由 `packageManager`
  字段决定。
- 安装型插件的主模块运行在 Electron `utilityProcess`：宿主侧是
  `apps/desktop/src/main/plugin-worker-host.ts`，worker 入口
  `apps/desktop/src/main/plugin-worker.mjs` 通过 `extraResources` 复制到包内。改消息协议要同时改
  两端，并保证工具结果/Provider 数据可结构化克隆；内置插件仍走进程内 `activateMain`。
- **升级 `@earendil-works/pi-*` 时四个包的版本必须完全一致**，且各 workspace 包之间
  不能用 `^` 范围。`packages/pi-bridge` 曾写 `^1.5.2`（根上是固定 `1.5.2`），pnpm 于是
  装了两份副本；`ModelRuntime` 这类带私有成员的类在副本之间不兼容，表现为
  `Types have separate declarations of a private property 'models'`。解：全仓固定同一版本，
  然后 `rm -rf <pkg>/node_modules/@earendil-works` 再 install，最后 `find` 一下确认
  只剩一份。
- **插件里注册 provider 必须 `await` 到 activate 返回之前完成**（已修，2026-11-21）。
  engine 在 `bindExtensions` 时把 `getAgentContributions().providers` **只快照一次**，
  之后再注册的 provider 会被永久丢弃。`builtin.models` 原来写
  `register().catch(...)`（fire-and-forget），网关的 `/models` fetch 慢一拍，
  provider 就整场会话都不存在的 —— 表现是"模型列表里没有网关模型，重存一次凭据才好"，
  而且**不报错**。修法是 `await withDeadline(register(), 4000)`：等它，但别让网关拖死启动。
  新增插件要注册 provider 时照这个模式写，别用 fire-and-forget。
- 判断升级是否成功看状态栏的 `Pi x.y.z` 和一次真实 turn（流式回复 + 工具卡片），
  不要只看 `typecheck` 通过。

- `asarUnpack` 除了 `.node`/`.dylib`，还要覆盖从 `app.asar.unpacked` 加载的包的裸依赖：
  `@ff-labs/pi-fff → @ff-labs/fff-node → ffi-rs` 这条链缺了 `node_modules/ffi-rs/**` 会
  静默退回 `@ff-labs/fff-bun`，报 `Cannot find module 'bun:ffi'`。不需要因此内置 Bun。

### 发布与上传

- **`gh release create <tag> <files…>` 上传失败会留下 draft。** 它先建 release
  再传文件；传一半失败时那个 release 是 `draft: true` —— `gh release view` 查得到、
  也能看到 URL，但别人看不到，URL 显示成 `untagged-…`。看到 `untagged-` 就是它，
  不是显示问题。`scripts/release-local.mjs` 已改成两步：先建空 release，再逐个 POST。
- **上传必须显式带 `Content-Length`。** 不带的话上传端点在等一个没告诉它大小的
  请求体，连接空闲被掐就 408。同一仓库实测：`gh release upload` 2.5 KB/s 五分钟
  超时，`curl -H "Content-Length: N"` 923 KB/s 五分钟传完。
- 大文件用 `curl -T file`，不要 `--data-binary @file`（后者把整个包读进内存）。
  `-T` 配 `-X POST` 是有效的组合，实测 201。
- **Electron 43 不再有 `postinstall`。** `node_modules/electron/index.js` 里的
  `downloadElectron()` 是在别人 `require('electron')` 时才触发下载。所以全新
  checkout 上 `node_modules/electron/dist` 是不存在的，而 `electron-builder` 直接读
  `-c.electronDist` 不会去 require 它 —— CI 报
  `The specified electronDist does not exist`，本机却没事（跑过 `pnpm dev`）。
  `dist.mjs` 现在检测到目录缺失就交给 electron-builder 自己下载；
  `release.yml` 也加了一步 `node -e "require('electron')"` 提前预热。
  往 `pnpm-workspace.yaml` 加 `onlyBuiltDependencies: [electron]` **没用** ——
  那个包根本没有 `scripts` 字段。
- **打完包、建 release 之前，先 `git push`。** 0.6.0 时把「commit 版本号」和「开始
  打包」写在同一条命令里，push 忘了 —— 远端 `main` 还停在上一个提交，于是
  `gh release create v0.6.0` 把 tag 建在 **0.5.2 那个 commit** 上，打包产出的二进制
  和 tag 指向的源码不是同一份。这类错误不会报错，只有事后比
  `git rev-parse HEAD` 和 `git ls-remote --tags` 才看得出来。
  发布前固定查一遍：
  ```
  git rev-parse HEAD
  git ls-remote --tags origin | grep v<version>
  ```
  两个哈希必须一致。
- **`gh release create` 建出来的可能是 draft，且 `gh release view` 不会告诉你。**
  0.6.0 建完显示正常 URL，`gh release list` 也有，但 `releases/latest` 仍然指向
  0.5.1 —— 它是 `draft: true`，只有作者看得见。上一次这个坑是上传失败留下的 draft，
  这次成因没查清（`created_at` 比我执行命令早了八分钟，脚本那条路径又不会建
  release），所以**不要靠推断判断，去查字段**：
  ```
  gh release view v<version> --json isDraft
  gh api repos/OWNER/REPO/releases/latest --jq .tag_name
  ```
  第二个命令返回的不是刚发的版本，就说明没发出去。修：
  `gh release edit v<version> --draft=false --latest`。
- **发布判据是四个字段，不是「看起来成功」。** 每次发完逐条核：
  `isDraft=false`、`releases/latest` 指向本次 tag、tag 哈希 == HEAD、
  每个 asset 的 `.size` == 本地 `stat -f%z`。任何一条不对，都还差一步。

  这四条已经写成脚本，**发完直接跑 `pnpm release:check`**（或
  `node scripts/check-release.mjs <version>`）。它把四个判据一次查完，
  并给出对应的修复命令。不要手动一条条查 —— 0.6.0 那次就是漏了 `latest`
  那一条才没发现是 draft。
- 扩展目录按架构清理是必须的。先打 x64 再打 arm64 时，`duckdb-ext/<version>/`
  下两个平台都会留着，electron-builder 会把 214 MB 塞进每个包 —— 多出来的那份是
  **跑不了的二进制**，目录列表看着却正常。注意平台名有两种拼法：
  release asset 是 `osx-arm64`（连字符），扩展目录是 `osx_arm64`（下划线），
  写错会静默删掉该保留的那个。
- 社区扩展按平台各自发布，不要只测一个架构就下结论。`geography` 曾经
  `osx_arm64` 返回 200 而 `osx_amd64` 是 404，只测 Intel 得出「社区还没跟上 2.x」
  是错的。哈希按平台分别 pin。

### 快捷键

- **Escape 只做「关闭 / 取消」，不中止回合。** 这条是拿一个真实的 bug 换来的：
  中止处理器原先只挡了 `defaultPrevented` 和 `overlayId`，而应用里有七个插件用
  Escape 关面板却不调 `preventDefault`（git / memory / palette / processes /
  quick-open / search 等）。于是「按 Esc 关面板」会连带把正在跑的回合杀掉，而且
  没有任何提示。
- 中止绑在 **`mod+.`**（macOS `Cmd+.`，其它平台 `Ctrl+.`）和 **Ctrl+C** 上。
  Ctrl+C 只在「没有选中文本」时才是中止 —— `Cmd+C` 永远是复制，判断里必须排除
  `metaKey`，否则会破坏最常用的快捷键。
- 判定逻辑在 `apps/desktop/src/renderer/abort-keys.ts` 的 `shouldAbortTurn()`，
  是个纯函数，所有守卫分支都有单测。**别把它内联回 App.tsx** —— 之前就是内联在
  一个 useEffect 里，五个守卫只写了两个。
- 端到端的按键归属用 `node scripts/check-abort-keys.mjs` 验：它起一个故意慢的本地
  endpoint，跑真回合，再看状态。注意 **`window.workbenchBridge.invoke` 是 frozen 的**，
  想靠替换它来计数会静默失败，只能看可观察的状态。

### 模型与用量

- Pi 的 `cost` 字段是**每百万 token 的单价**，内部还要再除以 `1e6`。网关 `/v1/models`
  给的是每 token 价格，原样传进去会少算一百万倍。转换统一走
  `plugins/builtin/models/main.mjs` 的 `toCost`，不要在别处再写一份换算。

### 插件与浮层

- **`chat.floating` / `right.panel` 里的插件在容器关闭时根本没挂载**。指望插件自己
  `dispatchEvent` 通知外层“我该被展开”是行不通的：没有代码在运行。要判断“里面有没有
  值得展示的内容”，把判断放在宿主侧（React 层读 transcript / snapshot），别塞进插件。
- 浮层打开状态归宿主所有（`FloatingDock` 的 `open`），插件只负责画自己的内容。
  手动关闭后不要被后续状态更新重新弹开，否则用户每关一次就被骚扰一次。
- 插件清单（`plugin.json`）在进程启动时只读一次；改 `slot` / `id` / `entry` / `version`
  必须重启应用，改 `main.mjs` 代码 reload 就够。
- 清单字段有硬约束，写错会 fallback 成 `invalid:<dir> · v0.0.0` 且 `contributes` 全丢
  （表现为“有日志、有工具数，但没有面板”）。命令 id / UI id 必须全小写点分隔：
  `todo.clear-done` ✅，`todo.clearDone` ❌。详见
  `plugins/builtin/plugin-dev/skills/plugin-development/SKILL.md`。

#### dsh 模块分工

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

`dsh-import.ts` 曾经是 1904 行、四件事，现在是 352 行、一件事。所有公开名字仍从
它导出，所以调用点一行没改过。

**拆分时的一个 TS 坑**：同一个名字既 `import` 又 `export { name }` 是重复标识符。
想「引入 + 转发」只能写 `export ... from`（它自己会引入），本文件要用就直接用。

#### dsh 插件（`dsh.client`）专属

- **别猜协议，读上游源码**。`deepseek-harness` 是开源的，`packages/client/modules/src/client/system.ts`
  定义了全部加载语义。我按插件用法反推了三处，全错：bundle 是 classic `<script>`
  （不是 `import()`/`new Function`）、chunk 的 id 是 `${ownerId}/${fileName}`、
  注册与物化是分开的（跑脚本只登记 factory）。
- **`clientShellModule` 是一整个模板串**，里面写的是 `.mjs` 源码。三个坑都踩过：
  1. **注释里一个反引号就截断整个模板**（踩了 5 次）。
  2. `Promise<void>` / `as unknown as T` / `satisfies` 会原样写进 `.mjs`。
  3. `\n` 在模板里是**真的换行**，会把生成的字符串字面量劈成两半；
     要换行用 `String.fromCharCode(10)`。
  `scripts/check-shell-generator.mjs` 挂在 `pnpm lint` 里守这三条，
  **改完务必做反向验证**（把 bug 注回去看它报不报）。
- **`mount` 必须同步返回 disposer**。宿主把返回值当清理函数，**不会 await**。
  `async mount` 交出的是 Promise，清理永远不执行。要异步（比如取 bundle），
  同步装好 loader，把加载并进已有的 Promise 链。
- **`ctx.on(name, handler)` 的 payload 形状由我们保证**。宿主 `emit("theme", ...)`
  发的是主题 id 字符串，dsh 插件读的是 `payload.active.colorScheme`。透传会让插件在
  第一次主题切换时崩（`Cannot read properties of undefined`），而且堆栈指向 bundle 内部。
- **`sidebarRightTabs` 和 `slots` 是两份台账**。前者声明 tab **类型**，后者挂 pane
  **内容**；混在一起时第二行注册会被当成重复 key 拒掉（`dsh-plan-note` 就是这样）。
- **槽位 kind 从官方目录推导，不要手写**。`dsh-slot-catalog.json` 来自上游
  `slot-catalog.ts`（122 个 slot）。把 `shell.overlay` 写成 `single` 会让第二个
  ambient 插件注册被拒。
- **chunk 加载失败是静默的**。界面正常、只是内容空。每条 bundle 执行都打一行
  `[dsh-chunk] <url> ok|FAILED`，没有这行日志就只能靠猜。
- **dsh 插件的依赖有三类，失败长得完全不一样，别混着说「不兼容」**：
  1. `ctx.slots.register` —— 抽象接口，我们实现了，正常。
  2. `document.querySelector('dsh 的类名')` —— 运行但界面上没变化，要补 `data-*` 别名。
  3. `fetch('/route')` 调自己的 host 端 —— 界面完全正确，报错来自插件自己，因为我们不跑 dsh host。
  第 3 类最容易误判成「插件坏了」，扫描阶段就能测出来（`findHostCalls`）。
- **未实现的服务：lookup 返 null，fetch 返桩**。`directoryFor(id)` 这类查询，插件会
  `if (!x) return` 保护，返桩会让它通过检查然后订阅一个每次造新对象的 store，React 抛
  #185；`ctx.get('x')` 这类取对象的接口没有 null 检查，返 null 只是把崩溃挪到下一行。
- **「装得上」不等于「看得出效果」，而且后者可以提前知道**。插件有两种接触界面的方式：
  `ctx.slots.register`（抽象接口，我们实现了）和 `document.querySelector("dsh 的类名")`
  （dsh 的具体 DOM，我们永远没有）。后者装完 `status: active`、零错误、界面没变化。
  `dsh-dom-deps.ts` 在扫描阶段就把这件事测出来并写进兼容性报告，不要等用户装完才发现。
- **判定 DOM 依赖要防两个方向**。漏判 → 用户装了个什么都不做的插件；误判 → 把能用的
  插件标成坏的。第一版把 `button:not(:disabled)`（焦点陷阱）当成 dsh 依赖，直接冤枉了
  `dsh-tiny-aquarium`。含 class / data 属性的选择器才参与判定，而且要区分「插件自己建的
  节点」和「别人的节点」。两个方向都写了测试。

### 产物与文件

- `referencedArtifacts()` 只做路径规范化，**不检查文件是否存在**。模型说“要不要我生成
  `index.html`？”时那句里就有 `index.html`，直接信它会产生指向空文件的产物行。
  任何从回复文本提取路径的地方都要过一层存在性检查；主进程侧用 `existsSync`，
  渲染侧用 `files:existing` 批量确认（带路径逃逸防护）。
- 产物列表按 session 存（`artifactsBySession`）。`listArtifacts()` 会过滤磁盘上已不存在的
  条目，`recentArtifacts()` **不会**——别以为过滤过一次就到处都干净。
- 媒体扩展名有**两个**入口，别只改一个：`protocol.ts` 的 `MEDIA_MIME`（决定能否播放，
  `MEDIA_EXTENSIONS` / `MEDIA_VIDEO_EXTENSIONS` 都从它派生）和 `artifacts.ts` 的
  `VIDEO` / `AUDIO` 集合（决定在产物列表里归到哪一类）。漏了后者，文件能播但显示成
  `other`；漏了前者，识别为视频但协议拒播。
- 大文件不能走 data URL：视频几百 MB，读进内存就废了。媒体走 `wander-media://` + Range 请求，
  `readFile` 对媒体在读文件**之前**就返回。
- 文件树的过滤分两层：`IGNORED_DIRS`（`node_modules` / `dist` / `out` … 无论开关如何都不显示）
  和 `.gitignore`（用户可关）。加测试时别拿 `dist/` 验证 gitignore，它根本走不到那一层。
- 文件树只在挂载时读一次磁盘，之后靠 agent 写入的增量同步更新。外部改动（切分支、别的编辑器
  建文件）要用户点刷新才可见——这是有意的：watch 整个工作区在大型仓库上太贵。

### 字体与样式

- `--font-terminal` 会覆盖 `--font-mono`（终端/代码区读前者）。排查“改了字体没生效”
  先 grep 这两个变量。
- 代码字号只有一个来源：根上的 `--reader-code-size` / `--reader-code-line`。插件里另外
  定义一份会跟根上的打架，chat / Markdown 预览 / 编辑器就又不一致了。
- `--font-display` 是 Latin 展示字体，没有 CJK 字形。用在含中文的地方必须挂中文黑体回退，
  否则掉到宋体。

### 内置浏览器的预览宽度

- 面板实测只有 **307px**（侧栏 + 聊天区都展开时）。桌面网页 1440px，差 4.8 倍，
  横向滚动是必然的。想把桌面布局「等比缩进面板」，当前实现做不到。
- **`<webview>` 没有 `enableDeviceEmulation`**（只有 `webContents` 有）。所以只能靠
  `setZoomFactor`，而 zoom 有 **0.25 硬下限**：`307 / 0.25 = 1228px`，1440 装不进去。
- 更坑的是 `getZoomFactor()` **会骗人**：请求 0.10 它返回 0.10，实际静默截到 0.25。
  要验证真实因子必须读页面的 `window.innerWidth`。
- **CSS `transform: scale()` / `zoom` 是陷阱**：看起来能缩，但媒体查询仍按面板宽度算，
  桌面设计会静默渲染成移动布局。看起来对，实际错。只有 `setZoomFactor` 和
  emulation 的 `viewSize` 能真正改变 CSS 视口。
- zoom 是**同源共享**的：两个预览 tab 指向同一 origin 会互相污染缩放。
  `setZoomMode('isolated')` 在 Electron 43 不存在。
- 要彻底解决（1440 等比缩进面板）只能换 `WebContentsView` + `enableDeviceEmulation`
  （`scale` 没有下限）。成本是手动同步 bounds、改造 CDP 桥和截图。
- 详细实测数据：`docs/research-embedded-browser-preview.md`；
  失败方案复盘：`docs/plan-browser-preview-modes.md`。

### 测试与断言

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
