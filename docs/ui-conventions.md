# UI Conventions

本文件定义工作台三种界面容器的视觉契约：**整页（page）**、**检查器面板（panel）**、
**模态浮层（overlay）**。任何新页面都必须复用这里定义的 token 和共享页头，不要在插件
里另起一套标题样式。共享实现位于 `plugins/builtin/shared/page.mjs`。

## 为什么统一

Settings、Customize、Memory、Providers、Automations 曾经各自维护一套标题：
一个用 15px 无衬线小标题，一个用 27px 衬线标题，内边距从 0 到 26px 不等。差异不是设计
选择，而是复制粘贴漂移。现在页头只有一个实现，页面只负责正文，新增页面不会再产生第四种
风格。

## 强调给谁（判断优先级，先于具体数值）

一个界面块里通常同时有**标签**、**内容**和**动作**。默认的强调顺序是：

```
动作 > 内容 > 标签
```

判断问句只有一句：**这块区域里，用户最想要的下一步是什么？** 那就是最重的那个。

- 「项目」是标签，说明下面那堆是什么；「添加项目」是这一行唯一能点的事。
  所以前者 muted、后者 text——**即使用户让你「把项目加粗」，指的也是动作那一侧**。
  把名词做得比动词重，是这一节要防的错。
- 会话名是内容，文件夹是它的分组标题：标题重、内容轻一档，但内容保持 500，
  不能落到和第二行元信息糊在一起。
- 数字胶囊（`2`、条数）永远是标签级，不参与主次竞争。

反过来做会得到什么：眼睛先落在不能点的词上，然后去找能点的地方。

## 侧栏的字号阶梯

这一列只有四档，全部是 token，**不允许写死字号**（`check-panel-tokens.mjs` 会拦）：

| token | 值 | 用在哪 |
|---|---|---|
| `--sidebar-text-heading` | 13px / 600 | 新建会话（这一列唯一的主标题） |
| `--sidebar-text-group` | 12.5px / 600 | 项目标签、文件夹名、隐藏已归档 |
| `--sidebar-text-body` | 12px / 500 | 会话名 |
| `--sidebar-text-meta` | 10px / 400 | 条数、时间、项目归属、计数胶囊 |

来历值得记着：这一列曾经有 **七个**字号（9 / 10 / 10.5 / 11 / 11.5 / 12 / 12.5），
全挤在 3.5px 的区间里，每一处单独调的时候都说得过去，放在一起就没有层级——
相邻两档差 0.5px，人眼读到的不是层次，是没对齐。**少于 1px 的差距等于没有差距。**

字号负责让位，字重负责立住。会话名降字号的同时升到 500，而不是降到 12/400：
12/400 会和 10px 的 meta 糊成一团，中间没有台阶。

两处刻意的例外：键帽芯片（`.a-key` / `.ss-kbd`）比正文小，它是字形不是词；
搜索框按光标定尺寸，也按用户输入的字重走 400。

## 整页（Page）

整页占据工作区（rail 右侧），由 `PAGE_OVERLAYS` 渲染为 `.app-page`。插件挂载层
`max-width: 1180px` 居中，页面自身负责 26px 内边距。

### 页头

```text
Settings                  ← 标题：IBM Plex Sans 600 / 20px / 1.25 / -.01em
Workspace, appearance…    ← 副标题：11.5px / 1.6 / text-muted / max-width 74ch
                                        [页面按钮] [关闭]
─────────────────────────────────────────  ← 1px hairline
```

- 容器：`padding: 20px 26px 14px`，`display:flex`，`align-items:flex-start`，
  `gap:18px`，底部 `1px solid var(--color-border)`。
- **不使用 kicker / eyebrow**。每页重复 `WORKBENCH` 只是噪音；页面标题本身已经是
  最高层级。需要上下文时写在副标题里。
- 页面标题是该页唯一的一级标题，不允许再出现第二个同权重标题。
- 副标题最多 74ch，超过两行的说明应下沉到正文分区。
- 操作区固定在右侧顶部：文字按钮 `.pw-btn`（6px 11px、圆角 7px、11.5px/600），
  图标按钮 `.pw-icon-btn`（28×28、圆角 6px），间距 7px；关闭按钮始终在最后。
- 图标按钮必须有 `title` / `aria-label`，不允许只给图形。

### 正文

- 水平 gutter 统一 26px；页头下方第一块内容从 18px 开始。

