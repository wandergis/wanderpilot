# 改名清单：Pi Workbench → WanderPilot

> 状态：已执行并验证（2026-11-21）。本文档记录改动范围、执行顺序和实测结果。
>
> 后续修订：**兼容层已删除。** 项目还没有发过版，没有存量用户需要迁移，
> 旧协议别名、旧数据目录接管和 `LEGACY_PRODUCT_NAME` 都已移除。见文末
> 「兼容层为什么删掉」。

## 为什么叫 WanderPilot

Wander（自己走出去）→ Pilot（领航）。顺序和主动式助手的行为一致：先探索，
再引导。同时接住原来的 W/P 两个字母，P 从 Workbench 变成 Pilot —— 更有动作感，
也继续呼应 Pi 引擎。

Slogan：`Wonder. Wander. Ship.`

## 改动分三档

### A 档：只影响显示，随时可改、无破坏

| 项 | 旧 | 新 |
|---|---|---|
| 用户可见产品名 | Pi Workbench | WanderPilot |
| `productName`（打包产物名） | Pi Workbench | WanderPilot |
| 窗口标题 / 页面标题 | Pi Workbench | WanderPilot |
| README / landing | Pi Workbench | WanderPilot |
| 中文名（若有） | — | 保持英文 WanderPilot |

这一档可以独立提交，出问题只影响观感。

### B 档：编译期标识，一次全改、需要重新构建

| 项 | 旧 | 新 | 影响 |
|---|---|---|---|
| 仓库包名 | `pi-bot-buddy` | `wanderpilot` | 本地路径变了 |
| workspace scope | `@pi-workbench/*` | `@wanderpilot/*` | 所有 import 跟着改 |
| `appId` | `dev.piworkbench.app` | `dev.wanderpilot.app` | 系统里算新应用 |
| 环境变量前缀 | `PI_WORKBENCH_*` | `WANDERPILOT_*` | 见下方「必须同步的脚本」 |
| 自定义协议 | `piw-*` | `wander-*` | 见 C 档 |

**scope 改名是纯机械但高风险的**：4 个 workspace 包互相引用，漏一处就编译失败。
好在这类错误不能上线，`typecheck` 一定抓得到。

**`appId` 改了，macOS 会当成另一个应用**：Dock 位置、通知权限、钥匙串条目都要重新
授权。开发期无所谓；真要发版后再改 appId，等于让老用户装一个全新的应用。

**环境变量要同步的地方**（漏一个就静默失效）：
- `scripts/e2e.mjs` 和各个 `scripts/check-*.mjs`（大量使用 `WANDERPILOT_DATA_DIR` / `_CWD` / `_NATIVE`）
- `.github/workflows/ci.yml`
- 文档里教用户设的值

### C 档：运行时契约

| 项 | 旧 | 新 | 不兼容会怎样 |
|---|---|---|---|
| 用户数据目录 | `…/Application Support/Pi Workbench` | `…/Application Support/WanderPilot` | 旧会话、设置、MCP 配置全找不到 |
| 插件协议 | `piw-plugin://` | `wander-plugin://` | 旧插件 UI 加载失败 |
| 媒体协议 | `piw-media://` | `wander-media://` | 旧产物里的视频/图片链接失效 |

这三项是当初唯一需要兼容的，现在**直接改掉，不做别名**。

## 执行顺序

1. 先备份当前可运行状态（本清单即为此记录）
2. B 档：scope、包名、环境变量、appId
3. A 档：所有显示文案
4. C 档：协议名、数据目录
5. 全量验证：typecheck + 单测 + 真实启动 + 一次真实对话 + 预设选择器

## 执行结果

- [x] `pnpm typecheck` 通过
- [x] `pnpm test` — 112 文件 / 812 测试全绿
- [x] 真实启动：窗口标题 `WanderPilot`，30 个插件加载，模型能列出，真实对话回复正常
- [x] 环境变量：只读 `WANDERPILOT_*`，没有旧前缀回退
- [x] 目录名 `~/Documents/code/pi-bot-buddy` → `~/Documents/code/wanderpilot`

## 实际踩到的坑

1. **批量替换会误伤测试夹具**。`find.test.ts` 用 `"Pi Workbench"` 当
   大小写不敏感搜索的样本，替换成 `WanderPilot` 后「work」再也匹配不到，
   测试立刻失败。夹具是数据不是文案，得单独看一眼。
2. **批量替换也会改掉自己刚写的迁移代码**。我把 `adoptPreviousProfile`
   一起换名了，同时还发现仓库里早就有 `legacy-profile.ts` 做同一件事——
   最终删掉自己新写的，用已有的。
3. **`@pi-workbench/` 出现在 vite 的 `find` 正则里**，不只是 import。
   漏了它构建期解析失败，而且是最后一个才暴露的地方。
4. **`userData` 由 productName 推导**，所以改名等于换目录。
5. **批量替换会把文档自己的表格打坏**。这份清单的「旧」列一度全被换成
   WanderPilot，读起来像「WanderPilot 改成 WanderPilot」。改完要用
   `git diff` 扫一眼文档，不要只看代码。

## 兼容层为什么删掉

改名过程中加过三层兼容：`piw-*` 协议别名、启动时接管旧 profile 目录、
以及给最后一项用的 `LEGACY_PRODUCT_NAME` 常量。

项目还没发版，没有存量安装，这三层保护没有任何对象。留着反而有代价：

- 协议别名让「哪些协议是这套应用真正拥有的」变得含糊；
- 旧 profile 接管会在换机、换目录时把别人的旧数据悄悄搬进来；
- `LEGACY_PRODUCT_NAME` 是一个随时会被人当成「还要继续兼容」的信号。

所以全部移除：`protocol.ts` 只注册 `wander-plugin` / `wander-media` 两个协议，
`legacy-profile.ts` 及其测试已删除，`plugin-runtime` 的栈归属正则也改成匹配
`wander-plugin://`。

如果哪天真的发了版又需要改名，再按 C 档重做兼容层，顺序是「先兼容再加新名」。
