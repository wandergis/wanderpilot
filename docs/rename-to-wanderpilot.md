# 改名清单：WanderPilot → WanderPilot

> 状态：已执行并验证（2026-11-21）。本文档记录改动范围、执行顺序和实测结果。

## 为什么叫 WanderPilot

Wander（自己走出去）→ Pilot（领航）。顺序和主动式助手的行为一致：先探索，
再引导。同时接住原来的 W/P 两个字母，P 从 Workbench 变成 Pilot —— 更有动作感，
也继续呼应 Pi 引擎。

Slogan：`Wonder. Wander. Ship.`

## 改动分三档

### A 档：只影响显示，随时可改、无破坏

| 项 | 旧 | 新 |
|---|---|---|
| 用户可见产品名 | WanderPilot | WanderPilot |
| `productName`（打包产物名） | WanderPilot | WanderPilot |
| 窗口标题 / 页面标题 | WanderPilot | WanderPilot |
| README / landing | WanderPilot | WanderPilot |
| 中文名（若有） | — | 保持英文 WanderPilot |

这一档可以独立提交，出问题只影响观感。

### B 档：编译期标识，一次全改、需要重新构建

| 项 | 旧 | 新 | 影响 |
|---|---|---|---|
| 仓库包名 | `pi-bot-buddy` | `wanderpilot` | 本地路径变了 |
| workspace scope | `@wanderpilot/*` | `@wanderpilot/*` | 所有 import 跟着改 |
| `appId` | `dev.piworkbench.app` | `dev.wanderpilot.app` | 系统里算新应用 |
| 环境变量前缀 | `WANDERPILOT_*` | `WANDERPILOT_*` | 见下方「必须同步的脚本」 |
| 自定义协议 | `piw-*` | `wander-*` | 见 C 档 |

**scope 改名是纯机械但高风险的**：4 个 workspace 包互相引用，漏一处就编译失败。
好在这类错误不能上线，`typecheck` 一定抓得到。

**`appId` 改了，macOS 会当成另一个应用**：Dock 位置、通知权限、钥匙串条目都要重新
授权。开发期无所谓，真要发版给用户时，改 appId 等于老用户装一个全新的应用。

**环境变量要同步的地方**（漏一个就静默失效）：
- `scripts/e2e.mjs` 和各个 `scripts/check-*.mjs`（大量使用 `WANDERPILOT_DATA_DIR` / `_CWD` / `_NATIVE`）
- `.github` 若有 CI 配置
- 文档里教用户设的值

### C 档：运行时契约，**改了会断存量数据**

| 项 | 旧 | 新 | 断了什么 |
|---|---|---|---|
| 用户数据目录 | `~/.config/<WANDERPILOT_DATA_DIR 默认>` | 新名 | 老会话、设置、MCP 配置全找不到 |
| 插件协议 | `piw-plugin://` | `wander-plugin://` | 已安装的第三方插件加载失败 |
| 媒体协议 | `piw-media://` | `wander-media://` | 老产物里的视频/图片链接失效 |
| 其他协议 | `piw-widget/diff/search/sub/catalog/card/worktree/tree` | 同上 | 各自的既有引用 |

**处理方式：保留旧协议为别名，读旧目录、写新目录。**

1. 协议：同时注册新旧两套，旧前缀只读不写。新代码一律产新前缀。
2. 数据目录：启动时若新目录不存在、旧目录存在，则迁移（复制而非移动，首次运行
   可回滚）。迁移完成后写一个标记文件，之后不再重复。
3. 插件清单里的 `entry` 若有硬编码 `piw-`，迁移时改写。

这样老用户升级不丢东西，新装用户看到的是干净的新名字。

## 执行顺序

1. 先备份当前可运行状态（本清单即为此记录）
2. C 档先做兼容层：新旧协议并存 + 数据目录迁移 —— **先保证不丢数据，再改名**
3. B 档：scope、包名、环境变量、appId
4. A 档：所有显示文案
5. 全量验证：typecheck + 单测 + 真实启动 + 一次真实对话 + 预设选择器

顺序不能反。先改名字再做兼容，中间那段时间跑起来就是坏的。

## 执行结果

- [x] `pnpm typecheck` 通过
- [x] `npx vitest run` — 108 文件 / 748 测试全绿
- [x] 真实启动：窗口标题 `WanderPilot`，28 个插件加载，52 个模型，真实对话回复正常
- [x] 数据目录迁移：旧 profile 被接管，`sessions` / `agent` / `secrets.json` /
      `plugins` 全部就位，settings 内容原样带过来
- [x] 协议别名：`wander-plugin://` 与 `piw-plugin://` 同时返回同一文件（640px 图）
- [x] 环境变量：`WANDERPILOT_*` 生效，`PI_WORKBENCH_*` 仍作为回退被读取

## 实际踩到的坑

1. **批量替换会误伤测试夹具**。`find.test.ts` 用 `"Pi Workbench"` 当
   大小写不敏感搜索的样本，替换成 `WanderPilot` 后「work」再也匹配不到，
   测试立刻失败。夹具是数据不是文案，得单独看一眼。
2. **批量替换也会改掉自己刚写的迁移代码**。我把 `adoptPreviousProfile`
   一起换名了，同时还发现仓库里早就有 `legacy-profile.ts` 做同一件事——
   最终删掉自己新写的，用已有的。
3. **`@pi-workbench/` 出现在 vite 的 `find` 正则里**，不只是 import。
   漏了它构建期解析失败，而且是最后一个才暴露的地方。
4. **`userData` 由 productName 推导**，所以改名等于换目录。这条是最容易
   造成「数据没了」的，必须先把迁移做好再改名。

## 仍然保留旧名的地方

只有一处，是故意的：

- `apps/desktop/src/main/index.ts` 的 `LEGACY_PRODUCT_NAME = "Pi Workbench"`，
  迁移要按旧名字去找目录。等确认所有用户都升级过一次就可以删。

另外工作区路径 `~/Documents/code/pi-bot-buddy` 是本地目录名，属于你的选择，
没有改。要不要改成 `wanderpilot` 由你定。