### 页内导航

- 同一页里的子视图（例如插件页的「插件 / 实验性」）用页内 tab 或分段控件切换，
  不新开全屏页，也不占 rail 按钮。切换时必须保留列表、搜索词、滚动与折叠状态。
- 只有用户主动的完成性动作才离开当前页（例如「新建移植会话」进入对话）；
  关闭页内 tab 不应把用户带回上一层再重新操作。
- 带左侧导航的页面（Settings、Customize）使用
  `grid-template-columns: 184px minmax(0, 1fr)`，`gap: 24px`；导航右侧
  `1px` 分隔线，导航项圆角 6px，激活态用 `--color-selection` + 2px accent 内阴影。
- 需要滚动的正文自己承担 `overflow:auto`；页头不随内容滚动。
- 列表/卡片圆角 8–9px，边框 `var(--color-border)`，底色优先
  `var(--color-code-bg)`，不要硬编码颜色。

### 分区（Section）

页面内部的二级分区使用共享 `sectionHeader()`：

- 标题：13.5px / 600 / `var(--font-ui)`，`letter-spacing:-.005em`。
- 描述：11.5px / 1.6 / muted，最大 72ch。
- 标题与描述下方 1px hairline，`padding-bottom:10px`，`margin-bottom:14px`。
- 只有三级小标签（如 `RUNTIME`）才使用 9.5px uppercase / `.14em` / dim。

### 信息归属（IA）

- Settings → General 只放**应用级**设置：语言、应用数据目录、版本、模型网关/密钥、通知。
  当前项目、当前会话文件、当前模型属于会话上下文，放在标题栏 / Overview / 输入框，
  不在设置页重复展示。
- Settings → Tools 只列**在线智能体工具**。Pi 包、profile 扩展、技能、提示词与主题根目录
  统一放 Customize → Extensions，并在那里给出可复制的路径清单；General 与 Tools 不再各放
  一份摘要。
- 安装 Pi package 走包管理器，不会写入 profile 的 `extensions/` 目录。因此
  “本地扩展文件 0 + Package roots N”是合法状态，页面必须解释两者区别，不能把 package
  误算成本地扩展文件。

## 检查器面板（Panel）

右侧 Files / Git / Browser / Terminal 等面板是**工具面板**，不是页面。

### Chrome 阶梯（唯一来源）

面板的头部、标签、控件和代码字号全部来自 `styles.css` 里的一组 token。
不要在任何插件里写死这些值——`pnpm lint` 会跑 `scripts/check-panel-tokens.mjs`
把它抓出来。

| token | 值 | 用在哪 |
| --- | --- | --- |
| `--panel-head-h` | 26px | 面板头部 / 工具栏 / 标签条的行高 |
| `--panel-bar-pad` | 4px 8px 0 | 外壳面板条内边距 |
| `--panel-tab-size` / `-weight` / `-pad` | 10.5px / 600 / 3px 8px 4px | 面板名（Overview、Explorer…） |
| `--panel-subtab-size` / `-weight` / `-pad` | 10px / 500 / 3px 7px | 面板内子视图（ARTIFACTS / FILES） |
| `--panel-subtab-tracking` | .07em | 子标签字距 |
| `--panel-control-size` | 20px | 方形图标按钮、地址栏、标签块 |
| `--panel-icon-size` | 15px | 上述按钮内的图标；20px 按钮里四边各留 2.5px |
| `--panel-row-h` | 22px | 文件/终端标签块 |
| `--panel-code-size` / `-line` | 12.5px / 1.55 | 面板内代码预览 |

**两级标签必须是两级**：父（面板名）10.5px/600，子（页内子视图）10px/500。
只缩小字号、不降字重，读起来仍然像第二个同级标题——这是实际踩过的坑。

- 标题与操作同一基线；不要套用 26px 衬线页头。
- 面板内文字 10–12px，方形按钮 20×20（可用 `--panel-control-size`）。
- **列表行的垂直 padding ≤ 8px**，由 `check-panel-tokens.mjs` 盯着。行距是"一屏能看几条"
  的唯一旋钮，每次有人说"加点留白"它就涨一点 —— 会话列表就是这么涨到 8/7 的。
  输入框行（`-input-row`）和有完整边框+底色的卡片行不受此限：前者要手感，后者是卡片内缩。
