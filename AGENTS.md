# WanderPilot · Agent Guide

本文件是 agent 改这个仓库时的入口：边界、命令、代码地图、渲染约束、验证方式。
踩过的具体坑按主题记在 [docs/traps.md](docs/traps.md) —— 动到哪一块之前先看对应小节。
产品能力、截图以 `README.md` / `README.zh-CN.md` 为准；架构细节见 `docs/`，不要在这里重复。

## 项目边界

- 纯本地桌面应用：不引入后端服务、账号体系、付费、云同步、沙箱、容器或 VM。
- Pi 只通过公开 SDK 使用：不修改、不 fork `@earendil-works/pi-coding-agent`，也不破坏
  extensions / skills / MCP / custom provider / themes 五类原生能力的兼容。
- `~/.pi`、`~/.agents` 及用户其他 Pi 配置只读；不要写入、迁移或“顺手修复”。
- 只改与当前任务相关的文件；不要做无关重构或顺手优化。
- 提交信息用中文约定式：`类型(范围): 描述`（`feat` / `fix` / `docs` / `refactor` /
  `test` / `chore`）。规则与 scope 白名单见 [docs/traps.md -> 提交信息](docs/traps.md#提交信息)。

## 分支与提交

- 新改动先走功能分支，再 `merge --ff-only` 到主分支。
- CI 是 `.github/workflows/ci.yml`：push `main` 和 PR 上跑 typecheck / lint / test / build:plugins；
  打包检查是手动触发的可选项（`full` 输入）。
- 发布在本地走 `node scripts/release-local.mjs build` → `publish`（两个架构、SHA256SUMS、
  插件 zip、手写说明），发完 `pnpm release:check`。

## 常用命令

```bash
pnpm install
pnpm rebuild:native          # node-pty 对齐 Electron 43，仅首次或升级后需要

pnpm typecheck
pnpm lint
pnpm test                    # vitest，测试文件与被测代码同目录
pnpm build                   # typecheck + 构建插件 + Electron 三端构建
pnpm dev                     # 开发模式
pnpm watch:plugins           # 只构建内置插件并持续监听
```

`watch:plugins` 只对改**本仓库里**的内置插件有用；第三方插件的 UI 是纯 ES 模块，宿主直接
加载源码，改完 `plugin_reload` 就生效。

本地真实会话环境（网关 = Magpie，provider 名 `magpie`，模型列表从 `/models` 拉）：

```bash
export OPENAI_BASE_URL=http://127.0.0.1:3425/v1
export OPENAI_API_KEY=magpie
```

打包与端到端：

```bash
pnpm e2e                          # 默认不跑，见「验证与证据」
node scripts/smoke-packaged.mjs
pnpm dist                         # 插件打包 + 混淆 + Electron fuses → .app / DMG
DMG_PASSWORD='…' pnpm dist:encrypted
```

- Electron 固定 `43.3.0`，不要自行升级。网络拉不到时设
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`；`pnpm package` 拉 Electron
  超时时改用本地 dist：
  `pnpm exec electron-builder --mac dir --publish never -c.electronDist=$PWD/node_modules/electron/dist`。
- Playwright 临时脚本放 `.workbench/`（已 gitignore），用 `tty=true` 运行；正式证据脚本
  放 `scripts/`。
- 签名 / 公证相关的环境变量和说明见 `docs/distribution.md`。

## 代码地图

```text
apps/desktop          Electron main / preload / React renderer
packages/plugin-api   公开契约唯一来源：manifest、类型、主题 token、i18n
packages/plugin-host  插件发现、清单校验、生命周期、主题与贡献注册表
packages/pi-bridge    Pi SDK 引擎、事件映射、原生资源发现、危险命令拦截
plugins/builtin       工作台自身能力，全部以插件实现
plugins/market        市场里的第三方插件（example-focus 等）
scripts               插件打包、e2e、打包冒烟、headless Pi、各种 check 脚本
docs                  架构、契约、约定、traps.md
```

新增或修改插件能力时：

- 契约、类型与校验集中在 `packages/plugin-api`；同步更新 `docs/plugin-api.md`。
  清单上限只能写在 `packages/plugin-api/src/manifest-limits.ts`（契约文档里的上限表由它
  生成，`pnpm docs:manifest` 重生成；漂移会让 `pnpm lint` 失败）。
- 新增一个贡献点要动四处：`manifest.ts` 的 zod schema、`plugin-host.ts` 的收集、
  `engine.ts`（或渲染层）的接线、`docs/plugin-api.md` 的契约段落。
- 工作台自身功能也必须走插件，不要在 React 外壳里新增硬编码功能入口。
- 内置插件目录结构固定：`plugin.json`、`main.mjs`、`ui/*.mjs`。UI 入口 import npm 包时，
  manifest 必须指向 `scripts/build-plugins.mjs` 产出的 `build/<name>.mjs`，不要直接引用
  `node_modules`。
- 新插件至少覆盖：manifest 校验、加载/卸载、贡献注册或事件映射之一；复杂逻辑必须有测试。

## 渲染与设计约束

- 颜色、字体、间距优先使用主题 token；不要在组件里硬编码品牌色。
- 页内子视图用 tab / 分段控件切换，不要用按钮跳另一个全屏页；切换保留列表、搜索与折叠
  状态，只有「新建会话」这类完成性动作才离开当前页。
- 整页视觉契约见 `docs/ui-conventions.md`；新增页面必须复用
  `plugins/builtin/shared/page.mjs` 的 `PAGE_CSS` / `pageHeader()` / `sectionHeader()`。
- 禁止用 emoji 当 UI 图标；图标用 Lucide 或内联 SVG。
- 禁止 Inter / Roboto / Arial、白底紫色渐变等模板风。
- 字体以本机自带的常用字体为优先，中文文案要落在系统中文黑体上，不能回退到宋体：
  - UI：`--font-ui` = `system-ui, -apple-system, ... PingFang SC, ...`。
  - 代码/终端：`--font-mono` = Menlo。`DEFAULT_TERMINAL_FONT`（`plugins/builtin/shared/fonts.mjs`）
    也是 `menlo`，空值/清空选择都回落到它，不要回落到 Nerd Font 链。
  - `--font-display` 只用于 Latin 展示性文案，后面必须挂中文黑体回退。
- 代码字号只有一个来源：`--reader-code-size: 14px` + `--reader-code-line: 1.5`（根定义）。
  chat、Markdown 预览、文件编辑器必须一致，不要在插件里另定义一份。
- 所有用户可见文案走 i18n：React 用 `useT()`；插件用 `api.i18n.scope` 读自己
  `ui/locales.mjs` 的词条。核心词库 `packages/plugin-api/src/i18n.ts` 只放外壳与跨插件
  通用文案，新增 key 必须同时补 `EN_MESSAGES` 与 `ZH_CN_MESSAGES`。
- 工具名、命令 id、模型 id、文件路径保持原文，不翻译；插件清单里的命令标题
  （`plugin.json` 的 `title`）仍是英文，属于待办项。
- 危险命令护栏是 UX 拦截而非安全边界；不要把它描述成沙箱或权限系统。

## 先找到实际实现，再动手

**这一条排在所有验证之前，因为搞错实现位置时，后面每一步都是白做的。**

这个仓库里同一个概念常常有两套实现，只有一套是活的：

- `ask_user_question` 走 `contributes.chatBlocks` → `plugins/builtin/harness/ui/ask.mjs`，
  **不经过** `MessageStream` 的 `ToolCard`（在 `ToolCard` 里写的一整套问答卡片全是
  不可达代码，三轮样式都打在空气上）。
- 插件 UI 的 `ui/*.mjs` 是源文件，`plugin.json` 指向 `build/*.mjs`。改了源文件没
  `pnpm build:plugins`，测的还是旧代码。

动手前先回答这三句，答不上就别写：

1. **这个界面元素由哪个文件渲染？** 一次 `grep` 找到具体文件，不是“大概是 MessageStream”。
2. **它注册在哪里？** `plugin.json` 的哪一项、`contributes` 的哪个字段；带 `entry` 的看
   `entry` 指向谁。
3. **我改的文件真的会被加载吗？** 在运行的应用里确认那个 DOM 节点存在，并带着我加的
   class / `data-testid`。

样式调参同理 —— 先截图看现在长什么样，不要凭想象改数字。
判断依据是跑起来的界面，不是代码读起来像不像。

## 验证与证据

改动后的默认顺序：最相关的单测或聚焦脚本 → `pnpm typecheck` → `pnpm lint` → `pnpm test`
→ 涉及构建产物跑 `pnpm build`；涉及真实 Pi 行为时启动一次应用。

- UI 改动必须用**当前构建**重新截图；只更新相关截图，不做全量重拍。
- 进版本库的截图放 `docs/screenshots/`（`scripts/capture-landing.mjs` 生成）；
  验证脚本的临时截图落 `docs/evidence/`（已在 `.gitignore`）。
- **截图提交规则**：只提交 README/文档必需的核心截图，其他不提交（可用 `pnpm e2e` 重新
  生成）。提交：首页展示图、功能说明必不可少的关键截图。不提交：中间态、调试用截图。
- 行为或能力变化同步更新中英文 README 的对应段落与验证数量。
- 失败先读应用 console / 日志再重试；同类失败出现两次就停下来换思路。
- **默认不跑全量回归**：`pnpm e2e`、`node scripts/smoke-packaged.mjs` 只在跨模块行为变化、
  打包/签名链路改动、发布前才跑，跑之前先说明理由。
- 打包验证优先用便宜手段：`electron-fuses read`、`hdiutil attach` 看产物结构、启动一次
  看日志。`pnpm e2e` 失败时只复现失败的那一步，别用“再跑一遍全量”当回归手段。

### 跑不到的分支，等于没写

平台分支（`win32` / `linux`）、缺工具时的回退、只在 CI 上走的那条路 —— 在你这台机器上
永远不会执行，看着没问题只是因为验证不了。

- **能抽成数据的就抽成数据**：平台差异写成表 + 纯函数（`scripts/tool-targets.mjs`），
  参数传 `platform`，测试里直接按 `win32` 断言。
- **调外部命令优先用系统自带的，并准备降级**：解压 zip 的顺序是
  `System32\tar.exe`（bsdtar）→ `tar` → PowerShell `Expand-Archive` → `unzip`，
  每层失败记原因，全挂时把试过的命令都打出来。优雅降级不会报错，硬依赖会在别人机器上报错。
- **GNU tar 和 bsdtar 不同名同行为**：PATH 里 Git-bash 的 GNU tar 更靠前时，
  `tar xf *.zip` 会静默失败。要认 zip 就用绝对路径调 `System32\tar.exe`。
- **查上游命名不要靠命名规律推**：dugite 的 Linux 构建叫 `Ubuntu-x64`；ripgrep 没有
  `aarch64-pc-windows-msvc`。猜名字然后 404 会得出“上游不支持”的错误结论。

## 已知坑

按主题见 [docs/traps.md](docs/traps.md)：改代码用 Edit 不用 Python、提交信息、环境与构建、
发布与上传、快捷键、模型与用量、插件与浮层、dsh 模块分工与 dsh 插件、产物与文件、字体与
样式、内置浏览器的预览宽度、测试与断言。

每次都会踩到的几条：

- 改完插件 UI / `main.mjs` 要 `pnpm build:plugins`；只改 `main.mjs` 的还要 `stage-plugins`
  才会进 `.workbench/dist` —— 否则一直在验旧代码。改了 UI 还要升插件 `version` 并重启。
- 跑 Electron 的检查脚本一律用 `scripts/lib/test-profile.mjs` 的 `launchApp()`；空 profile
  要显式写 `launchApp({ empty: true })`。
- 改代码用 Edit 工具（或 `node -e` / heredoc），不要用 Python 的 `str.replace` 拼字符串。
- 提交信息 `type(scope): 中文`，新 scope 先加进 `scripts/check-commit-msg.mjs` 白名单。
- 发布前先 `git push`，发完跑 `pnpm release:check` 核对四个字段（不是“看起来成功”）。
