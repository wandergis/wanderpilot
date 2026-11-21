# Handoff — 迁移到新仓库前要交接的事

> 写给在新仓库里接手的那个人（或那个 agent）看的。读这一份就够，不用翻旧
> 对话。日期：2026-11-21。

## 一句话现状

WanderPilot 是一个 Electron 桌面应用，围绕 Pi coding agent 构建，插件化。
本地可跑、814 个测试全绿、开源文件齐了。**唯一没做的是把仓库从
`pi-bot-buddy` 改名成 `wanderpilot`**，改名时连带把工作目录名一起换掉。

## 这里发生过什么（按重要性）

### 1. 产品改名：Pi Workbench → WanderPilot

- 包名 `wanderpilot`，scope `@wanderpilot/*`，环境变量 `WANDERPILOT_*`，
  appId `dev.wanderpilot.app`。
- **协议做了兼容**：`wander-plugin://` / `wander-media://` 是新的，
  `piw-plugin://` / `piw-media://` 仍注册为只读别名。老插件和老产物里的引用
  还能用。
- **数据目录做了迁移**：`app.getPath("userData")` 由 productName 推导，改名
  等于换目录。`apps/desktop/src/main/legacy-profile.ts` 会在新目录为空时接管
  旧 profile。`LEGACY_PRODUCT_NAME = "Pi Workbench"` 这个常量就是给它用的，
  等确认所有用户都升过一次再删。
- 细节和踩过的坑：`docs/rename-to-wanderpilot.md`。

### 2. 新增用量看板

`plugins/builtin/usage/`。数据来自 Pi 自己的会话 `.jsonl`，**没有埋点**。

- `usage-aggregate.mjs` 纯聚合（窗口、分组、热力图、速度），无 IO
- `usage-scan.mjs` 流式读 JSONL + 按 mtime/size 增量索引
- `apps/desktop/src/main/usage.ts` 主进程服务，4 秒 TTL
- 页面是全屏 overlay（`PAGE_OVERLAYS` 里有 `usage`），不是弹窗
- 状态栏有今日 token 小签，5 秒轮询

**踩过的坑**：Pi 的 `cost` 字段是**每百万 token 的单价**，它内部还要再除以
1e6。网关 `/v1/models` 给的是每 token 价格，直接传会少算一百万倍。见
`plugins/builtin/models/main.mjs` 的 `toCost`。

### 3. 提供商预设

`plugins/builtin/providers/presets.mjs`，8 个预设。**一个 endpoint 一个预设，
不是一家一个**——阿里云的三条产品线 baseUrl 不同、Key 前缀却一样（都是
`sk-sp-`），靠 URL 才能区分。细节见 `docs/providers-presets.md`。

### 4. Pi SDK 1.6.0 + 扩展包升级

- `@earendil-works/*` 五个包全部 1.6.0，**版本必须完全一致且不能用 `^`**，
  否则 pnpm 会装两份副本，`ModelRuntime` 的私有成员在副本间不兼容。
- `pi-subagents` 0.26.2 起，生命周期事件也覆盖嵌套和 workflow agent。我们在
  `reduceSubagentEvent` 里按 `parentAgentId` / `workflowId` 过滤掉，只镜像
  会话自己那一层。

## 改名时要一起做的事

按这个顺序，**先兼容再改名**：

1. `git mv` 或重新 clone，工作目录名 `pi-bot-buddy` → `wanderpilot`
2. GitHub 仓库设置里改名（旧 URL 会自动 301）
3. 检查这几处是否还有旧名：
   ```bash
   grep -rn "pi-bot-buddy\|pi-workbench\|PI_WORKBENCH" \
     --include="*.ts" --include="*.tsx" --include="*.mjs" --include="*.json" \
     . --exclude-dir=node_modules --exclude-dir=.git \
       --exclude-dir=build --exclude-dir=out --exclude-dir=.workbench
   ```
   命中的应该只剩 `LEGACY_PRODUCT_NAME` 那一处（故意的）。
   （必须排除 `.workbench`：里面有测试 profile 和插件构建哈希，会刷屏。）

   2026-11-21 已清掉另外两处硬编码目录名：`notifications.test.ts` 里的
   项目名改成 `sample-project`，`scripts/e2e.mjs` 里按名字筛项目改成按
   位置取第一个非活动项目。改名后直接 `git grep` 验证即可。