- 面板内的 tab、按钮与列表左边缘对齐到 pane + 10px。
- 活动栏（rail）按钮是「当前视图」的唯一指示：任何插件贡献的 rail 按钮在对应 overlay 打开
  时必须带 `.active`（raised 底 + 左侧 2px accent 条）并同步 `aria-pressed`，关闭后清除；
  监听 `workbench:overlay-state`，不要只在点击时临时高亮。
- 内置浏览器的面板宽度就是页面视口：默认 100%，与桌面浏览器缩窄窗口一致，不自动缩放。
  固定宽度页面用工具栏的「适应面板宽度」按钮（与 ⋯ 菜单同一开关）按需缩小，等价于手机
  浏览器的桌面版；缩放按标签页保存，只作用于 webview。注入的滚动条固定 9px 宽，避免在
  窄面板里吃掉内容宽度。
- 外部打开只有一种语义：交给系统默认应用。`http(s)` 进默认浏览器，`file://` 走
  `shell.openPath`，文案统一「在默认应用打开」；地址栏图标、产物行图标、查看器图标共用它。

## 对话流与输入框

- 对话列宽 `min(840px, 100%)`，消息间距 14px；用户消息右对齐，气泡内边距 8×12、
  圆角 12px（不使用单角 3px 的“尾巴”），正文 13px / 1.5。
- 用户消息的时间、复制、编辑贴在气泡下方右对齐，默认只在 hover / focus 时显现，
  与气泡间距 4px；不要把它们做成悬浮在气泡上的工具条。
- 助手回复的耗时 / token 统计属于这一轮回复，固定贴在回复底部，不要挪进产物卡（没有产物的
  回合会丢掉统计）。页脚占满正文宽度：一条 hairline 与正文分隔，左侧 11px UI 字体、等宽
  数字（`font-variant-numeric: tabular-nums`），不要用等宽字体 + 字距的“终端日志”观感；
  复制 / 重试是右侧 24px ghost 图标，常驻低透明度、hover 才提亮。
- 发送按钮是 27px 圆形（`border-radius: 50%`），不使用圆角矩形；运行中的停止按钮
  复用同一尺寸与形状，只换配色。

## 侧边栏（会话树）

- 会话行静止时标题用满整行；只有标题确实会压到图标区、且行处于 hover / focus 时，
  行级 `padding-right` 才让出 92px 操作列（短标题的图标直接落在空白里，不挤标题）。
  图标落在行自身的 hover 底色上，**不套白色浮层卡片**；静止时不会留下一大片空白的
  "预留操作区"。
- 选中行（`.s-item.active`）用 `color-mix(in srgb, var(--color-text) 7%, var(--color-sidebar))`
  得到比侧栏底色深/浅一档的底色，hover 再叠 `--color-selection`。不要用 `--color-panel-raised`：
  github-light 里它和侧栏同色（#f6f8fa），选中态会完全看不见。
- 标题静止时在操作列之前硬裁并显示省略号，**不用渐变遮罩**（糊边会让标题发虚）；
  只有 hover 且溢出超过 48px 时才切成 `clip` 并以恒定 42px/s 横向滚动，滚到尾部再回来，
  `prefers-reduced-motion` 下不滚动；溢出不足 48px 的只给原生 `title` 提示，不滚动。
- 项目行右侧固定一个 22px 的 `+`（新建会话），半透明常显；它和“展开箭头”“切换项目”
  是三个互不重叠的命中区。

## 模态浮层（Overlay）

命令面板、变更审查等模态浮层继续使用 `.overlay-panel`；它们不是工作区页面，
不参与 1180px 页面栅格，也不使用页头。浮层宽度按内容决定，背景遮罩统一。

短引导（onboarding）走紧凑档：`overlay-onboarding` 宽度 600px、内边距 14/16px，
页头标题 17px、按钮 28px 高，分隔线到第一段内容至少留 12px，避免线贴住步骤编号；
同一浮层里不要混用标准页头的 20px 标题和 26px 横向留白。

## 实现方式

```js
import { PAGE_CSS, pageHeader, sectionHeader } from "../../shared/page.mjs";

const STYLE = `${PAGE_CSS}
[data-pw-ui="example"] { display:flex; flex-direction:column; height:100%; min-height:0; }
[data-pw-ui="example"] .ex-body { flex:1; min-height:0; overflow:auto; padding:18px 26px 24px; }
`;

root.innerHTML = `
  <style>${STYLE}</style>
  ${pageHeader({ title: t("example.title"), subtitle: t("example.subtitle"), closeLabel: t("example.close") })}
  <div class="ex-body">…</div>
