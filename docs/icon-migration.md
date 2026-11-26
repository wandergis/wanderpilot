# 手绘图标迁移任务

开始时间：2026-11-26 · 状态：**已完成**（167 → 0）

## 背景

2026-11-26 下午引入了 `@wanderpilot/plugin-api/icons` 的 `iconSvg()`，把 lucide 的
图标数据编进插件产物（一个图标约 400 B）。但只有少数几个文件迁了过去。

起因是用户看到进程面板三个按钮「没居中」——那其实是按钮缺 `padding:0`，但顺着查
下去发现整个代码库里图标是**手画的**，风格各不一样。

## 现状

**166 个手绘 `<svg>`，分布在 37 个文件。** 七个文件内部自己就混着两个以上 viewBox。

| 文件 | 数量 | viewBox |
|---|---|---|
| `files/ui/files.mjs` | 21 | 20 |
| `git/ui/git.mjs` | 15 | 20 |
| `sessions/ui/sessions.mjs` | 14 | 20, 24 |
| `customize/ui/customize.mjs` | 11 | 16, 20, 24 |
| `terminal/ui/terminal.mjs` | 10 | 20 |
| `harness/ui/shared.mjs` | 10 | 20 |
| `memory/ui/memory.mjs` | 8 | 16, 20, 24 |
| `overview/ui/overview.mjs` | 8 | 20, 24 |
| `settings/ui/settings.mjs` | 7 | 20 |
| `plan/ui/plan.mjs` | 6 | 20 |
| `widgets/ui/widget.mjs` | 6 | 20 |
| `automations/ui/automations.mjs` | 5 | 20 |
| 其余 25 个文件 | 各 1-4 | 混合 |

## 为什么要做

1. **风格不一致**：同一个工具栏里，`16×16 / stroke 1.4` 和 `20×20 / stroke 1.6`
   并排，视觉重量不一样。用户已经两次指出「看着怪」。
2. **没法统一改**：想调描边粗细要改 166 处手写路径。
3. **画得不准**：手画的路径居中、比例、曲线质量都不如 lucide。

## 已经就绪的东西（不用重做）

- `packages/plugin-api/src/icons.mjs` —— `iconSvg(node, {size, strokeWidth})`
- `packages/plugin-api/src/icons.ts` —— TS 类型包装
- `scripts/build-plugins.mjs` —— 已有 `@wanderpilot/plugin-api/icons` 的 alias
- `vitest.config.ts` —— 已有同名 alias（测试直接 import 插件源码时用）
- **所有 UI 入口已改成 `build/*.mjs`**，所以插件里可以 `import { X } from "lucide"`

## 正确写法

```js
import { iconSvg } from "@wanderpilot/plugin-api/icons";
import { ChevronRight, Plus, Trash2 } from "lucide";

const ICONS = {
  caret: iconSvg(ChevronRight, { size: 12 }),
  plus: iconSvg(Plus, { size: 13 }),
  trash: iconSvg(Trash2, { size: 13 }),
};
```

## 规则

1. **尺寸保留原图的 `width` 值。** 这次只统一*风格*（网格、描边、居中），
   不统一*大小*。12px 的箭头还是 12px。
2. **一个 `ICONS` map 内部尺寸要一致**，除非原图明显有层级（大空态图标 + 小状态点）。
   混用时选众数，离群的改过来，commit 里说明。
3. **形状要对得上。** 拿不准就去查：
   ```bash
   node --input-type=module -e "import * as L from 'lucide'; console.log(Object.keys(L).filter(k=>/xxx/i.test(k)))"
   ```
4. **不许保留手画版。** 原图 20×20/1.6，lucide 24×24/1.6，视觉上会细一点点——这是要的。
5. **纯装饰不动**，见下面的排除清单。
6. 改完 `node --check <file>`，然后 `pnpm build:plugins`。

## 排除清单（不是图标，别动）

- `apps/desktop/src/renderer/App.tsx` —— 品牌 logo
- `apps/desktop/src/renderer/file-icons.tsx` —— 文件类型图标，自带配色