4. `pnpm install` 重链 workspace，然后 `pnpm typecheck && pnpm test`

**不要动**：`apps/desktop/src/main/index.ts` 的 `LEGACY_PRODUCT_NAME`，那是数据
迁移要用的。也不要动 `piw-*` 协议别名。

## 环境事实（新会话容易踩的）

- **`rm` 在这个环境里是真删**。用户的交互式 shell 有 `alias rm='trash'`，但
  agent 跑的是非交互 shell，alias 不加载，实际执行 `/bin/rm`。动用户数据前
  先写到临时目录，别拿真实路径当实验场。
- **网关模型异步注册**。启动时可能只看到内置模型，重存一次凭据才出现。已在
  2026-11-21 修掉（activate 里 await 注册），但换环境后值得再确认一次。
- 验证策略：日常改动跑 `pnpm typecheck` + 相关目录的 vitest + 一个针对性的
  Electron 脚本。**不要默认跑 `pnpm e2e`**，那要真实网关、五分钟、60+ 张截图。
- `pnpm install` 后必须 `pnpm rebuild:native`，否则开终端报
  `posix_spawnp failed`。

## 已知未完成

| 项 | 状态 |
|---|---|
| 仓库改名 | **等用户指示**，改名后在新仓库继续 |
| `docs/evidence/` 65 张旧截图 | 仍是旧名字，已从 git 移除（`.gitignore` 排除）。README 改用 `docs/screenshots/` |
| macOS 签名/公证 | 没做，打包产物未签名 |
| 自动更新 | 没有 |
| 中文界面的截图 | 只拍了首屏，其他页面是英文 |

## 关键文件导航

```
apps/desktop/src/main/index.ts        启动流程、协议注册、LEGACY_PRODUCT_NAME
apps/desktop/src/main/protocol.ts     两套协议并存（wander-* 主 / piw-* 别名）
apps/desktop/src/main/legacy-profile.ts  旧 profile 迁移
apps/desktop/src/main/usage.ts        用量服务
packages/pi-bridge/src/engine.ts      agent 封装，provider 注册在这里
packages/pi-bridge/src/subagents.ts   嵌套 agent 过滤
plugins/builtin/usage/                用量插件（聚合 / 扫描 / 页面 / 状态栏）
plugins/builtin/providers/presets.mjs  8 个预设
docs/rename-to-wanderpilot.md         改名全过程
docs/providers-presets.md             三家厂商的接入参数与坑
AGENTS.md                             改代码前必读：约束、入口、已知坑
```

## 验证清单（接手后先跑一遍）

```bash
pnpm install && pnpm rebuild:native
pnpm typecheck          # 应该干净
pnpm test               # 814 个
pnpm lint               # 0 errors，137 warnings 是既有的
pnpm build:plugins
```

再起一次应用确认：窗口标题 `WanderPilot`、插件 30 个、模型能列出、发一轮对话
有回复。想重拍 README 截图：`node scripts/capture-screenshots.mjs`。

## 风格约定（用户明确表达过的）

- 文案禁止清单腔（三项并列）、禁止在标语里讲控件、禁止直译的连接词。
  「AI 味」是他最反感的。
- 三个词 `Wonder. Wander. Ship.` 是名字，任何语言下都不翻译、不替换。
- 视觉判断自己定，不要反复问他；产品方向和数据安全的事才找他确认。
- 提交信息用中文约定式，正文讲「为什么」。