`;
```

- 共享类名前缀 `pw-`：`pw-page-head`、`pw-page-title`、
  `pw-page-sub`、`pw-page-actions`、`pw-btn`、`pw-icon-btn`、`pw-section-*`。
- 页面入口如果 import 了插件目录外的模块，manifest 必须指向 `build/<name>.mjs`
  （见 `scripts/build-plugins.mjs`），否则插件协议会 404。
- 所有用户可见文案走 i18n；新增 key 同时补 `EN_MESSAGES` 与 `ZH_CN_MESSAGES`。

## 字体与图标

- **页面与插件页标题：IBM Plex Sans 600 20px**。页面标题是导航/工具 chrome，必须
  克制、紧凑，并与设置项、按钮同一套无衬线语言；参考 MCP servers 配置页的旧样式。
- **Instrument Serif 只用于内容型标题**：欢迎页 hero、Markdown `h1`、会话卡标题、
  boot error。它提供品牌辨识度，但不应出现在 Settings / Customize / Memory /
  Providers / Automations 这类操作页面上。
- 正文/控件：IBM Plex Sans；等宽：IBM Plex Mono。
- 正文只有一个阅读尺度：`--reader-size`（13.5px）/ `--reader-line`（1.68）/
  `--reader-code-size`（11.5px），对话 markdown 与文件预览共用，不要给预览另写一套字号。
- 文件里的代码（预览代码块、源码视图、编辑器）字体跟随终端字体设置
  （`--font-terminal`），不要写死 `--font-mono`；文件面板的代码字号统一 13px，
  编辑器行高 22px，与正文节奏对齐。
- 禁止 Inter / Roboto / Arial / 系统默认字体栈，禁止 emoji 当图标。
- **图标一律来自 Lucide，不要手画。** 渲染层用 `lucide-react`；插件 UI 用
  `@wanderpilot/plugin-api/icons` 的 `iconSvg(Icon, { size })` 把 `lucide` 的
  iconNode 转成字符串（esbuild 会 tree-shake，一个图标约 400 字节）。手画的路径在下一次
  设计调整后就和图标集对不上，而两个意思相同、粗细不同的图标并排时只有用户看得见。
  尺寸 13–18px；纯图标按钮必须有 tooltip。
- **内联 SVG 的硬约束**（`scripts/check-icon-system.mjs`，挂进 `pnpm lint`，违规阻断）：
  - `viewBox` 必须是正方形网格：面板内用 `0 0 20 20`，rail 等大尺寸用 `0 0 24 24`。
  - 描边图标 `stroke="currentColor"`。写死颜色就跟随不了主题，这是功能缺陷不是风格问题。
  - 描边图标 `fill="none"`，实心图标（三个点的更多菜单、实心箭头）用
    `fill="currentColor"` 且**不要**再带 stroke —— 两者混用会画出第三种更重的观感。
  - `stroke-width` 必须在 **1.3–1.8** 之间，且不能缺失。房子的基准值是
    20×20 → 1.5、24×24 → 1.6；偏离会告警但不阻断（历史图标有 1.4/1.7，都是当年的选择，
    批量改会让画面变样，那是设计决定不是清理）。
  - 确实需要例外时，在 `check-icon-system.mjs` 的 `EXEMPT` 里登记**文件和具体数值 + 理由**。
    条目绑死在数值上，图标重画成别的粗细时豁免自动失效。
- 图形元素不算图标，不受上面约束：环形进度、图表这类 `stroke-width` 写在子元素上、
  按具体尺寸绘制的，检查器会跳过。品牌标记（`brand-mark`）同理。
- **报告层的层级统一走 token，且必须高于所有浮层。** toast 和工具进度卡
  （`.toast-stack` / `.progress-stack`）都在报告「用户刚做了什么」，所以它们要浮在图片弹窗、
  设置页这类 overlay 之上。这两个原来写死 70 和 69，而图片弹窗是 160——提示被整个盖在
  下面，点「复制图片」之后什么都看不见。现在用 `--z-report`（300），只有 tooltip
  （`--z-tooltip`，3000）比它高，因为 tooltip 更短暂、还要压过它所属的气泡。
  `check-panel-tokens.mjs` 会拦：这两个选择器必须用 token，且 token 值不能低于文件里
  任何其他 z-index。