## 需要判断的

- `components/Markdown.tsx`（2 个）—— 任务列表的勾选框。`viewBox 16×16`、
  描边 1.3，比别处细。**先看图确认是勾选框还是别的**，是勾选框就看要不要
  跟正文对齐，而不是跟工具栏对齐。
- `browser/ui/shot.mjs`（1 个，16×16）—— 截图工具里的标记笔，可能和别的
  ImageLightbox 图标有对应关系，**先查别处怎么画的**。

## 分批

一次只做一个批次，每批一个 commit，做完跑全量验证。

| 批次 | 文件 | 数量 |
|---|---|---|
| B1 | files, git | 36 |
| B2 | sessions(3 个文件), terminal | 30 |
| B3 | customize, memory | 19 |
| B4 | harness, overview, settings | 25 |
| B5 | plan(2), providers(2), models | 17 |
| B6 | widgets, automations, agents, search | 17 |
| B7 | themes, palette, rail(2), usage(2), workspace, onboarding, browser | 10 |
| B8 | 待判断的 Markdown.tsx + shot.mjs | 3 |

## 每批的验收

```bash
node --check <改过的每个文件>
node scripts/check-icon-system.mjs   # error 必须是 0
pnpm build:plugins
pnpm lint
npx vitest run
```

再做一次真实 Electron 截图，确认改过的面板没坏。

## 还要做的事

**把 `check-icon-system.mjs` 从 warning 改成 error。**

它现在对手绘 SVG 只报 warning（"off the house stroke value"），所以这 166 个
才能一直躺着。迁移完成后，加一条规则：**`plugins/builtin/*/ui/*.mjs` 和
`apps/desktop/src/renderer/**/*.tsx` 里不允许出现 `<svg` 字面量**，除了排除清单。
不然后面又会慢慢长回来。

注意 `scripts/check-icon-system.mjs` 现在按「stroke 值偏离房规」来判定，迁移后
手画的没了，这条规则会自然静默——新的规则要按「有没有 `<svg` 字面量」判，
不是按描边值判。

---

## 完成记录

167 个手绘 SVG 全部处理完，`check-icon-system.mjs` 的上限现在是 **0**。

### 豁免的 6 个（它们不是图标）

| 文件 | 数量 | 理由 |
|---|---|---|
| `App.tsx` | 1 | 品牌 logo |
| `shared/file-icons.mjs` | 2 | `<use>` 引用 sprite，每个类型有自己的配色 |
| `components/Markdown.tsx` | 2 | 正文里的任务列表勾选框，11px / 笔 1.3，故意比工具栏细 |
| `models/ui/context.mjs` | 1 | 进度环，两个圆的 `stroke-dasharray` 是算出来的 |
| `providers/ui/editor.mjs` | 4 | 四种 API 协议的标识，通用图标会让两个 OpenAI 协议看起来一样 |

### 路上踩的坑

1. **`rail/ui/rail.mjs` 里有一个 `svg(paths)` 辅助函数。** 我的正则把函数体换成了
   `iconSvg(MessageSquare, …)`，于是 rail 上六个按钮全渲染成同一个对话气泡。
   `node --check` 是通过的——语法没错，只是语义全错。**必须截图看。**
2. `folder` / `reveal` 在 `sessions.mjs` 里画在 24 网格、其余在 20 网格，所以同一行里
   那两个看起来比旁边粗一档。这就是这批迁移要解决的问题本身。
3. `Terminal`（lucide）和 `@xterm/xterm` 的 `Terminal` 撞名，`File` / `Image` / `Video`
   在 `files.mjs` 里也有冲突，都用别名导入。
4. **13px 下的字形好坏，看名字判断不出来。** 子模块那对图标我改了三次
   （`FolderGit2` → `FolderPlus` → `Package` / `PackagePlus`），前两次都是看到截图才发现
   不对——`FolderPlus` 甚至是侧栏「添加项目」用的同一个图标。