- Tooltip 默认放在按钮**上方**，上方放不下时放**下方**；只有上下都放不下才退到侧边。
  工具栏图标按钮间距通常只有 2px，侧边气泡会盖住相邻按钮，导致用户点错。
- Tooltip 挂在 `body` 上、`z-index: 3000`，必须高于所有外壳浮层（查看器 scrim 160、
  最大化的 widget 1201）。图标按钮大多在对话框工具栏里，层级低了气泡会被面板吃掉。
- 选图标先查 Lucide；Lucide 缺语义时才画同网格的内联 SVG。品牌图标走
  `@lobehub/icons` / `provider-brands`，不要和 UI chrome 图标混用一套。
- 能力图标（视觉输入 / 推理）只走 `@wanderpilot/plugin-api/capability-icons`，默认 12px，
  紧跟模型名（间距 5px），不要另画一套，也不要放进独立对齐列——那样每行只有部分模型
  带图标时看起来像没对齐。它是说明不是按钮，**颜色恒为 `--color-text-dim`**；accent 只
  留给状态（选中的 provider、`DEFAULT` / `ACTIVE` 标签、编辑器里的开关态）。
- theSVG（thesvg.org）以品牌图标为主，UI 集与 Lucide 高度重合；它只作为
  `@lobehub/icons` 与 Lucide 都缺位时的单图标后备，不整批混入。具体流程见下。
- 提供商图标统一走 `@wanderpilot/plugin-api/provider-brands`
  （`matchProviderBrand` / `providerBrandSvg`），不要在组件或插件里硬编码品牌 SVG；
  未知提供商回退 `generic`。

### 用 theSVG 补充单个图标

触发条件只有两个：品牌图标在 `@lobehub/icons` 里没有；或 UI 集里有 Lucide 没有的语义
（例如 `submodule`）。先用 CLI 搜索并确认，不要把整包图标拷进仓库。

```bash
# 只搜 UI 集；品牌图标不加 --ui
npx --yes @thesvg/cli search submodule --ui
npx --yes @thesvg/cli search "version control"

# 取 outline 单个 SVG；--look 还有 glass/duotone/offset/fill/glass-outline/depth
npx --yes @thesvg/cli add ui:submodule --look outline --dir /tmp/thesvg-vendor

# 品牌图标：mono 跟随 currentColor；default/light/dark 按品牌规范选
npx --yes @thesvg/cli add github --variant mono --dir /tmp/thesvg-vendor
```

拷进仓库前必须归一化，否则会和现有图标看起来像两个体系：

- viewBox 统一 24×24，渲染尺寸交给调用方（13–18px）。
- 去掉 `<defs>` / `<mask>` 和硬编码 id（同一卡片可能渲染多份，重复 id 会互相遮蔽）；
  遮罩效果改用路径留缺口或 `<rect rx>` 表达。
- 描边统一 `currentColor`、宽度 1.7–1.75、`stroke-linecap/linejoin="round"`；
  禁用 fill/duotone/glass 等 look。
- 在 `ICONS` 常量上方留一行来源注释，例如
  `// Vendored from theSVG ui:submodule (outline), normalized to one 24px stroke glyph.`。
- 不把 `@thesvg/cli` 加进依赖，也不使用 CDN：桌面应用必须离线可用，图标是构建期资产。
- 品牌商标归各自所有者；SVG 自托管无需署名，但不要用 logo 暗示合作关系。

实际取舍：submodule 在 13px 下试过 theSVG `ui:submodule`（嵌套方块），轮廓更像“复制”；
最终保留 Lucide `folder-git`（文件夹 + 提交节点）。小尺寸优先选一眼能认出的轮廓，
不要为了“更贴语义”牺牲辨识度。

## 对齐

两条规则由 `scripts/check-alignment.mjs` 在 `pnpm lint` 里守着。它们都来自同一个教训：
**这类错在代码里看不出来，在截图里一眼就看见。**

### 图标和文字必须同一个基线

`display:inline-flex` 的盒子，基线取的是它最后一行的底部，不是里面文字的中心。所以把一个
图标塞进 `inline-flex` 再放到文字旁边，整个盒子会**比文字低一两个像素** —— 看起来像"图标
没对齐"，但你去调 SVG 自己的 `top` 永远调不好，因为移动的是容器。

```css
/* 错：这个数字会沉到标签下面 */
.chip-ms { display:inline-flex; align-items:center; gap:3px; }

/* 对：让槽位回到文字基线 */
.chip-ms { display:inline-flex; align-items:center; gap:3px; vertical-align:baseline; }
```

规则要求：**凡是 `display:inline-flex` 且选择器里出现 `svg` / `icon` / `-ms` / `-mark` /
`-glyph` / `-badge` 的规则，必须自带 `vertical-align` 或 `align-items`。**

父容器是 flex 的话，子项本来就不吃基线规则 —— 但静态分析看不出来谁是谁的父。所以要求
槽位自己声明居中，一字之劳，胜过每次去推祖先是谁。

### 模板字符串里的 CSS 注释不能有反引号

插件 UI 的样式常写成：

```js
const STYLE = `
  /* 说明文字 */
  .x { color: red; }
`;
```

注释里只要出现一个反引号，模板字符串就提前结束了，后面整段变成 JavaScript。表现是
`SyntaxError: Unexpected identifier` 指向一句英文中间的某个单词 —— 或者更糟：没人重新
解析它，样式表默默截断。

写注释时**不要用反引号包裹标识符**，直接写 `vertical-align` 而不是带反引号的那种写法。

## 焦点态

- 插件页里的文字输入框 / `textarea` / `select` 由页面自己画聚焦态：有边框的控件把
  `border-color` 换成 `var(--color-accent)`；无边框的搜索框用容器的 `:focus-within`
  给边框或下划线变色，chip 输入框由 `.pe-chipbox:focus-within` 承担。
- 不要在插件页依赖外壳的 `outline: 2px + offset 2px`：控件常放在 `overflow:auto` 的
  列表里（如 per-model limits），外描边会被裁掉，只剩残缺的一圈。外壳只保留
  checkbox / radio 的原生焦点环。
- 新增输入框时同步补 `:focus` 或 `:focus-within`，并在滚动容器里检查整圈焦点态可见。

## 键盘与 Esc

- Esc 只关闭“最内层”的临时状态，顺序固定：输入法组合 → 内联编辑/表单/菜单 →
  页面或面板。任何时候都不能越过前三层直接关页。
- 局部处理器必须 `preventDefault()` + `stopPropagation()`；页面级处理器必须同时忽略
  `event.defaultPrevented`、`event.isComposing`，以及焦点位于
  `input / textarea / select / [contenteditable]` 的事件。
- 每个内联表单（安装、MCP、Provider、记忆编辑、worktree/submodule）都要自己处理 Esc：
  取消表单、还原草稿、保持在当前页；不要依赖页面级处理器兜底。
- 侧边抽屉（如 Provider 编辑/新增）必须在 `document` 捕获阶段监听 Esc，不能只绑表单：
  用户点过背景后焦点已离开输入框，这时 Esc 仍应只关闭抽屉，而不是关掉整个设置页。
- 两级确认（删除、远端更新）优先于表单：第一次 Esc 取消确认，第二次才关闭表单。

## Markdown 预览

- 对话与文件预览统一走 `@pierre/words`：数学公式、Mermaid、CJK 强调和代码块结构必须
  在两边表现一致，不要为预览另写一套 `marked` 渲染器。
- Mermaid 标签字号跟随所在正文（对话 13px，文件预览 12.5px），不能落回 Pele 默认的
  16px；图内字体与正文同为 IBM Plex Sans。
- 相对图片保留 `data-src` 交给文件服务加载；外链加 `target="_blank" rel="noreferrer"`，
  内链留在面板内导航。

## 代码编辑器

- 文件编辑与 diff 预览共用 `@pierre/diffs` 的 `DiffFile` + `Editor`，不要自绘编辑器、
  自绘行高亮或另引一套 code editor 组件。
- 语法主题要注册成 Zed 主题，并在 `style` 里提供 `editor.active_line.background` 与
  `editor.selectionBackground`。缺行高亮色时库会退化成一圈 1px inset 边框，看起来像
  给某一行套了输入框。
- 当前行与悬停行由库的 `--diffs-line-bg` 计算；外壳只负责背景与裁切，不要再叠加
  `border`、`box-shadow: inset` 强调条或 focus 边框。
- 亮/暗两套 `--diffs-token-*` 调色板要声明在编辑器容器上，只读预览与可编辑态共用同一份，
  避免切换外观后编辑器仍是深色 token。
- 内容区不要保留 `--diffs-gap-block` 的顶部内边距：库用 `line.offsetTop + paddingTop`
  定位光标，但文件编辑面会从错误的祖先读 padding，8px 会让所有光标整体上移一整段。
  需要顶部留白就放在编辑栏或容器上，不要加回内容区。

## 图片查看

- 对话附件、已发送消息、工具图片与产物画廊共用同一个 `ImageLightbox`，不要各写一份。
- 回复正文里的 Markdown 图片直接内联渲染（`max-width: min(100%, 720px)`、`max-height: 420px`、
  圆角 8px、`cursor: zoom-in`），点击才进查看器；同一张图不要既在正文又在结果卡出现一次，
  结果卡只保留改动文件与未被内联引用的产物行。
- 查看器是带边框的浮层（scrim + 面板），不要铺满全屏：背景应用保持可见，点击面板外关闭，
  `Esc` 关闭，面板内点击不关闭。
- 面板最大 `1440 × 920`，视口不足时取 `100%`；四周至少留 22/26px 的 scrim 边距，不要把面板
  贴到窗口边缘。
- 长图（高 / 宽 ≥ 1.8）默认按宽度适配并纵向滚动；其余图片先完整放进窗口，且默认不放大
  超过 100%。
- 缩放是查看器的一部分：工具栏提供缩小 / 百分比（点按回原始大小）/ 放大 / 适应窗口，
  键盘 `+` `-` `0` `1`，双击图片在适应与原始大小之间切换；`Esc` 关闭、方向键翻页。
- 滚轮以光标为锚点缩放（`passive: false`，只作用在 stage 上，页面不跟着动），按住左键拖动
  平移已放大的图片（`grab` / `grabbing` 光标）；长图仍可用滚动条定位。
- 缩放要跟手：锚点用图片相对坐标计算，滚动校正放在 `useLayoutEffect`（绘制前）而不是
  `requestAnimationFrame`；wheel 监听只注册一次、从 ref 读当前比例；图片宽高保留小数，
  取整会让锚点每次偏 1px，看起来就是抖动。
- 查看器已经在展示图片，不要再放「在预览中打开」这类重复入口；有磁盘路径的图片只提供
  「保存副本 / 在 Finder 中显示 / 用默认应用打开」。删除、标注、改尺寸属于破坏性或编辑器
  能力，在对应服务落地前不要塞进查看器。
- 结果卡先展示视觉产物、再列文件行：图片缩略图是预览而不是缩略全图，竖版长图
  （高 / 宽 > 1.2）用 `object-fit: cover` 裁切顶部，单张竖图用 520px 宽 / 340px 高的海报卡，
  底边渐隐表示还有内容；横图单张封顶 520px 宽。单张图片是贴合内容、水平居中的独立面板，
  不要铺满整行留出单侧空白；2–4 张时让图块等分卡片宽度（`data-count` 驱动），不要缩成
  一小簇停在中间。缩略图本身已经能点开查看器，图块页脚只留文件名与增删行数，不要再放
  「在预览中打开」这类文字按钮。
- 滚动交给 stage（`overflow:auto` + `overscroll-behavior:contain`），图片尺寸用显式像素
  宽高参与布局，保证滚动范围与缩放比例一致。

## 顶栏

- 左上角红绿灯是 macOS 原生窗口按钮（`titleBarStyle: hiddenInset`，
  `trafficLightPosition: 16/17`）。macOS 26 起系统把它们画成玻璃质感、指针悬停才显色，
  这是系统行为；不要隐藏后自绘一套来“修”它。
- 顶栏左簇只保留产品名文本，不再放彩色品牌图标；品牌图形只出现在启动页。
- 会话标题居中、单行、`text-overflow:ellipsis`；flex 子项必须 `min-width:0`，
  否则长标题会溢出窗口而不是省略。
- 顶栏左右两列等宽（`1fr auto 1fr`），中间标题最大 460px。

## 验收

`scripts/check-page-consistency.mjs` 会启动真实应用，逐页断言：

- 页头内边距 20/26/14/26；
- 标题 IBM Plex Sans 20px/600、副标题 74ch，且没有 kicker；
- 关闭按钮 28×28、距右 26px、距顶 20px；
- 正文左 gutter 26px；
- 顶栏会话标题可收缩并省略；
- 每页生成 `docs/evidence/16x-page-*.png` 截图。
