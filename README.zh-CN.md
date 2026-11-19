# Pi Workbench

[English](README.md) · [简体中文](README.zh-CN.md)

Pi Workbench 是一个围绕 Pi 编码智能体构建的插件优先桌面工作台。Electron 在主进程内托管
`@earendil-works/pi-coding-agent`；界面是四栏对话工作区（活动栏、会话侧边栏、对话流、检查器），
所有功能界面都由插件在运行时贡献。

第一版刻意保持纯本地：没有后端、账号、云同步、沙箱、容器或虚拟机。应用只使用自己数据目录下
的一份 Pi profile，不改写用户的 `~/.pi` 与 `~/.agents`（共享的 `~/.agents/skills` 仅只读加载），
并且绝不把代码推送到任何公网托管。

![默认主题](docs/evidence/01-default-theme.png)

| 中文界面 + 设置 | English interface |
| --- | --- |
| ![中文设置](docs/evidence/i18n-zh-settings.png) | ![英文会话](docs/evidence/i18n-en-sessions.png) |

## 已实现能力

- 核心外壳、对话流、输入框、会话列表与设置面板支持简体中文与英文，并可运行时热切换。
  默认语言为英文；设置 → 通用 → 语言提供「跟随系统 / 简体中文 / English」，选择立即生效
  并持久化，无需重启应用或中断当前 Pi 会话。React 组件通过 `useT()` 取词；插件各自维护
  `ui/locales.mjs`，用 `api.i18n.scope` 读取，缺失语言回退英文，再回退核心词库
  （`packages/plugin-api/src/i18n.ts` 只保留外壳通用文案，中英 key 由类型系统强制对齐）。
  工具名、命令 id、模型 id 与文件路径保持原文，不做翻译。
- 回复语言是独立设置（设置 → 通用 → 回复语言：跟随界面语言 / 简体中文 / English），
  以 `<workbench-reply-language>` 说明追加到系统提示词，因此界面可以保持英文而模型用中文
  作答；下一轮即生效，用户消息本身不会被改写。
- 应用内可以跑真实的 Pi 会话，文本与工具卡片流式输出（已用 `write` + `read` 验证）。
- 输入框 `/` 菜单会把工作台命令与当前 Pi 会话合并：可执行的内置命令、`skill:<name>`
  技能、提示词模板与扩展命令按来源分组。工作台命令与 Pi 状态动作（模型、思考等级、导出、
  重命名、会话信息）选中即执行；技能、提示词模板与扩展命令则先变成与输入框首行同排的
  chip（显示可读名称，如 `Review`），换行后的正文仍从左侧对齐。`Enter`／`Tab` 只补全不
  发送，发送时才展开成 `/<name> [正文]` 交给 Pi；chip 在交给 Pi 的瞬间清空，已发送气泡
  则保留为单层中性胶囊（蓝色图标与名称 + 正文）。空输入下按 `Backspace` 或点 chip 的
  `×` 可移除。新装的扩展在菜单里排在包内置命令之前，不会被分组上限挤掉。
- 模型可以在对话中生成界面：`show_widget` 接收 HTML/SVG 片段，在工具参数尚未接收完时
  就流式渲染进沙箱卡片。`toolcall_delta` 事件把增量写入 `ChatItem.argsText`，一个容错的
  JSON 扫描器提取不完整的 `widget_code`，`morphdom` 负责打补丁，因此图表在分块到达时
  能保留 DOM 与滚动状态。脚本只在完成时执行一次；内联脚本会在工具返回前编译，语法错误
  直接回灌给模型在同一轮内重试，不向用户显示错误卡片。卡片按实际绘制内容收缩（模型声明的
  空白 `min-height` 会被裁掉）；流式期间从 180 px 的骨架舞台开始、只增不减地阻尼生长，
  结束后收敛到绘制高度（最小 120 px），对话内最大 760×440 px 并在超出时内部滚动；窄内容
  会在预览区居中。最大化铺满窗口。截图会在隐藏窗口里按对话内卡片宽度重放最终 markup，等脚本执行完、
  内容高度稳定后把完整页面写入剪贴板——滚动区下方的内容与 canvas 一并包含，也不会带滚动条
  留白。导出源码通过原生保存对话框生成带当前主题 token 的独立 HTML。组件留在折叠的工具组之外，
  跟随主题变化，并且能从工具详情中随会话重新加载。详见
  [docs/generative-ui.md](docs/generative-ui.md)。
- 最左侧 54 px 活动栏本身就是插件插槽（`app.rail.top` / `app.rail.bottom`）：会话、
  搜索与文件跳转，然后是插件、技能、MCP 三个能力入口，各自打开 Customize 页面对应分区。
  设置齿轮固定在 `app.rail.bottom`。禁用 `builtin.rail` 后导航按钮消失，但设置入口仍在，
  无需改动外壳。
- Customize 是独立的全窗口页面（`builtin.customize`），而不是设置里的一个标签页：左侧分区栏
  已经由活动栏承担，Plugins、Skills、Extensions、MCP servers 各自打开自己的页面，因此页面里
  不再重复一排垂直标签；每个分区有搜索框，插件、技能、MCP 服务器以列表呈现，支持开关、删除与安装表单。
  Plugins 分区还有 Registry 来源：`plugins/registry.json` 内置带版本与分类的条目，一键 Install
  会把本地目录复制进工作区。Registry 和全部 / 内置 / 已安装并列为一个范围 chip，切过去时
  搜索框与「添加插件」都留在原位，工具栏不会收起。插件加载失败会进入独立错误页，**让 Agent 修复**会带着插件目录、
  错误、堆栈和最近日志新开一个会话。Settings 保留通用、外观、模型、工具、快捷键、关于，为后续接入
  插件市场留出空间。
- 侧边栏是一棵项目优先的会话树，每个控件只做一件事：`New session` 在当前项目新建会话；
  `Projects` 行只放项目数和唯一的添加文件夹按钮；点击项目行切换项目，行首
  箭头只负责展开/收起会话；每个项目行自带 `+`，可以就地在该目录新建会话而不必先切过去。
  没有第二个项目列表，顶栏也不再重复当前项目名。当前项目默认展开并
  按日期分组；展开其他项目只是预览其会话，不会切换；点击某个会话才打开对应项目与会话。
  展开/收起是粘性的——跨项目切会话不会再让整棵树折叠，你主动收起的分组也会保持收起，直到
  再次进入该项目。项目顺序同样稳定：在树里打开任何会话都不会重排分组，只有刚添加的文件夹
  会出现在顶部。计数来自 Pi 公开的 `SessionManager.list(cwd, sessionDir)`，因此每个目录都
  有独立历史。
- `write` 与 `edit` 工具调用通过 `@pierre/diffs` 渲染内联 unified diff（语法高亮、增删底色、
  +/− 计数）并提供回滚。状态栏跟踪变更文件，`Mod+Shift+G` 打开双栏变更审查：左侧文件列表、
  右侧选中文件的 diff，Open/Revert 只作用于当前文件。`J`/`K` 或方向键切换文件，`Enter`
  打开，`Esc` 关闭。同一文件有多个分离 hunk 时，审查会按起始行列出每个 hunk 并提供
  `Revert hunk`；服务在写入前会确认文件仍与 diff 的 `after` 快照一致，所以过期审查不会
  覆盖新改动。
  Pi 的写入是原子的，所以卡片改为流式展示**参数**：模型还在生成调用时，路径逐字符出现、
  标题栏同步累计行数（`edit` 为编辑处数），内容在 220px 高的预览窗口里滚动并跟随最新行。
  在行号槽上拖拽可选择行区间；审查把评论钉在 diff 上，`Send to Pi` 会把文件、行区间与选中
  代码追加到输入框，审查意见直接变成下一轮提示词，无需重敲上下文。
- 含有图片块的工具体结果会内联渲染，而不是显示 `[image]` 加 JSON：展开 PNG/JPEG 的 `read`
  调用会看到最高 420 px 的图片、类型与大小，`Open in panel` 把它送到右侧预览。文本工具仍
  保留参数与输出检查器。
- 运行中的执行组不再把步骤藏进一条摘要，而是把已完成的思考与工具调用累积成紧凑行，当前步骤
  固定在底部并带 spinner 与耗时。手动折叠后也仍能反映实时状态：标题会从 `Ran N steps` 变成
  `Running <tool>` 或 `Thinking`，保留 spinner 与耗时，并在行下显示当前工具最后一行输出。
  已完成的组按阶段自述（`先收集项目状态`、`修改文件`），不再罗列原始工具名；下一段助手文字
  一开始，该组会自动收起。
- 右侧检查器用 `@pierre/trees` 以类 VS Code 布局浏览工作区：24 px 行高、每层 9 px 缩进、
  淡色缩进参考线、左对齐标签与整行宽的搜索框（库的 `unsafeCSS` 钩子承载了 shadow root
  无法覆盖的样式）。它预览文本或图片：文本使用与 diff 卡片相同的语法主题
  （`@pierre/diffs` token 配浅色调色板），Markdown 有排版化标题、高亮代码围栏、表格与懒加载
  相对图片，眼睛/代码按钮切回源码。不可预览的类型提供 `Open in default app`，PDF 与二进制
  一步交给系统处理。
  每个打开的文件都会成为预览上方的标签页，第二个文件不会顶掉第一个：各自保留草稿、未保存
  圆点与滚动位置，用 `×` 或中键关闭，并回到相邻标签。文本文件在 `@pierre/diffs` 编辑器
  （`File` + `Editor`）中打开，带行号、撤销/重做、括号匹配、未保存标记、`⌘S` 保存，以及
  文件在磁盘上被改动时的 mtime 冲突检查。重命名在预览头部内联完成（`Enter` 提交、`Esc`
  取消），并同步到标签、最近列表与文件树。预览工具栏的换行开关（或 `Alt+Z`）会软换行长行，
  并按应用记住。重新启动会恢复打开的标签、当前文件以及预览是否可见；已不存在的路径会被跳过。
  右键文件树行提供 Open（文件）、Reveal in Finder、复制相对路径、重命名与删除。重命名使用
  库的内联输入框；文件夹重命名会重映射其下所有打开的标签，删除文件夹会先关闭这些标签再
  刷新树。
  智能体写入的文件会在回合记录时立即出现：面板把新路径列表作为一批 diff 到已挂载的树上，
  因此展开状态与滚动位置保持不变。
  焦点在检查器内时，标签页还响应 `⌘W`（关闭）与 `⌘⇧[` / `⌘⇧]`（循环切换），在输入框打字
  绝不会误关背后的文件。
  `⌘P` 打开快速文件列表，把会话最近文件分组排在工作区树之上，按子序列打分，并在检查器中
  打开选中文件。
  遍历会跳过 `.workbench` 这类临时目录（Playwright 脚本、截图与逐次检查的会话 jsonl），
  避免生成物把真实源码挤出文件树。
- Overview 标签页是会话的环境栏：可折叠的 Session、Changes、Repository、Artifacts、
  Local servers、Usage 分区，各自展示关键数字（`N files · +x −y`、分支、领先/落后、剩余
  上下文）与跳转到对应面板的动作。Session 增加轮次、工具调用、累计 tokens 与费用四块指标；
  Usage 会把窗口拆成系统提示词、工具、技能、记忆、文件、工具结果与会话内容，进度条按整个
  窗口铺满，已用比例与剩余空间一眼可见，并显示剩余 token 与上一次提示词缓存命中；下一次
  回复前先用会话记录估算。分区展开状态按应用记忆。
- `⌘F`（或命令面板里的 `search.find`）打开对话内查找：命中项用 CSS Custom Highlight API
  绘制，React 看不到注入节点；查找条用 Enter / Shift+Enter 逐个跳转，把当前命中滚入视野，
  关闭时清理注册表。
- 检查器分隔条可在 280 px 到窗口 62% 之间拖动，双击恢复 330 px 默认值。宽度与当前面板标签
  存入应用设置，重启后原样恢复。
- 侧边栏分隔条可在 200 px 到 `min(420 px, 窗口 34%)` 之间拖动，双击恢复 268 px 默认值。
  宽度写入应用设置的同一个 `layout` 块，因此整个三栏框架重启后不变。
  标题栏的折叠按钮（`⌘⇧S`）会把侧边栏收到零宽、保留左侧活动栏，按钮与 macOS 红绿灯同在
  46 px 标题栏的中轴上，折叠状态随 `layout` 一起持久化。活动栏的 Conversations 遵循活动栏
  惯例：单击切换侧边栏开合，侧栏隐藏时图标变暗；双击等于两次切换，最终布局保持不变。
- 窗口变窄时是折叠而不是挤压：会话侧边栏在 1120 px 收起，检查器在 1040 px 跟进，对话列
  始终保持可用宽度；回到 1200 / 1100 px 时再展开，阈值成对所以拖动时不会闪烁。手动开关
  优先，直到窗口下一次跨过该面板的恢复阈值。窗口本身最小 900 × 680 px。对话列保留 380 px
  下限：两侧面板过宽时先压缩检查器、再压缩会话侧栏，各自停在 280 / 200 px 的下限，不会把
  对话挤成一条竖排文字。标题栏右侧的检查器开关与左侧拥有一致的关闭入口；收起只做布局折叠，
  面板保持挂载，浏览器访客页的
  页面与 JavaScript 状态不会因为隐藏/恢复而重建。手动开合与宽度复位使用 240 ms ease-out
  阻尼；拖拽和窗口实时缩放保持 1:1 跟手，`prefers-reduced-motion` 下直接切换不播放动画。
- 在输入框输入 `@` 会打开基于 provider 的上下文菜单（默认工作区文件），附加 chip，并把解析后
  的内容随提示词一起发送。会话标题与回放记录会隐藏元数据信封。空的 `@` 只浏览浅层项目文件
  而不是把整棵树倒出来，点文件需要显式搜索才会出现。
- 图片可以粘贴、拖拽或从输入框附件菜单添加。最多四个 PNG/JPEG/GIF/WebP（每个 8 MB）作为
  Pi 图片块发送，在用户回合中显示缩略图，并在重新加载时从会话记录恢复。
- 回合运行中输入的提示词会停靠在输入框上方的堆叠队列里，对话流保持干净，真正发出时才以
  普通气泡落在末尾。每行在带图时显示附件缩略图，右侧提供 `Steer`、删除和 `…` 菜单（放回
  输入框编辑 / 移除）；悬停时行首图标变成拖拽把手，可调整顺序，托盘与 Pi 的 FIFO 同步。
  `⌘↵` 或点 `Steer` 则把消息插入当前回合：Pi 在当前工具调用结束后交给模型，气泡带一行
  小号 `Steer` 标记就地出现，读起来是一次连续对话而不是另起一段回复。`Esc` 停止当前回合
  并丢弃仍在排队的消息。
- 输入框为每个会话保留独立草稿：在 A 中输入、切到 B 会显示 B 自己的文本，草稿经短防抖写入
  应用设置，因此退出/重启后未发送的文本仍在。草稿有上限（50 个会话，每个 2 万字符）。
- 在输入框输入 `/` 会列出插件命令，支持模糊过滤与方向键导航；`/files.open README.md` 会把
  尾随文本作为命令参数转发。
- `builtin.plan` 渲染内置 `todo` 工具，不再注册第二套计划工具。对话流保留一条折叠的
  `Plan · 当前步骤 · 完成/总数` 行，展开是清单；右上角 `chat.floating` 停靠区同时钉住当前
  会话的完整计划，两者不会重复。
- `builtin.delegate` 负责内置 `Agent` 工具的对话卡片。`@tintinweb/pi-subagents` 运行子 Pi
  会话，拥有自己的上下文窗口与会话文件，共享工作区、模型 provider 与技能，且不能再次委派。
  它的工具调用流式进入紧凑卡片，最终报告一键展开，因此大范围调研不会撑爆父对话。
- `builtin.agents` 把 subagents 的运行态通过公开的 `subagents:*` 事件总线镜像成输入框上方的
  活动条：运行中的智能体显示任务、耗时、实时 token 与工具数，第二行给出模型、思考等级与
  嵌套层级。点击一行会用只读抽屉打开子智能体自己的对话，复用主对话的消息 / Markdown /
  思考折叠 / 工具组渲染器，数据来自 `Agent` 工具指向的记录文件；运行中的子智能体会持续
  轮询，思考和工具卡片随产生实时出现。它本身也是 `chat.activity` 插槽贡献，不写死在应用
  外壳里。
- `builtin.harness` 在应用 profile 内加载六个普通 Pi 生态包——Subagents、Ask user question、
  Todo、MCP adapter、Processes 与 Fast search——并渲染 Ask、Process、Fast search 与 MCP
  卡片。Customize → Extensions 可在运行时逐包启停，并通过 Pi 公开包管理器从 npm、git 或
  本地目录安装更多扩展；禁用一个包会重建空闲会话，其工具与技能随之消失。同一页还负责只读的
  Pi profile 资源清单：解析后的包目录，以及本地扩展、技能、提示词与主题目录；Settings 的通用
  与工具页因此不再重复展示资源。
  `ask_user_question` 在输入框上方打开一张带标签页的卡片，而不是每题弹一次对话框：所有问题、
  选项描述与多选行一次可见，已答标签保留结果，底层仍是 Pi 的 `select`/`input` 顺序协议；
  `todo` 每回合只渲染最新一次调用的完整状态，重复更新不会重复铺开同一份清单。
- `builtin.automations` 调度提示词而不占用当前对话：每次运行在 `sessions/` 下创建新的子会话，
  其记录、工具调用与文件都是侧边栏里的普通会话。任务支持间隔、每日时刻或工作日、暂停/恢复、
  立即运行，并内联保留最后一次结果（或错误）。任务按工作区隔离，只在该目录打开时触发；
  前台回合进行时会推迟队列而不是交错执行。
- 对话卡片是插件插槽而非封闭集合：`builtin.changes` 通过 `chatBlocks` 认领 diff 卡片，禁用
  它就回退到外壳的普通工具卡片。
- 连续的工具调用与思考合并成一条 `Ran N steps` 组：先显示按工具组合推导的阶段短语，再以
  紧凑列表展示图标 + 工具 + 目标（编辑额外显示 `+1 -0`），只有真正的子步骤才缩进，思考行带
  自己的实时计时，展开一个组即可按需查看原始输出。
  运行中的 bash 命令在行下流式显示最后几行，完成后可从展开卡片复制。
  文件产物可在右侧检查器打开。检查器是标签页停靠区：每个 `right.panel` 贡献都有自己的标签
  并保持挂载；展开/收起按钮放在可横向滚动的标签条之外，面板变窄时不会压住标签文字。
  Explorer 的产物、预览标签与浏览器标签属于当前会话：切换会话时随之切换，
  切回来会恢复各自打开的文件与页面。Git 与终端 PTY 保持工作区级，因为它们描述的是仓库与
  进程，而不是某一个对话。
- Explorer 的 Artifacts 标签页把新建产物与编辑分开：智能体新建的文件才算产物，编辑已有文件
  归入 `Changed` 并显示 `+N -N` 行数；每行带文件类型图标、时间与所属目录（新文件另显示大小），
  最新新建图片提升为缩略图卡片。`Outputs`、`Changed` 与 `All` 三个筛选分别查看新建、编辑与
  全部文件，`All` 还包含读取与用户打开的文件；磁盘上已删除的
  路径会在下次刷新时被清理，不再留下幽灵条目。缩略图在主进程生成（位图走 `nativeImage`，SVG 直接转 data URL）并按
  mtime 缓存，重开面板不会重复编码同一张图。预览头新增 `Save a copy`（原生保存对话框 +
  `fs.copyFile`，会话内原文件不受影响），图片预览点击即可在“适应”与“原始尺寸”之间切换，
  方便看图表与截图。HTML 文件在目录右键菜单里提供 `Open in editor` 与 `Open in browser`，
  产物行和预览头也有同样的浏览器入口。本地预览使用 `file://` URL，相对路径的 CSS、脚本与
  图片可以直接加载；webview 只接受 http(s) 页面或 HTML 文件。
- 消息支持悬停操作：复制任意用户消息或回合的最终回复、编辑之前的提示词、重试某个回合。工具
  调用之间的助手过程性文字不显示页脚与复制按钮，因此不会留下大块空行。编辑会把提示词载入
  输入框并显示回退横幅；发送时调用 Pi 的 `navigateTree` 丢弃其后的所有回合，再发送编辑后的
  提示词，因此记录始终是单分支。每个完成的回合只报告一条聚合 token/成本行（该回合多次
  模型调用的输入/输出相加），运行中的 `Working · Ns` 行跟踪当前回合，状态栏保留上一回合的
  token。
- 模型还没写出任何内容就被停止的回合会保留提示词，并在回合末尾显示一条紧凑的
  `本回合已中断 · 重试` 行，空白区域同时就是继续执行的入口。提供商失败保留内联错误卡，并在
  卡片上直接提供重试；用户主动停止不会被当作错误。
- 会话列表按项目分组，会话行只保留两行（标题、消息数与时间），不再插入日期分组。钉住的会话
  排在自己项目的最前面。悬停才会出现固定、归档与 `更多操作` 菜单；重命名、导出 Markdown 与
  删除收进菜单，行高不会跳动。运行中的会话在标题前显示脉冲圆点，长标题不会与状态文字互相
  遮挡。新会话在第一条提示词记录时就出现，早于 Pi 在回合结束时落盘会话文件。
- 会话可以并行运行：每个活跃会话持有自己的 Pi 引擎，新建或切换会话不会再销毁正在流式输出的
  引擎。后台回合照常产生工具调用并写进自己的 transcript，侧栏保持运行圆点；切回来时直接回放
  该引擎的 state，不需要重载。后台引擎空闲三十分钟后释放，需要时再从会话文件重建。
- 跨项目切换不再重启 Pi：外壳只切换工作区级服务（cwd、文件树、Git、终端、设置），每个引擎
  保留自己启动时的目录和回合。直接打开另一个项目的会话就是一次引擎切换（复用热引擎时为个位数
  毫秒），侧栏继续在该项目的会话行上显示运行圆点；每个项目还会记住上次查看的会话，普通切换
  目录会直接落到那里。
- 重新打开历史会话时先从会话文件渲染 transcript（实测 5–9 ms 就能看到正文），资源加载器与
  `AgentSession` 在后台完成启动；此时立刻发送第一条消息会等待启动完成，不会报错。
- 同目录的并行会话只在真正撞车时提醒：两个运行中的会话在本轮里写了同一个路径，侧栏会给项目
  加上警示标记，并弹一次带文件名的 toast，提示用 worktree 做隔离。历史回合的编辑不会触发，
  同一个文件与会话对也会节流。
- 切换会话会保留阅读位置：视口顶部的消息及其偏移按会话保存，回来时落在同一段而不是实时尾部。
  回合流式输出时仍会跟随尾部。
- 侧边栏树由插件拥有：`builtin.sessions` 渲染新建会话行、搜索框与每个最近目录的会话；
  `builtin.workspace` 只提供 `Projects` 分组头（计数、添加目录）。切换通过
  `workspace` 事件重载文件树与 Git
  面板并持久化最近列表，但不触碰正在运行的 Pi 引擎，所以原目录里的回合会继续流式输出。命令面板里的
  `/workspace.switch <path>` 做同样的事。下次启动重新打开最后的工作区（`PI_WORKBENCH_CWD`
  仍优先），不存在的目录会在展示前从最近列表剔除。
- `Mod+Shift+O` 打开跨项目会话切换器：所有最近项目的会话汇总成一个可模糊搜索的列表，运行中的
  回合带脉冲点排在最前，后台完成保留绿/红标记，每行显示项目名与时间；回车即可一步切换工作区
  与会话。
- `/workspace.worktree feat/login` 会在
  `<appData>/worktrees` 下基于新分支创建链接的 `git worktree`，然后把整个工作台切进去。含 `/`
  的分支名原样保留（`feat/login`），其他名字变成 `worktree/<slug>`，路径片段会被清洗；游离
  HEAD 或已存在的分支会被 toast 拒绝，而不是留下半个目录。worktree 归属于某个检出而不是全局
  `Projects` 头，因此侧边栏不再常驻 worktree 入口；服务层仍可列出与删除已链接的 worktree。
- 启动应用会重新打开你退出时的会话：活动会话 id 存在应用设置里，只有 Pi 仍为该工作区列出它
  时才恢复，记录从会话文件回放。新建会话或切换工作区会立即更新指针。
- 窗口大小、位置与最大化标记在重启后保留（应用数据旁的 `window-state.json`）。保存的边界会
  被限制到最小尺寸；若没有任何当前显示器与之相交则丢弃，因此拔掉外接显示器不会把窗口留在
  屏幕外。
  拖动窗口边缘时外壳会压平装饰渐变并暂停环境动画，浏览器也只在宽度真正变化时才重算缩放。
- 空对话状态是可操作的，而不是装饰：它列出最近会话，回访用户一键继续，不必去侧边栏翻找。
  工作区存在于侧边栏项目树中，而不是在首页重复一遍。
- Git 面板显示分支跟踪、暂存/工作区文件及逐文件 diff、stage/unstage、提交（`Cmd+Enter`）与
  最近提交，全部通过插件服务完成。
- 内置浏览器面板把页面加载在 `<webview>` 沙箱 guest 中，并为每个页面暴露 Chrome DevTools
  Protocol 会话：`browser_eval`、`browser_snapshot`（可访问性树）、`browser_click`、
  `browser_type`、`browser_screenshot` 与原始 `browser_cdp` 都是智能体工具。标签可独立打开、
  切换与关闭，各自保留历史与 CDP target，`browser_tabs` 会列出它们并标记当前页。
  `browser.open` 打开新标签而不是替换正在阅读的页面；当智能体在用户还没碰浏览器时请求 URL，
  `browser_navigate` 会聚焦面板并自行打开第一页。设置 `PI_WORKBENCH_CDP_PORT` 可对外暴露
  本地远程调试端点，供外部工具使用。
  标签按“项目 + 会话”分区：切换项目会先清掉上一个项目的页面，再由新会话恢复自己的标签；
  后台项目的智能体不能操作当前屏幕上那个项目的浏览器面板，截图也只落在当前项目的
  `.workbench/browser-shots`。
  右侧面板宽度就是页面视口：标签页默认 100%，加载、缩放面板与切换标签都不会自动改变比例，
  固定宽度的仪表盘就是比面板宽并横向滚动。缩放是每个标签自己的控件，只作用于 webview
  访客页（`setZoomFactor`），不影响工作台界面。`Fit to panel width` 是需要手动勾选的
  可选能力：只对确实溢出的布局量一次并缩小（Chromium 最低 25%），不会在每次加载时先把
  页面拉回 100% 再缩。`⋯` 页面菜单与
  应用其他菜单同构：页内查找、打印、带重置的缩放步进、`Fit to panel width` 勾选、截图与
  DevTools。面板右上角的展开按钮会把检查器变成整窗视图，且不会卸载面板状态。全屏时对话
  变成底部浮层：收起状态只保留输入区，点标题条即可把对话记录展开在页面上方，不打断阅读。
  工具栏里的对话气泡按钮会在页面内启用元素拾取：悬停时用蓝框标出元素并显示标签、尺寸、
  颜色与字体，点击弹出内联评论胶囊，回车后在元素角落落下带序号的标记。底部浮条显示标记
  数量，可清空或发送；发送时会截图、退出拾取并把结构化消息交给智能体（选择器、按页面数据
  加引号的元素文本、每条评论与截图路径）。`Esc` 退出，页面导航会重置拾取状态，每个标签
  各自保留自己的批注。
  页面被缩放时，拾取层会在页内反向补偿这个缩放：评论胶囊、输入框与序号标记
  在检查器最宽和最窄（页面已到 Chromium 25% 渲染下限）时保持相同的屏幕尺寸。
  截图卡片可以从标题条折叠；当智能体在 `browser_screenshot` 之后用 `read` 读取同一文件时，
  截图卡整行消失，只保留 `read` 这一张图片预览，同一张图不会再出现两次。
  `browser_screenshot` 通过 CDP 按页面主内容（`main` / `article`、单层包裹容器或可见的
  顶层区块）加 24 px 边距裁剪截图，固定宽度卡片放在超高画布上时不再输出一张大面积空白的
  图。批注发送会显式使用 `mode: "viewport"`，因为页内标记属于当前可见画面。智能体截图前
  会先把 Browser 面板切到前台，隐藏的 guest 不会让 CDP 调用一直等待。
  对话里 Markdown 链接会直接在内置浏览器打开（按住修饰键则交给系统浏览器）；裸
  `localhost` / 回环地址默认使用 `http`，本地开发服务器可直接访问；自由文本会转换成 Bing
  搜索，而不是一个打不开的地址。
- 终端面板运行多个持久登录 shell（不是聊天界面），每个都有自己的 xterm.js 实例与 PTY
  （`node-pty`），因此提示符、颜色、全屏 TUI 程序与独立工作目录可以并存。标签可新增、切换、
  重启与关闭；关闭面板不会杀掉任何 shell。每个 PTY 随面板调整大小，字体族与字号在设置中修改。
  右键终端会打开原生终端常见的菜单：复制、粘贴、全选、清空回滚缓冲、重启 shell、按标签的
  只读模式（标签上会标注）以及新建/关闭终端；`⌘C`、`⌘V`、`⌘A` 无需菜单即可使用。分屏有意
  不做——独立 PTY 标签已经覆盖该需求。
- 输入框底部并排显示当前模型与思考等级，旁边是上下文计量：已用/窗口 token、百分比、思考等级
  与手动压缩。等级 chip 打开独立的紧凑等级菜单，不再复用模型选择器。计量弹层与
  `Compact conversation` 命令共用 `agent` 服务，会话太小时压缩会干净地拒绝。
- 压缩后，界面上已有的每个回合都会保留，并在准确的边界插入一条细线 **已压缩上下文** 标记，
  同时注明原因（手动、自动或超限）与被摘要的 token 数。恢复会话读取原始分支，因此模型看到的
  摘要视图与用户看到的历史不再互相矛盾。
- 会话历史（`⌘⇧H` 或侧边栏时钟）列出所有用户检查点。Rewind 移动对话指针、丢弃后续回合并把
  提示词放回输入框；Fork 把分支复制成新会话。磁盘上已经写入的文件有意保持不动。
- 每个回合都有文件检查点，并在回复末尾给出一张紧凑的结果卡：改动文件带 `+x −y` 与本回合
  合计，网页作为产物行（`打开` 进内置浏览器、也可交给默认应用）。回复里的 Markdown 图片
  （`![说明](./card.png)`）直接渲染在正文中，点击才打开带边框的浮层查看器（方向键翻页、
  `Esc` 关闭，背后的应用保持可见；有磁盘路径时提供保存副本与在 Finder 中显示），结果卡不再
  重复同一张图。产物是本回合新建的文件加上最终回复里引用的本地文件，所以脚本渲染
  出的 PNG 也会出现在产物列表；编辑已有文件保留在变更列表并显示 `+x −y`，浏览器
  截图等过程帧不会出现。右侧 Overview 的产物列表走同一套规则。标题栏提供 `查看变更` 与
  两步 `撤销`。代码仍留在工具卡里，结果卡只回答
  "改了什么、去哪看"。恢复会把每个路径还原到提示词发送时的内容（该回合新建的文件会被删除）。
  检查点随会话保存在应用
  profile 中，重启后仍在，上限为最近十个回合。变更面板仍显示相对会话基线的 diff，因此撤销
  一个回合不会抹掉更早的工作。
- Settings → Shortcuts 可编辑：为任意插件命令录制新组合键，写入前拒绝重复绑定，可重置为清单
  默认值，命令面板与全局按键处理无需重启即可生效。
- 全局搜索（`⌘⇧F`）在一个浮层中查询已保存的会话记录与工作区文件，按来源分组，显示文件行号，
  并把检查器跳到命中行。会话命中带项目名；打开时按需切换项目。会话在磁盘上扫描，工作区遍历
  会跳过构建产物、点目录与二进制文件。
- Settings → Capabilities 是管理器而不是只读面板：通过 Pi 的 `skillsOverride` 逐个启用/禁用
  技能，在应用 profile 的 `mcp.json` 中添加/开关/删除 MCP 服务器，并查看 Pi 与插件 provider。
  技能按来源分到横向页签并带实时计数：项目（`.pi` 与项目 `.agents`）、应用 profile、通用
  `~/.agents` 与插件；skills.sh 页签会搜索社区索引，并把 GitHub 上的技能装进应用 profile
  或当前项目的 `.pi/skills`，对登记过的安装支持 ETag 更新检查与二次确认卸载。
  MCP 编辑器提供 Form 与 JSON 两个页签：Form 用终端风格命令加 `env` 行，或 URL 加
  `headers`，并可填超时；JSON 接受完整 `mcpServers` 文档、名称映射或单个具名条目，并原样保留
  `oauth`、`exposure`、`cwd` 等 Pi 原生字段。Pi 不支持 legacy SSE，因此传输只提供 Command
  与 HTTP，遇到 SSE 会在表单内联报错而不是写入一个连不上的服务器。MCP 改动在下一个会话生效。
  已连接的服务在条目下方显示「N 个工具」，展开即可看到 Pi 实际注册的 `mcp__<server>__<tool>`
  名称与一句话说明；Pi 在后台连接，页面会用几次短轮询把刚连上的列表补齐。
- 新 profile 会在 `mcp.json` 中预置 HTTP 的 `exa` 服务器（`https://mcp.exa.ai/mcp`）。它就是一个
  普通条目：可以像其他服务器一样停用或删除，删除后下次启动不会再自动加回来。
- Providers 无需重启即可管理模型端点：添加 OpenAI 兼容、OpenAI Responses、Anthropic Messages
  或 Google Gemini 端点。URL 与密钥有效后自动从 `/models` 拉取目录并以 chips 呈现，失败时可手填；
  每个 chip 可标记视觉/推理能力，端点品牌图标按名称或地址自动匹配并可搜索选择
  （`@lobehub/icons`，144 个品牌）。同一套编辑器既作为侧栏浮层
  （Customize → Providers），也内联在 Settings → Providers。内置 `workbench` 网关与 Pi 原生
  provider 作为只读系统条目保留在列表中。每个模型行都会重复视觉/推理标记并显示上下文窗口；
  选中后立即切换当前会话，同时成为新会话的默认模型。编辑器里的上下文窗口只作兜底：
  模型自带窗口时以模型为准，引擎不会用 128k 覆盖已知模型参数。
- 打包版在没有本地网关之外的任何 provider 时，会弹一次三步引导并直接交接到这个编辑器；
  保存第一个 provider 后会自动选中它的第一个模型。源码启动不自动弹，避免阻塞定向测试脚本
  （需要时用 `PI_WORKBENCH_ONBOARDING=force`）。
- 窗口失焦或最小化时 Pi 回合结束会发桌面通知；点击通知会恢复窗口并直接打开那个会话，
  必要时自动切换项目。后台跑完的会话在侧边栏保留绿色（完成）或红色（失败）圆点，
  打开后清除；项目分组收起时在项目行显示计数，macOS Dock 角标同步总数。全局开关与“仅在失焦时”规则都在
  Settings → General。
- Settings → Appearance → Layout 像 VS Code 的布局菜单一样整块开关区域：活动栏、会话侧边栏、
  检查器与状态栏。可选的岛屿布局会给每个区域加上间距与圆角；全部面板关闭后，对话会占满窗口。
- Explorer 预览可以在 Finder 中定位、重命名与删除文件及文件夹；产物记录会跟随重命名并丢弃
  已删除条目，陈旧路径不会残留。
  记忆是内置插件，从活动栏打开的是一个 wiki 而不是日志列表：全局偏好归在 **Global** 组，
  项目记忆按侧边栏里的项目文件夹名分组，一眼就能看出属于哪个工作区；项目从侧边栏移除后
  对应分组随之消失，重新加回若仍有记忆则再次出现。右栏是整页详情，完整展示事实内容、
  类别、来源与时间，并在同一位置直接查看只读的全局与项目 `AGENTS.md`，不再跳去文件树。
  编辑也在右栏完成——标题、正文、分类都能改，`⌘↵` 保存。两个作用域都以带预算的
  `<workbench-memory>` 信封注入，并可独立关闭。回合结束且会话空闲后，由当前模型从用户/助手
  文本（绝不含工具输出）提炼最多三条长期事实，
  过滤密钥形态后写入 `source: auto` 条目。不引入 embedding、SQLite 索引或云同步。
  详见 `docs/memory.md`。
- 会话、文件/产物、设置、主题、命令面板、插件管理器与模型都是内置插件。外壳本身没有硬编码的
  功能按钮。
- 插件可以贡献 UI 插槽、命令与快捷键、主题、智能体工具、provider 与技能。安装、启用/禁用与
  卸载都在运行时完成，无需重启。
- Pi 的 `codemode` 工具默认开启：模型可以在一次 QuickJS 脚本里批量调用工具，只有脚本输出
  进入对话。它以 `+codemode` 追加到默认工具集，不会替换 read/bash/edit/write 与内置扩展工具。
- Pi 原生扩展、技能、MCP、Pi 主题与自定义 provider 继续通过公开 SDK 资源加载器加载。原生配置
  以只读方式复制进应用 profile。
- 智能体默认拥有完全访问权限。一层窄边界护栏会拦截明显的破坏性命令，例如 `rm -rf`、递归
  `chmod`/`chown`、`sudo`、`mkfs` 与裸磁盘写入，并在对话中请求内联确认。
- 渲染层使用插件贡献的主题 token。默认主题 GitHub Light：纯白画布、GitHub 蓝色强调色与 diff
  绿/红，对齐 Codex 应用。Carbon Ember 仍作为近黑中性画布、暖象牙色文字与柔和绯红余烬光晕的
  深色主题保留。插件主题实时生效，GitHub Dark 对齐 Codex 应用的 `#0d1117` 配色。
  外观页还会按需扫描 Ghostty 与 herdr 的主题目录（标准 Ghostty 安装下约 857 套调色板），
  支持按浅色/深色筛选，并把 ANSI 调色板转换为工作台 token（ANSI 黑色按墨色处理，浅色主题的代码块与卡片保持浅底）。另外内置了
  18 套常用 Ghostty 调色板，没装 Ghostty 的机器也能直接用 Catppuccin、TokyoNight、Gruvbox、Nord、Dracula、Kanagawa、
  Rose Pine、Solarized、Everforest、Ayu 与 Vesper；
  界面字体族可自定义并自动补齐中文字体回退，可搜索的字体选择器直接列出本机已安装字体（`queryLocalFonts`）；
  终端字体同样可选任意等宽字体，检测用 Canvas 等宽探测，只写字体名时保留 Nerd Font 回退；
  文件预览与编辑器的代码也复用该字体（字号仍只作用于终端）。
  状态栏切换器会搜索同一份目录（内置、插件与 Ghostty 分组展示），外观页则实时绘制工作台缩略预览，
  不关闭设置也能看到主题效果。

## 快速开始

```bash
cd ~/wanderpilot
pnpm install
pnpm rebuild:native   # 针对 Electron 43 重建 node-pty（pnpm package 也会做）
pnpm build

export OPENAI_BASE_URL=http://127.0.0.1:3425/v1
export OPENAI_API_KEY=magpie
pnpm dev
```

`pnpm dev` 会从 `.workbench/runtime` 启动一份 clonefile 复制的 Electron bundle，并把
`CFBundleName` 改为 Pi Workbench——macOS 的应用菜单标题取自运行中的 bundle，而不是菜单模板。
因此开发态的菜单栏同样显示 **Pi Workbench**，应用菜单里也有 **设置…**（⌘,）。打包产物则
由 `Info.plist` 提供同名。

`pnpm dev:hidden` 用 `PI_WORKBENCH_HIDE_INTERNALS=1` 启动同一份开发构建，不用打 DMG 就能
预览分发视图（不显示内置插件、随包扩展与运行环境信息）。

内置 Models 插件注册一个名为 `workbench` 的 OpenAI 兼容 provider，默认模型是
`qoder/dfmodel`。网关暴露的任何模型都可以在输入框的模型选择器中选择。该 provider 内置了
本地字面量 key（`magpie`）与 URL，因此从 Dock 启动、没有 shell 环境时也能工作。Pi 的
`unknown/unknown` 占位模型会被选择器过滤，且绝不会被持久化为首选模型；如果网关 provider
被禁用，应用回退到第一个真实模型，而不是显示 `unknown`。

更多端点放在 Customize → Providers。它们保存在应用数据目录下的插件 store 中，激活时注册，
停用或删除后立即从运行中的会话移除。

常用环境变量：

| 变量 | 含义 |
| --- | --- |
| `OPENAI_BASE_URL` | OpenAI 兼容网关地址 |
| `OPENAI_API_KEY` | 网关 key |
| `PI_WORKBENCH_DATA_DIR` | 应用私有数据目录（默认：Electron `userData/workbench`） |
| `PI_WORKBENCH_CWD` | 展示给 Pi 的工作区 |
| `PI_WORKBENCH_NATIVE=off` | 跳过 `~/.pi` / `~/.agents` 原生发现，用于隔离测试 |
| `PI_WORKBENCH_HIDE_INTERNALS=1` | 在非 DMG 环境强制使用分发视图（隐藏内置插件 / 扩展） |
| `PI_WORKBENCH_SHOW_INTERNALS=1` | 打包版仍显示内置插件与扩展 |
| `PI_WORKBENCH_GATEWAY_URL` | 覆盖 Models 插件使用的 provider URL |
| `PI_WORKBENCH_GATEWAY_KEY` | 覆盖 Models 插件使用的网关 key（默认 `magpie`） |

如果 Electron 的安装脚本被网络阻塞，可以显式下载二进制：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
```

`pnpm package` 使用同一个下载器。如果网络访问 `github.com` release 资源超时，也可以加镜像前缀：
`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ pnpm package`。

## 架构

```text
Electron main
  WorkbenchCore
    PluginHost  ── 发现插件、校验清单、持有状态与主题
    PiEngine    ── 持有 AgentSession、ModelRuntime、DefaultResourceLoader
    IPC         ── bootstrap、会话、文件、主题、插件、命令、agent

Electron renderer
  App shell     ── 标题栏 / 分栏 / 输入框 / 状态栏 / 浮层宿主
  PluginRuntime ── 暴露给插件 UI 的服务与事件总线
  Slot host     ── 导入 piw-plugin://<plugin>/<entry>，调用 mount(root, api)
```

主进程暴露带路径约束的 `piw-plugin://` 特权协议。插件 UI 以 ES module 加载并挂载到指定插槽。
卸载时调用 `mount` 返回的 disposer 并清空 DOM。损坏的插件渲染内联兜底界面，而不是拖垮整个
工作台。

由于该协议只提供原生 ESM，导入 npm 包的插件入口会声明 `build/<name>.mjs`，由
`scripts/build-plugins.mjs`（esbuild，代码分割）打包。两个渲染库都遵循这一约定：
`@pierre/diffs` 用于变更卡片与审查，`@pierre/trees` 用于工作区浏览。

详见 [docs/architecture.md](docs/architecture.md) 与 [docs/pi-integration.md](docs/pi-integration.md)。
整页界面的视觉契约（页头、留白、分区、按钮）统一在
[docs/ui-conventions.md](docs/ui-conventions.md)；新增页面复用
`plugins/builtin/shared/page.mjs`，不要各自复制页头 CSS。

## 插件 API

契约集中在一个地方：`packages/plugin-api`。

```json
{
  "id": "example.focus",
  "name": "Focus Studio",
  "version": "0.3.0",
  "apiVersion": "1.0",
  "main": "main.mjs",
  "capabilities": ["fs", "agent", "secrets"],
  "activationEvents": ["onStartup", "onCommand:focus.start"],
  "contributes": {
    "commands": [{ "id": "focus.start", "title": "Start a focus block", "keybinding": "Mod+Alt+F" }],
    "ui": [{ "id": "focus.hud", "slot": "chat.aside", "entry": "ui/hud.mjs", "order": 10 }],
    "chatBlocks": [{ "id": "focus.diff", "entry": "ui/diff.mjs", "tools": ["write", "edit"] }],
    "context": [{ "id": "files.workspace", "title": "Workspace files", "entry": "ui/context.mjs" }],
    "themes": ["themes/botanical.json"],
    "skills": ["skills"],
    "configuration": {
      "properties": {
        "duration": { "type": "number", "default": 25, "minimum": 1, "maximum": 180 },
        "mode": { "type": "string", "enum": ["light", "deep"], "default": "light" }
      }
    }
  }
}
```

插槽：`titlebar.right`、`sidebar.header`、`sidebar.primary`、`sidebar.bottom`、`chat.header`、
`chat.aside`、`chat.floating`、`composer.actions`、`right.panel`、`statusbar.left`、
`statusbar.right`、`overlay`。

`chatBlocks` 条目可以按 Pi 工具名（`tools`）或自定义块名（`block`）认领对话卡片。未匹配的项
回退到外壳，因此渲染插件可以在运行时移除而不丢记录。

插件主代码可用的核心能力包括命令、通知、浮层、插件作用域数据、会话、主题循环、插件生命周期、
agent prompt/abort、智能体工具注册、模型 provider 注册、插件作用域 `secrets`（主进程
0600 profile 文件、不碰系统钥匙串）与声明式 `settings`。UI 入口获得同样的服务，外加文件访问、设置、命令调用、
插件 store、密钥写入、事件订阅与格式化辅助函数。

`activationEvents` 支持 `onStartup`、`onCommand:<id>` 与 `workspaceContains:<path>`。只声明惰性
事件的插件启动后为 `inactive`：清单里的 UI、主题和命令仍然可见，主模块首次使用时才加载。
`contributes.configuration` 让宿主按 schema 自动渲染、校验并按工作区保存设置，不必每个插件
自己画设置页。

清单之外的扩展点：

- `ctx.rpc.handle/invoke/emit/on` 与 `api.rpc.*` 提供插件自己的主进程↔UI 通道；
  `ctx.exports.provide/consume` 让插件之间共享只读值。安装型插件在 worker 中运行，载荷必须
  可结构化克隆。
- `engines.workbench` 与 `extensionDependencies` 声明版本范围与激活顺序；依赖缺失、被禁用或
  激活失败都会让插件停在 `error` 并给出原因。
- `ctx.ui.pick/input/confirm` 与 `ctx.ui.clipboard` 使用宿主弹层和剪贴板，命令插件不必为了
  一个输入框自建面板；需要完整界面时用 `api.ui.openPanel({ entry })` 打开插件自有面板，
  `ctx.notify({ actions })` 可以给 toast 挂命令按钮。
- `contributes.menus` + `when` 把命令挂到宿主右键菜单（文件树已接入）；
  `contributes.fileViewers` 与 `contributes.artifactRenderers` 可按扩展名/MIME/产物类型接管
  文件预览与产物行，并按 `priority` 排序。
- 注册表条目支持 `minAppVersion`、`apiVersion`、`capabilities`、sha256 `checksums`、
  `signature` 与 `changelog`；安装前校验版本并在复制前逐个文件核对哈希。

安装型插件的主模块运行在 Electron `utilityProcess`，保留完整 Node 权限；内置插件仍在主进程内。
worker 崩溃、退出或未捕获异常时，宿主只把该插件标记为 `error` 并撤下贡献，不会停掉工作台。
UI 运行时错误按 `piw-plugin://` 栈归属，安装型插件一分钟内三次失败会自动禁用。

`ctx.log`（debug/info/warn/error）、`ctx.output.createChannel()` 与 `ctx.ui.progress()` 共用每插件
的环形缓冲，Customize → 插件页直接提供 Reload 与日志面板；`ctx.watch()` 监听工作区 glob，
`ctx.services.auth.oauth()` 通过系统浏览器完成 PKCE 授权。加载失败的插件有独立错误页
（错误信息、堆栈、插件目录、能力与实时日志）；清单可用 `plugin.nls.json` + `%key%` 占位符
按语言本地化展示文案。

完整说明：[docs/plugin-api.md](docs/plugin-api.md)。从空目录开始写插件的分步教程见
[docs/plugin-development-guide.md](docs/plugin-development-guide.md)。
与 dsh / Cordis 插件体系的对照、导入器覆盖范围与不可兼容之处见
[docs/plugin-systems.md](docs/plugin-systems.md)。

### 内置插件

| 插件 | 贡献 |
| --- | --- |
| `builtin.rail` | 最左活动栏：会话、搜索，以及分别打开设置分区的插件/技能/MCP |
| `builtin.sessions` | 新建会话行 + 项目优先的会话树（点项目行切换、行首箭头展开、跨项目打开），创建/重命名/删除，从列表移除项目（不动磁盘与会话记录），带运行态/待处理标记与模糊搜索的跨项目会话切换器，带 rewind/fork 的历史浮层，`Mod+N`、`Mod+Shift+H`、`Mod+Shift+O` |
| `builtin.workspace` | `Projects` 分组头：项目计数与唯一的添加目录按钮；项目切换由会话树承担，`workspace.switch` / `workspace.open` / `workspace.worktree` |
| `builtin.files` | 产物记录、工作区浏览（`@` 上下文 provider）、带换行的文件预览、快速打开（`Mod+P`）、右侧面板 |
| `builtin.git` | 分支跟踪、暂存、逐文件 diff、提交；最近提交可展开查看作者、文件统计与 patch |
| `builtin.browser` | 沙箱 webview 标签、逐标签 CDP 工具、DevTools、截图 |
| `builtin.terminal` | 多个持久 PTY 标签（xterm.js），新增/切换/关闭、重启/清屏、字体设置 |
| `builtin.settings` | 活动栏底部入口与作者头像快捷入口 + 六个设置分区：通用、外观、模型来源（唯一的 Provider 管理面：添加/导入/接管原生项/编辑/测试/启停/移除，按 Provider 分组、可搜索的模型目录，模型行可直接跳到上下文参数）、工具、快捷键、关于（标注作者）；`Mod+,` |
| `builtin.customize` | 全窗口 Customize 页：插件、技能、扩展、MCP 的计数、搜索、启用/删除、MCP Form/JSON 编辑器与安装表单；插件列表以英文清单名为主标题、本地化名称为副标题；分类 Registry 支持一键安装，已安装条目同样带启用开关；插件错误页可「让 Agent 修复」（新开会话）；`customize.plugins` / `customize.skills` / `customize.extensions` / `customize.mcp` |
| `builtin.themes` | 23 套主题（GitHub Light/Dark、Carbon Ember、Paper Ink、Tidepool，外加 18 套精选 Ghostty 调色板）与可搜索的状态栏主题切换器（覆盖内置、插件与 Ghostty 目录） |
| `builtin.palette` | 命令面板浮层，`Mod+K` |
| `builtin.search` | 会话 + 工作区全文搜索浮层（`Mod+Shift+F`），带项目标签与跨项目打开，外加对话内查找（`Mod+F`） |
| `builtin.plugins` | 打开 Customize → Plugins 的 `Manage plugins` 命令，没有独立可见界面 |
| `builtin.models` | 上下文计量、思考等级、`Compact conversation`；`workbench` 开发网关只在源码运行或显式设置 `OPENAI_BASE_URL` / `PI_WORKBENCH_GATEWAY_URL` 时注册，打包版从零 provider 起步并交给首次引导 |
| `builtin.providers` | 设置 → 模型来源（以及首启引导）背后的 Provider 引擎：四种协议、按来源（Pi / opencode）分组且可逐来源勾选导入、导入即复制并保留来源标记（原生项一键接管为可编辑，支持显式「从来源更新」而不是隐式跟随）、自动拉取的模型 chips（视觉/推理标记）、可搜索的来源图标、支持 `128k`/`1m` 写法与预设 chips 的上下文/输出上限（可逐模型覆盖）与实时重新注册；不再有第二个 Provider 页面需要同步 |
| `builtin.onboarding` | 打包版首次启动的三步提供商引导；主按钮打开 Provider 编辑器，保存的第一个 provider 会成为默认模型 |
| `builtin.changes` | 内联 diff、状态栏变更 chip、键盘驱动的审查浮层、`Mod+Shift+G` |
| `builtin.plan` | 由 todo 驱动的折叠计划卡与右上角浮动计划停靠区 |
| `builtin.delegate` | 内置 subagents 包的 `Agent` 对话卡片 |
| `builtin.agents` | 输入框上方的子智能体状态条（任务、耗时、token、工具数与子对话抽屉） |
| `builtin.harness` | 内置 Pi 生态包（Subagents / Ask / Todo / MCP / Processes / Fast search）与 Ask / Process / Search / MCP 紧凑卡片 |
| `builtin.processes` | 输入框上方常驻的进程状态条：实时列表、合并输出、启动/停止/清理，跟随当前会话；与 composer 同宽对齐，stdout/stderr 同色（普通访问日志不会看起来像报错） |
| `builtin.scripts` | 输入框上方的脚本卡片：扫描工作区根目录以及 `workspaces` / `pnpm-workspace.yaml` 包的 `package.json`，识别 pnpm / npm / yarn / bun，并在该包目录里通过进程条运行脚本 |
| `builtin.widgets` | `show_widget` 智能体工具：沙箱 iframe 中流式渲染 HTML/SVG，按绘制内容收缩、760×440 内联预览、最大化、截图复制与独立 HTML 导出 |
| `builtin.overview` | Overview 环境栏：Session、Changes、Repository、Artifacts、Local servers、Usage |
| `builtin.plugin-dev` | 只带技能的插件：随应用分发 `plugin-development` 技能，让 agent 用插件扩展工作台（自举开发） |

## 示例插件

`plugins/example-focus` 是一个第三方风格插件，覆盖当前完整契约：清单/UI 本地化、
设置 schema、命令、UI、文件右键菜单、主题、技能与智能体贡献：

```text
plugins/example-focus/
├── plugin.json                 # 清单：engines、capabilities、激活事件、配置、贡献
├── plugin.nls.json             # 英文 + 中文清单文案
├── main.mjs                    # 命令（ctx.settings + ctx.i18n）、focus_note 工具、focus-lab provider
├── themes/botanical.json       # 自定义浅色主题
├── skills/focus-coach/SKILL.md # Pi 技能
└── ui/
    ├── hud.mjs                 # chat.aside 插槽
    ├── chip.mjs                # statusbar.left 插槽
    ├── composer.mjs            # composer.actions 插槽
    ├── locales.mjs             # 共享中英文词典
    └── shared.mjs
```

从 Customize → Plugins → Registry（`Focus Studio`）安装，或在本地安装表单中指向
`plugins/example-focus`。它贡献：

- UI：`chat.aside` 中的专注 HUD、一个状态 chip 与一个输入框动作。
- 命令：`focus.start`（`Mod+Alt+F`）与 `focus.reset`。
- 菜单：文件树右键的 `Start a focus block with this file`（仅 `.md`）与 `Reset focus block`。
- 主题：Botanical Study。
- 智能体：`focus_note` 工具、`focus-lab` provider 与 `focus-coach` 技能。
- 设置：`duration`（1–180 分钟）、`label` 与 `notify`，由 Customize 自动渲染表单。
- 本地化：清单占位符、UI 词典、主模块通知与注册表 `nls` 覆盖都跟随当前语言。

## 验证

以下命令都在仓库根目录执行。

会话切换保持在快路径：会话清单按文件指纹缓存，恢复的 transcript 只引用历史
工具图片而不再每次重传 base64，历史会话把 Pi 扩展/包扫描延迟到首条消息。已经
启动过的会话切回绘制 16–33ms，跨项目冷恢复约 80ms 上屏。

| 检查 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `pnpm lint` | 通过（仅有警告） |
| `pnpm test` | 104 个文件，701 个用例通过 |
| `pnpm build` | main/preload/renderer 构建到 `apps/desktop/out` |
| `pnpm package` | 未打包应用位于 `release/mac-arm64/Pi Workbench.app` |
| `pnpm e2e` | `E2E PASS` |
| `node scripts/smoke-packaged.mjs` | `PACKAGED E2E PASS`，27/27 内置插件，打包版 diff 卡片 + 回滚已验证 |
| `node scripts/check-packaged-plugin-i18n.mjs` | 打包版中文下列表 27 个插件、无 `%key%` 占位符，名称与描述为中文 |
| `node .workbench/i18n-check.mjs` | `i18n check passed`，中英实时切换已验证 |
| `node scripts/check-composer-menu.mjs` | 思考等级菜单独立打开，模型选择器不再复用 |
| `node scripts/check-browser.mjs` | webview 页面、CDP、多标签与终端检查通过 |
| `node scripts/check-browser-shot-crop.mjs` | 超高页面中的居中卡片被裁成内容截图；viewport 模式保留完整可见画面 |
| `node scripts/check-providers.mjs` | 设置 → 模型来源：自动拉取 chips、视觉标记、图标选择、保存/停用/启用/删除均通过（本地网关），含逐模型上下文/输出覆盖 |
| `node scripts/check-provider-import.mjs` | Pi 与 opencode 配置在用户主动导入前不注册；候选按来源分组、可关闭某个来源，导入后模型与密钥一并复制；原生 Pi 项可接管并编辑逐模型参数，来源更新是显式动作；opencode 新旧两种 schema 都能识别 |
| `node scripts/check-resource-ia.mjs` | 通用页为应用级作用域、工具页不再重复资源、扩展页显示 6 个包目录与 0 个本地扩展文件 |
| `node scripts/check-github-theme.mjs` | GitHub Light/Dark 应用成功，画布颜色与截图已验证 |
| `node scripts/check-theme-switcher.mjs` | 状态栏切换器分组展示内置/插件/Ghostty 调色板、可搜索扫描结果，并让外观页选中卡片与实时预览保持同步 |
| `node scripts/check-plugin-catalog.mjs` | 插件列表以英文清单名为主、中文为副标题；插件市场开关可停用并重新启用已安装条目 |
| `node scripts/check-example-focus.mjs` | 安装后的 Focus Studio 显示英文主名 + 中文副标题、中文配置项，并把 `ctx.i18n` 通知从「25 分钟」切到「25 minutes」 |
| `node scripts/check-overview-context.mjs` | Overview 的 Session 指标与 Usage 拆分（系统/工具/技能/记忆/文件/工具结果/会话），整窗进度条、剩余 token 与 91% 缓存命中，截图 `docs/evidence/233-overview-context-usage.png` |
| `node scripts/check-sessions-sidebar.mjs` | 项目分组、两行会话行、hover 操作与更多菜单（重命名/导出/归档）已验证 |
| `node scripts/check-responsive-layout.mjs` | 1440/1100/1000/1250 px 折叠、手动收起/恢复检查器、900 px 窗口最小宽度 |
| `node scripts/check-layout-settings.mjs` | 布局开关、岛屿模式、面板隐藏/恢复与柔化后的 GitHub 边框已验证 |
| `node scripts/check-runtime-deps.mjs` | `rg`/`fd`/`git`/`node`/`npx`/`duckdb` 走内置 payload，`bash` 走系统，设置 → 运行时列出七项，截图 `docs/evidence/71-runtime-deps.png` |
| `node scripts/check-browser-annotate.mjs` | 元素拾取、评论、发送与退出拾取已验证 |
| `node scripts/check-browser-annotate-scale.mjs` | 批注浮层在 25%–43% 页面缩放下屏幕尺寸保持稳定 |
| `node scripts/check-image-preview.mjs` | 输入框附件与已发送消息图片都能打开 1278px 共享大图预览；长图默认按宽度适配、可纵向滚动并缩放，Esc 关闭且不会移除附件 |
| `node scripts/check-turn-result.mjs` | 真实会话验证结果卡汇总、网页产物、查看变更与撤销 |
| `node scripts/check-icon-labels.mjs` | 全界面纯图标控件均有 hover 提示 |
| `node scripts/check-tooltips.mjs` | 所有 `title` 共用一套主题气泡：浅色主题深气泡、深色主题抬升面板色；已有文字的控件不再挂提示 |
| `node scripts/check-terminal-menu.mjs` | 终端右键菜单：复制、粘贴、`⌘V`、只读开关与恢复输入验证 |
| `node scripts/check-web-preview.mjs` | 本地 HTML 预览、目录菜单、产物入口与标签复用已验证 |
| `node scripts/check-sidebar.mjs` | 活动栏开合、图标变暗、双击与持久化已验证 |
| `node scripts/check-memory.mjs` | 按项目名分组、详情改名/重写、注入回合、自动提炼、`remember` 工具与插件禁用/重启已验证 |
| `node scripts/check-memory-polish.mjs` | 取消按钮使用共享次级样式、指令区保留 18px 底部留白、缺失的全局 AGENTS.md 可从空状态直接创建 |
| `node scripts/check-locale-copy.mjs` | 右侧标签页显示概览/资源管理器/Git/浏览器/终端，输入框 @ 菜单显示「附加上下文」，概览的思考等级显示「关闭」，查找无结果显示「无匹配」 |
| `node scripts/check-context-popover.mjs` | 上下文窗口弹层压在「跳到最新」按钮之上，同时全页插件页面仍然覆盖 composer |
| `node scripts/check-manifest-locale.mjs` | 命令面板与设置快捷键列表全部显示中文标题与描述，来自清单 `%cmd.*%` 占位符 |
| `node scripts/check-mcp-tools.mjs` | 已连接的 MCP 服务显示工具数量，展开后列出 Pi 注册的 `mcp__<server>__<tool>` 名称与一句话说明，`agent:mcp` 返回同一份列表 |
| `node scripts/check-memory-layout.mjs` | 侧边栏项目分组、指定项目新建、全局/项目 `AGENTS.md` 内嵌查看已验证 |
| `node scripts/check-memory-density.mjs` | 摘要压成单行、分组头滚动吸顶；超出 4k/8k 注入预算的条目变淡、按分组计数并在详情里解释 |
| `node scripts/check-reply-language.mjs` | 回复语言独立于界面语言持久化；界面语言变化时 `auto` 重新解析，打开中的设置页标签同步更新 |
| `node scripts/check-focus-rings.mjs` | 插件页输入框用 accent 焦点态，不再叠被裁切的外壳描边 |
| `node scripts/check-code-font.mjs` | 预览排版与对话 markdown 完全一致（字体/字号/行高），文件代码跟随终端字体并用面板统一的 13px，支持运行时切换 |
| `node scripts/check-app-pages.mjs` | 设置、Customize 与记忆以应用内整页展示（标题栏下方铺满、页面打开时隐藏侧栏/检查器拖拽线、无模糊/边框/阴影）；`AGENTS.md` 内嵌渲染，只有显式打开才切到文件面板 |
| `node scripts/check-file-type-icons.mjs` | Quick open、`@` 菜单与全局搜索对同一路径绘制与文件树一致的文件类型图标 |
| `node scripts/check-editor-caret.mjs` | 文件编辑器点击第 1/4/8/11 行后，光标与高亮行 `y`/高度一致，不再整体上移 8px |
| `node scripts/check-mention-menu.mjs` | 空的 `@` 只列浅层项目文件且不含 `.workbench` 路径，输入后在同一列表上收窄 |
| `node scripts/check-panel-headers.mjs` | 右侧面板头部统一基线：24px 图标按钮、单行终端状态、标签左对齐、零计数隐藏 |
| `node scripts/check-process-panel.mjs` | 输入框上方的进程条与 composer 左右边缘对齐，浅色/深色下 stderr 访问日志都不会被涂成错误色 |
| `node scripts/check-project-scripts.mjs` | 脚本卡片列出根目录与 pnpm workspace 的 `package.json` 脚本，在各自目录运行后进程与输出出现在进程条里 |
| `node scripts/check-browser-panel.mjs` | 用聚焦的本地页面采集浏览器工具栏与多标签截图，不跑全量套件 |
| `node scripts/check-git-panel.mjs` | 变更列表固定高度并独立滚动，提交行可展开查看统计与 diff |
| `node scripts/check-cross-project.mjs` | 跨项目切换保持正在运行的回合不断流；热切换 7–117ms |
| `node scripts/check-session-restore.mjs` | 历史 transcript 3–9ms 内上屏；首条消息再启动延迟的 Pi 会话并完成一次真实模型回合 |
| `node scripts/check-switch-perf.mjs` | 32MB 会话样本：同项目切回 16ms，跨项目冷恢复 60ms、绘制 78ms |
| `node scripts/check-onboarding.mjs` | 首次启动（强制模式）显示三步提供商引导，主按钮直接打开新增提供商表单 |
| `node scripts/check-distribution.mjs` | 分发视图隐藏内置插件、随包扩展/技能、Pi 版本与运行环境路径，关于页保留作者行；开发视图全部保留 |
| `node scripts/check-explorer-tree.mjs` | 41 个项目目录的伞形目录下顶层文件夹一个不少、单目录文件数受限，文件树可滚动到最后一项 |
| `node scripts/check-project-remove.mjs` | 从列表移除项目只删侧边栏分组，会话记录、磁盘目录与 README 都还在；活动项目拒绝移除 |
| `node scripts/check-overview-align.mjs` | 概览每个分区标题的箭头、图标与文字中心一致（误差 ≤0.5 px，中文界面） |

e2e 运行验证了：

1. 以 GitHub Light、27/27 内置插件与 `workbench/qoder/dfmodel` 启动。
2. 真实 Pi 提示词通过 `write` 创建 `e2e-workbench-proof.txt`，通过 `read` 读取，并在检查器中
   打开产物预览。
3. `@e2e-workbench` 打开工作区上下文 provider，把文件作为 chip 附加，模型基于附加内容作答。
   用户气泡、会话标题与回放历史都不含 `<workbench-context>` 信封。
4. `write` 调用渲染插件 diff 卡片（`+1 -0`、hunk、行号）。运行还断言 `@pierre/diffs` 基础样式表
   已被采用、新增行带底色，因此未接样式的 shadow root 会失败。`Mod+Shift+G` 打开变更审查，
   `Revert` 删除创建的文件并清空变更列表；禁用 `builtin.changes` 回退到外壳普通工具卡片，
   再重新启用。
5. `rm -rf` 工具调用显示内联护栏卡片。拒绝后目标目录保留。允许路径在 `packages/pi-bridge`
   中有单测；e2e 只在模型愿意重复命令时断言，因为拒绝也是合法的模型行为。
6. Registry 在 Productivity 下按版本列出 `example.focus`；Install 后行状态变为 `installed`。
   安装后的 `example-focus` 暴露三个 UI 插槽、两个命令、一个主题、`focus_note`、`focus-lab`
   与 `focus-coach`。
7. 自定义 Botanical Study 主题生效；`Mod+Alt+F` 启动专注命令；`focus_note` 工具写入
   `.workbench/focus-notes.md`。
8. 卸载会从运行中的应用移除 UI、命令、主题与 provider/技能/工具贡献。
9. 禁用 `builtin.files` 与 `builtin.sessions` 会移除其 UI，重新启用后恢复。
10. `@pierre/trees` 文件树挂载在检查器内，其搜索框采用工作台调色板而不是库的白色默认值。
11. 智能体运行时输入的提示词停在输入框队列里，上一回合结束后以普通气泡落到末尾，且不会
    重复。`Esc` 中断长时间运行的 `sleep` 回合。
12. 智能体调用 `todo`；对话流保留一条折叠行，显示当前步骤与 `1/3`，展开是三步清单
    （一步完成、一步进行中），右上角浮动停靠区钉住同一计划且不在对话内重复。
13. 悬停操作栏显示消息发送时间，并可复制/编辑最后一条用户消息填入输入框；助手底部报告
    该轮总耗时与 token 用量；会话列表渲染日期分组。
14. Settings 暴露六个分区，Customize 显示 `20 active of 20`，Tools 页只报告在线智能体工具；
    原生包/profile 发现归 Customize → Extensions。外观分区设置的终端字号会被终端面板采用。
15. Git 面板通过插件服务加载分支与变更文件；Files 服务重命名并删除一个产物，然后从最近列表
    剔除。
16. 浏览器面板为沙箱 guest 附加 CDP 调试器：`browser:evaluate` 从本地网关读取 2.3 万字符，
    `browser:snapshot` 返回可访问性树，`browser:status.cdp` 为 `true`。第二个标签加载
    `?tab=two`，`browser:evaluate` 作用于当前页而第一个标签保留自己的 URL；关闭第二个标签后
    剩一页且 CDP target 回到它。
17. 终端面板启动持久 PTY 登录 shell，流式输出 `printf e2e-terminal`，以紧凑默认 `11px` 与
    Nerd Font 字体链（`JetBrainsMono Nerd Font` 到 `Symbols Nerd Font Mono`）渲染，并报告运行中
    会话。第二个标签运行自己的 PTY 与 shell 输出，关闭时不影响第一个。打包版重复单会话检查
    （`packaged-pty-ok`）。
18. 切换到第二个工作区后侧边栏变成双项目树；展开非活动项目会显示它的四个会话而不切换，活动
    项目仍报告零个。
19. 附加的 PNG 渲染为 96 px 缩略图，作为 Pi 图片块发送，模型回答图片问题；回合结束后用户回合
    仍保留缩略图。
20. 上下文计量在固定 24 px 单行上报告实时 token（如 `9.0k/205k`），窗口总量变暗；弹层列出思考
    等级，选择 `high` 会持久化到 Pi 会话，`models.compact` 返回压缩结果或明确的
    `Nothing to compact` 提示。
21. 会话历史列出九个检查点；Fork 切换到截断后的会话，Rewind 丢弃选中回合并把该提示词重新填入
    输入框。
22. Capabilities 列出 46 个技能，切换一个会持久化到设置并可干净恢复；通过面板添加的 MCP
    服务器可以禁用与删除；provider 列表包含网关。
23. 通用设置可以关闭再打开桌面通知；策略由单测覆盖聚焦、失焦、最小化与禁用状态。
24. 全局搜索同时返回会话与文件分组，按内容找到工作区样例文件及其行号，打开命中后检查器切到
    文件预览并高亮匹配行。
25. 检查器用语法高亮的 `@pierre/diffs` 编辑器打开文本预览，从键盘替换文档，`⌘S` 保存，新行写入
    磁盘，未保存标记清除并显示 `Saved` toast；超大/二进制文件与过期 mtime 由主进程拒绝。
26. 钉住当前会话会把它移入 `Pinned` 分组；导出写入含 `## You` / `## Pi` 回合与工具调用的
    Markdown；归档把会话藏到 `Show archived (1)` 开关之后并可恢复。
27. 在 Settings 中把 `palette.open` 改绑到 `Mod+Shift+P` 后，新组合键立即打开命令面板（面板显示
    新键），Reset 清除覆盖；重复与不支持的 token 由主进程拒绝。
28. 输入框 `+` 按钮打开统一的附件菜单（图片、文本/代码文件、`@` 上下文）；Markdown 文件渲染为
    可移除 chip 并内联进下一条提示词，剪贴板 PNG 直接粘进图片托盘，不经过文件选择器。
29. 模型选择器采用 Codex 双栏模式：provider 侧栏、带次级 provider 名的可搜索模型列表、带当前
    等级勾选的 Thinking 列，以及显示当前模型与 `Full access` 的底部。输入框底部在模型按钮旁
    报告同一思考等级，选择器的勾选与之一致。
30. Overview 栏渲染六个可折叠分区（Session、Changes、Repository、Artifacts、Local servers、
    Usage）与实时计数；回合运行时会话列表用脉冲 `running` 标记活动行；`⌘P` 把会话最近文件分组
    排在工作区树之上。
31. 输入框变窄时动作行换行而不重叠：上下文计量、思考等级 chip、`Full access` chip 与发送按钮
    保持独立盒子，底部报告无横向溢出。低于 620 px 时 `Full access` 只保留盾牌图标，思考等级
    从完整标签换成短形式（`Medium` → `Med`）而不是隐藏。
32. 外观面板默认 `11px`，持久化 Nerd Font 字体族，运行中的终端面板立即采用两项设置。
33. Settings 是活动栏底部的插件贡献，含六个分区；`builtin.customize` 拥有全窗口页面，
    `plugins.manage`、`customize.skills`、`customize.extensions` 与 `customize.mcp` 各自打开
    独立分区，不再绘制内部导航。
34. 活动栏从 `builtin.rail` 挂载六个导航按钮——两个会话入口，然后是插件、技能、扩展、MCP——
    外加固定在 `app.rail.bottom` 的设置齿轮；禁用 `builtin.rail` 会移除导航按钮，而活动栏表面与
    设置入口仍挂载。
35. 代码围栏获得语言标签与复制按钮；回合中向上滚动会显示浮动的 `Working` / `New messages`
    胶囊，点击回到实时尾部。
36. 流式思考显示在固定 84 px 高的面板里并自动滚到最新推理，文本增长不会推动整个对话流；
    思考结束后折叠为 `Thought for 256ms`。完成的 diff 卡片折叠为摘要行；多于一个回合时对话流
    显示时间线轨道，可跳到每条用户消息并高亮当前回合。每个轨道点有 22×12 命中区，悬停/聚焦
    显示提示词预览，因此轨道平时保持安静。
37. 运行中的执行组保持展开，逐条累积已完成的思考与工具行（目标、`+1 -0`、耗时）；最新一步
    固定在底部并带 spinner 与实时计时，更早的步骤收进 `N earlier steps`。回合结束后整组折叠为
    `Ran N steps`，需要时可再展开成完整工具卡。工作区树渲染 24 px 行高、左对齐标签与整行宽
    搜索框。
38. 运行中的 bash 循环把 `tick-1…3` 流式写入工具行，同时全新会话已在侧边栏列出并命名；`Esc`
    停止它，实时块消失。
39. 排在该循环之后的提示词显示 `×`；点击立即移除卡片，取消的文本在运行停止后不会作为用户回合
    出现。
40. `/workspace.switch <temp-dir>` 把项目标题与对话副标题移到该目录，把它作为活动行加入项目树
    （两个项目，新项目报告零会话），展开非活动项目可查看其会话而不切换，Explorer 显示该目录的
    文件；切回后原项目重新标记并恢复其会话。来自非活动项目的搜索命中带项目标签并可跨工作区打开。
41. 编辑最后一条用户消息会载入输入框并显示回退横幅，发送后原回合被移除，替换内容及其回复保留。
42. 带已保存工作区重启应用会重新打开该目录，并把旧目录留在项目树；磁盘上已删除的工作区目录会
    被丢弃而不是恢复。空状态下 `Mod+N` 列出最近会话，侧边栏树保持两个工作区可切换且不在对话流
    重复列表。
43. 在某个会话退出再启动会重新打开同一会话并回放记录，应用从停下的地方继续，而不是总开一个空
    会话。已删除或外来的会话 id 回退到新会话（有单测）。
44. 重启后的窗口回到上次调整的边界；保存的越界或过小边界在创建窗口前被清洗（有单测）。
45. 文件预览换行开关（及 `Alt+Z`）软换行长行，工具栏按钮切到活动态，再切回不换行；标志存入
    插件数据。每个预览动作共用 24 px 按钮盒、13 px 图标与光学中心（e2e 断言）。
46. `Mod+P` 列出工作区文件，按子序列过滤，`Enter` 在检查器打开选中路径——通过按名字跳到搜索
    样例验证。
47. `Mod+Shift+G` 打开双栏审查，含一行可选文件、选中文件的头部（`Added` + Open/Revert）以及
    渲染到详情栏的 `@pierre/diffs` 表面。
48. 拖动检查器分隔条可把面板加宽 100 px 以上，双击恢复默认宽度。
49. 活动检查器标签（Git）与加宽后的检查器在重启后保留：两者与窗口边界、会话一起从
    `settings.json` 恢复。
50. 打开第二个文件会把第一个留在自己的标签；切换标签保留未保存草稿与未保存圆点，重命名更新
    标签，逐个关闭后回到文件浏览。重启恢复两个标签与当前文件。由 `file-tabs.test.ts` 与一次聚焦
    Playwright 运行覆盖，外加 `pnpm e2e` 中的标签断言。
51. 每个会话保留自己的输入框草稿：在 A 输入、新建 B（空输入框）再切回会恢复 A 的文本；重启后
    两份草稿都回来。设置清洗器针对垃圾键、超长文本与 50 份上限有单测。
52. 右键文件夹行打开文件菜单（Reveal、复制相对路径、重命名、删除）；重命名会改写打开标签的
    绝对路径与相对标签，删除会关闭这些标签并从磁盘移除目录。路径重映射/删除辅助函数有单测。
53. 一次聚焦 Playwright 运行打开 `drafts.ts`，等待语法处理，断言 100+ token span 且至少三种
    不同的计算颜色；点击标签后 `⌘⇧[` 切到上一个标签，`⌘W` 关闭。`markdown.test.ts` 覆盖表格/
    任务列表渲染、原始 HTML 中和、`javascript:` 链接与相对图片延迟加载。
54. 同一套件打开 `README.md`，切到渲染后的 Markdown 视图，找到 `h1`、13 个表格、高亮代码围栏与
    经 `files.read` 加载的 base64 截图，再切回源码。打包版重复标题/表格检查，因此内置 Markdown
    渲染器在开发服务器之外也被验证。
55. 真实回合运行 `sleep 8`；流式期间 `⌘↵` 送入第二条指令，记录显示
    `Steer · delivered mid-turn` 且不中断，智能体在回合结束前写入 `steer-proof.txt`。
56. 主 e2e 与一次聚焦运行都断言智能体写入的文件无需按 Refresh 就出现在已挂载的 `@pierre/trees`
    列表中；同步是对活动树执行 `batch(add/remove)`，因此展开状态与滚动位置保留。
57. 一次聚焦 Playwright 运行分两个回合编辑已有文件并创建新文件。提示词悬停操作显示
    `Restore 1`，确认后第一个文件回到 `before-turn`，创建的文件被移除，两个检查点都被清除。
    同一运行断言对话提示，因此恢复路径端到端成立，而不只是单测。
58. 真实回合调用 `Agent`；子会话用自己的 `read` 工具读取 `package.json`，卡片流式显示子代理
    步骤，最终报告（`pi-bot-buddy`）回到父模型。子会话不加载插件工具，因此被委派的任务不能
    再次委派。
59. 一次聚焦 Playwright 运行对同一文件做两处分离编辑，打开 `⌘⇧G`，看到两个 hunk 行，逐个回滚，
    之后断言文件与原始内容一致。纯逆补丁逻辑另有多 hunk、删除与尾随换行场景的单测。
60. 一次聚焦 Playwright 运行从浮层创建工作日自动化，按 `Run now`，断言行报告 `1 run` 及结果，
    运行在 `sessions/` 下写入真实会话，且该会话 id 由 `sessions:list` 返回。
    `automations.test.ts` 覆盖跨午夜与周末的间隔/每日/工作日计算、清单形状清洗与服务生命周期
    （创建、运行、失败、工作区门控、暂停/删除）。
61. 一次聚焦 Playwright 运行编辑一行，在 `⌘⇧G` 中拖动三行行号槽，添加评论，断言批注钉在 diff
    上并被列出。关闭再打开审查会从插件数据恢复线程，因此浮层卸载后仍存在。`Send to Pi` 关闭
    审查，输入框包含路径、行区间、评论与选中源码行。
62. 一次聚焦 Playwright 运行断言 `Projects` 头只有一个动作：画成打开文件夹的添加按钮（不是
    `+`），没有 worktree 入口也没有弹层，而会话树仍列出两个项目。worktree 创建仍走
    `/workspace.worktree`，分支 slug 由 `git.test.ts` 覆盖（`Feat/Login Flow` →
    `feat/login-flow`，`../../etc/passwd` → `etc-passwd`）。
63. 图标提示审计覆盖首页、设置与自定义的全部区块、所有右侧面板、浮层、输入区、一次真实回合、
    模型/思考菜单、文件右键菜单与悬停的会话行。每个纯图标控件都必须有 `title`，由同一套气泡
    渲染，只有 `aria-label` 不算；已经写出文字的控件（模型与主题 chip、概览分组头和指标格）
    不再重复挂 `title`。另一次聚焦运行单独验证气泡本身：
    浅色主题是深气泡、深色主题是抬升面板色，始终收在窗口内，指针离开后隐藏并还原 `title`。
64. 一次聚焦 Playwright 运行会在会话 A 里发送 `sleep 30` 回合，再新建会话 B 并完整跑完一轮；
    此时 A 仍在流式输出。切回 A 后回合继续运行，bash 工具卡片与最终回答都到达，再切回 B 时
    transcript 完好。随后重启应用，A 会从会话文件冷启动引擎。`SessionRuntime` 的激活、重键与
    释放都有单测。
65. 用一条预置会话（两次带旁白的工具调用）断言只有最终助手回复渲染页脚与复制按钮，中间回复
    不带任何操作区，因此原本的大块空行消失。`isFinalAssistantText` 有单测。
66. 一次真实回合写出三张 SVG 产物：结果卡用一行三列的大图卡片展示（整行 204px 高），浏览器
    截图不计入产物数量；点击卡片打开带边框的浮层查看器，支持方向键翻页、`Esc` 关闭并显示文件名。
67. 聚焦 Playwright 运行从活动栏打开记忆 wiki，断言注入短语在真实模型回合中被复述；等待空闲
    提炼器把 `source: auto` 卡片写入当前项目的文件夹名分组；在右侧详情里改名并重写正文与分类，
    再通过 `remember` 工具写入第二条事实；随后禁用
    `builtin.memory`：活动栏按钮、命令与提示词信封同时消失，新会话回复 `NO-MEMORY`，重新启用
    后卡片恢复。单测覆盖 wiki 元数据往返、旧文件兼容、候选解析、密钥过滤、摘要范围与去重。
68. 聚焦 Playwright 运行分别从活动栏打开设置、Customize 与记忆，断言三者都是应用内整页：从左侧
    边缘开始、位于 46px 标题栏下方、铺满剩余宽高，且没有背景模糊、弹窗边框、圆角或阴影。在记忆页
    项目 `AGENTS.md` 直接渲染在页内；只有显式点击打开动作才关闭页面、展开检查器并把文件作为标签打开。
69. 聚焦 Playwright 运行在项目 A 发送 `sleep 15` 回合，切到项目 B 并在 A 仍在运行时完成另一轮
    对话，然后直接打开 A 的会话：切换耗时 7–117 ms，A 的会话行在 B 下仍显示运行圆点，A 的
    transcript 含 `slow done` 且没有 `Turn interrupted` 行，重开 B 同样是直接切换；Overview
    面板跟随当前项目而不是留在旧引擎上。
70. 聚焦 Playwright 运行先用真实回合写出两个会话，再重新选中第一个：选择 IPC 约 5 ms 返回，
    正文约 9 ms 可见，模型标签显示已保存的模型而不是 "unknown"。随后在这个窗口内立刻发送第三
    条消息，引擎会等待后台启动完成并正常回答，不产生中断行。
71. 聚焦 Playwright 运行让会话 A 写入 `concurrency-check.txt` 后 sleep，再启动会话 B 写同一个
    文件：出现一条带文件名的警示 toast，项目行显示警示标记且提示指向 worktree；两个回合都正常
    结束，不产生中断行。
72. Harness 包通过 Pi 自身的 loader 与真实 `qoder/dfmodel` 网关运行。活跃工具表包含 `Agent`、
    `ask_user_question`、`todo`、`mcp`、`process`、`ffgrep`、`fffind` 等；一次真实回合调用
    `todo` 三次，只渲染一张带当前步骤与 `1/3` 的紧凑卡片；`ask_user_question` 弹出内联对话框，
    点击 Blue 后工具返回 `answer: "Blue"`，卡片展示问答；`ffgrep`/`process` 分别由原生 Rust
    二进制与真实 `echo` 进程产出卡片；禁用 Todo 后重建会话中 `todo` 工具消失，重新启用后恢复。
73. 设置 → 通用改为应用级作用域：移除当前项目路径、会话文件、当前模型与重复的 Pi 资源摘要；
    设置 → 工具只保留在线智能体工具。只读 profile 清单移到 Customize → Extensions：六个包目录，
    以及本地扩展/技能/提示词/主题目录，并明确说明安装 package 不会写入 profile 的 `extensions/`
    目录。聚焦运行在隔离 profile 中断言包目录为 6、本地扩展文件为 0。
74. 应用 profile 的 `mcp.json`（权限 600，绝不写入 `~/.pi`）声明 Exa stdio server。活跃会话中出现
    `mcp__exa__web_search_exa`、`web_fetch_exa`、`agent_run` 与资源读取工具；一次真实回合调用
    `web_search_exa` 并返回官方 Model Context Protocol 规范页。同一会话的工具表同时包含全部
    Harness 工具（`Agent`、`todo`、`ask_user_question`、`process`、`ffgrep`、`fffind`）。
75. 聚焦 Playwright 运行种入两个项目，展开非活动项目并收起活动项目。打开另一个项目的会话后
    两个分组都保持展开，从树里切回来仍然保持展开，主动收起的分组在多次刷新后也不会被重新
    展开；`Projects` 分组头不再列项目，只保留唯一的添加目录按钮，项目行是唯一的切换入口。
    证据：`docs/evidence/185-project-expansion-persists.png`。
76. 聚焦 Playwright 运行把真实窗口依次调到 1440、1100、1000、1250 px：侧边栏先在 1120 px
    折叠、检查器在 1040 px 跟进，对话列保持可用；越过 1200 / 1100 px 后两者恢复；标题栏的
    检查器开关收起/恢复时不会重挂面板；`setSize(600, 500)` 被限制为 900 × 680 px 最小尺寸。
    证据：`docs/evidence/186-responsive-folded.png`、`docs/evidence/187-responsive-restored.png`。

77. 对话 Markdown 改由 `@pierre/words`（WASM，CommonMark + GFM + 脚注）渲染，支持增量 DOM 补丁、
    中文标点邻接的强调，并复用同一套 `@pierre/highlights` 调色板；`highlight.js` 依赖与
    `.hljs-*` 规则已移除。Mermaid 围栏经 Pele 渲染为 SVG，颜色走 `--pele-*` 主题变量，
    语法错误的图会回退成代码块。行内与块级公式渲染为 SVG，`$100` 这类金额保持文本；流式文字
    以 180 ms 淡入而不是突然跳变。聚焦 Playwright 运行断言代码围栏、本地化复制按钮、表格、
    硬换行、多种计算 token 颜色、公式 SVG、金额仍是文本，以及 flowchart 与 quadrantChart
    都具备真实宽度。证据：
    `docs/evidence/280-words-markdown.png`、`282-words-mermaid.png`、
    `283-words-mermaid-flowchart.png`、`284-words-mermaid-quadrant.png`。`markdown.test.ts`
    覆盖单换行硬换行，并跳过围栏、表格与缩进代码。

78. 在资源管理器里选中代码会浮出「发送到对话」，只读预览与 diffs 编辑器都支持。片段带上
    工作区相对路径与选区行号（`` `demo.ts:2-3` ``），保留语言围栏，并以追加方式写进输入框，
    不会覆盖已有草稿。浮层读取编辑器自己的 shadow 选区并以光标末端为锚点，发送时不改写
    编辑器选区。聚焦 Playwright 在两种界面用真实鼠标拖选，断言浮层落在选区下方且贴近光标，
    点击后检查输入框内容。
    证据：`docs/evidence/285-files-selection.png`、`docs/evidence/286-files-selection-editor.png`。

79. Git 面板直接管理仓库结构。Worktrees 列出每个检出，显示分支、短目录、当前/主/分离/
    已锁定/目录缺失标记与未提交改动圆点；新建可选「新分支」或「已有分支」，移除先在行内确认
    （有未提交改动时提示会丢失），确认后删除目录并清掉侧边栏项目行。Submodules 只在仓库确实
    存在子模块时出现，显示锁定的短 sha 与地址/标签，支持单行或全部
    `update --init --recursive`、新增子模块与同步 URL。聚焦 Playwright 创建两个 worktree、
    改动文件后刷新、确认带脏改动的移除，再添加并重新初始化本地子模块。
    证据：`docs/evidence/287-git-worktrees.png`、`docs/evidence/288-git-submodules.png`。

80. 改名是低频操作，所以预览头部不再放独立按钮：双击文件名或按 `F2` 就地改名，文件树保留
    右键菜单入口。点击预览会把焦点落到预览区，普通点击后也能直接用标签页快捷键；头部铅笔
    图标只表示「编辑文件」。聚焦 Playwright 断言头部没有改名动作，双击把 `demo.ts` 改名，
    再用 `F2` 重新进入改名并用 `Esc` 取消。
    证据：`docs/evidence/289-file-rename-entry.png`。

81. 嵌套子模块保留递归结构：`submodule status --recursive` 的行会带深度、最近父级与嵌套数量，
    子项与父项共用同一图标与文字列，用肘形标记表达层级，父项显示「含 1 个嵌套」。每行仍保留
    自己的初始化/提交不一致/冲突/未提交
    状态，未初始化的嵌套项也会显示。更新到远端分支会先就地确认（「会把记录的提交从 … 移走」），
    再执行 `update --remote --init --recursive`：工作区跟随远端最新提交，gitlink 保持未暂存，
    留给你检查。聚焦 Playwright 添加一个带嵌套子模块的库，断言深度 0/1 与嵌套标记，推进库分支
    后确认更新，并断言主仓库出现未暂存的 `M vendor/lib` 变更。
    证据：`docs/evidence/290-submodule-recursive.png`、
    `docs/evidence/291-submodule-remote-confirm.png`、`docs/evidence/292-submodule-remote.png`。

82. Esc 只关闭最内层。页面级处理器现在会忽略 `defaultPrevented`、输入法组合与可编辑焦点，
    所以在输入框里按 Esc 不会再关掉整页。改名、插件安装、MCP、记忆编辑、Provider 编辑与
    worktree 表单都会自行取消并保留当前页面/面板；两级确认先取消确认。聚焦 Playwright 覆盖
    这六层，并从输入框和抽屉背景两种焦点位置验证；Provider 抽屉在 `document` 捕获阶段处理
    Esc，焦点移到背景后仍只关闭抽屉，不会关掉设置页。
    证据：`docs/evidence/293-escape-rename.png`、`docs/evidence/294-escape-plugin-form.png`、
    `docs/evidence/296-provider-drawer-esc.png`。

83. 文件 Markdown 预览与对话共用渲染器。数学公式与 Mermaid 走同一条 `@pierre/words` 管线，
    Mermaid 标签使用预览正文字号（12.5px），不再落回 Pele 默认的 16px；预览/源码切换时
    工具栏按钮集合保持固定，按钮不会在指针下换位。Tooltip 改为优先显示在图标按钮上方或下方，
    不再从侧边盖住相邻按钮，点击「查看源码」不会误落到编辑按钮。
    证据：`docs/evidence/295-markdown-preview.png`。

84. 文件编辑器的当前行不再画成边框。`workbench` 语法主题同时注册为 Zed 主题并带上
    `editor.active_line.background`，`@pierre/diffs` 因此按自己的行高亮逻辑绘制整行淡背景，
    行号同步高亮；外壳去掉了额外的描边与左侧色条。亮/暗两套 `--diffs-token-*` 同时声明在
    编辑容器上，切换外观后 token 颜色与只读预览一致。聚焦探针断言
    `[data-editor-active-line]` 的 `::after` 无 `box-shadow`，浅色与深色主题下都只剩整行底色。
    证据：`docs/evidence/297-editor-line.png`、`docs/evidence/297-editor-line-dark.png`。

85. 图片查看器支持长图。高 / 宽 ≥ 1.8 的截图默认按查看器宽度适配（示例 92%），不再一张
    长图撑满窗口却无法滚动；stage 可纵向/横向滚动，工具栏提供缩小、百分比（点按回原始大小）、
    放大与适应窗口，键盘 `+` `-` `0` `1`，双击图片在适应与原始大小之间切换。普通图片仍先
    完整放进窗口且默认不超过 100%。聚焦 Playwright 断言长图宽度不超出 stage、`scrollHeight`
    大于视口、可滚动到 400px、放大后宽度增加，并确认 Esc 只关闭预览、不移除附件。
    证据：`docs/evidence/298-long-image.png`、`docs/evidence/298-long-image-zoom.png`。

86. 文件编辑器的光标回到正确行。文本内容区原本带 8px 顶部 gap，而 `@pierre/diffs` 用
    `line.offsetTop + paddingTop` 定位光标、在文件编辑面却从错误的祖先读到 0，导致所有行的
    光标整体上移一段（行越靠下越明显）。现在编辑面把 `--diffs-gap-block` 归零，顶部留白交给
    编辑栏；聚焦 Playwright 依次点击第 1/4/8/11 行，断言行高 20px 的光标与高亮行 `y` 完全
    一致。证据：`docs/evidence/299-editor-caret.png`。

87. 设置页「回复语言」的 `auto` 标签跟随界面语言实时更新。此前切换界面语言只热更新了 `t()`
    文案，`replyLanguageResolved` 仍是打开面板那一刻的快照，英文界面下仍显示
    「Follow interface language · 简体中文」。现在语言变化后重新拉取设置快照再重绘；聚焦
    Playwright 在面板打开时切到 English，断言 auto 选项变为 `Follow interface language ·
    English`，同时回复语言仍为 `auto`、解析结果为 `en`。
    证据：`docs/evidence/300-reply-language-follows-ui.png`。

88. 插件页输入框的焦点态不再被滚动容器裁掉。外壳全局的 `input:focus-visible` 会在控件外
    2px 处再画一圈 2px 描边，和页面自己的 accent 边框叠加；per-model limits 这类
    `overflow:auto` 列表会把右侧外圈裁掉。现在插件页只用自己的焦点样式：有边框的输入框换
    accent 边框，无边框的搜索框由容器 `:focus-within` 变色，命令面板一类用 accent 下划线；
    只有 checkbox / radio 继续用外壳焦点环。聚焦 Playwright 检查 per-model 输入框、主题搜索
    与命令面板，断言外描边消失且 accent 焦点态可见。
    证据：`docs/evidence/301-input-focus.png`、`docs/evidence/302-search-focus.png`。

89. 文件预览与编辑器的代码复用终端字体。预设表与「裸字体名 + Nerd Font 回退」的解析统一
    收进 `plugins/builtin/shared/fonts.mjs`，终端与文件面不会再各算一套；`.f-code`、Markdown
    代码块和 `@pierre/diffs` 编辑器（通过 `--diffs-font-family`）都读 `--font-terminal`。
    文件面板会从设置同步这个变量，并在编辑器打开时重新挂载以重算光标宽度；终端也改为忽略
    不含 terminal 字段的 settings 增量（此前一次布局变更会把字体重置回 Nerd）。设置 → 外观
    的这一块改名「终端与代码」，说明文件代码共用该字体、字号只作用于终端。聚焦脚本以
    SF Mono 启动，检查预览、Markdown 与编辑器，再实时切到 JetBrains Mono。
    证据：`docs/evidence/303-code-font.png`、`docs/evidence/304-terminal-font-note.png`。

90. 对话 markdown 与文件预览共用一套阅读排版。此前对话写死 13.5px/1.68，预览另有一套
    12.5px/1.72、带边框的 21px h2 与 11px 代码，同一份 README 在面板里像另一份文档。
    现在尺度收敛到 `:root` 的 `--reader-size` / `--reader-line` / `--reader-code-size`，
    预览删掉整套覆盖、直接用对话的样式表；只有代码保留终端字体，字号统一为面板的 13px
    （编辑器行高 22px、源码视图 13px）。Mermaid 标注由 12.5 提到 13 与对话图表一致，
    预览表格沿用对话的内边距、不再叠第二层边框。聚焦脚本插入一个 `.markdown` 节点，
    断言预览的字体族、字号与行高与之相等，并核对预览代码块、源码视图与编辑器字号。
    证据：`docs/evidence/305-file-preview-typography.png`。

91. 懒恢复的会话也能立刻列出 Pi 的斜杠命令。此前 `listPiCommands()` 要求「会话 + 资源
    loader」同时存在，否则只返回内置命令；从历史里切过去的会话只建了预览 loader
    （skills/prompts/themes，不含扩展），于是 `/skill:…` 与 prompt 模板要等第一条消息
    把会话真正启动后才出现。现在 loader 可以单独提供 skills 与 prompts，扩展命令在会话
    启动后自动补上。单测覆盖仅有 loader、仅有会话与两者皆无三种情况。
92. MCP 的 OAuth 凭据改用加密文件，不再访问系统钥匙串。`pi-mcp-adapter` 默认把 OAuth
    token 存进 macOS Keychain，而每次 ad-hoc 重打包在系统看来都是新应用，于是首次连 MCP
    服务器就重新要一次授权。启动时现在会确保 `<profile>/agent/mcp-adapter.json` 带
    `settings.oauthCredentialStore: "encrypted-file"`（已有设置原样保留，坏 JSON 不覆盖），
    并在 0600 的 `secrets.json` 里生成一次 32 字节密钥注入
    `PI_MCP_ADAPTER_OAUTH_FILE_KEY`，token 落到 `agent/mcp-oauth-encrypted/`；环境里已有
    该变量时以用户的为准。单测覆盖首次播种、保留既有配置、坏 JSON 与既有密钥四种情况。
    该密钥不会传给工作台终端。切换后旧的钥匙串条目不会迁移，之前授权过的 server 需要
    重新登录一次。
93. 对话只保留每一轮的最终回复。此前模型在工具批次之间写的说明会作为普通消息留在屏幕上，
    整轮结束后仍然可见；运行中的最后一段文本还会被误判为最终回复，提前显示「耗时 / token」
    页脚。现在按轮次判断：只有已结束轮次里最后一段 assistant 文本算最终回复，其余说明、
    思考与工具步骤合并进同一个执行组，轮次结束默认折叠为一行 `Ran N steps`；流式期间说明
    仍即时可见，耗时和 token 等轮次结束才出现。紧随执行组之后的孤立思考也并入该组，不再
    单独占一行。分组逻辑抽到 `chat-grouping.ts` 纯函数，单测覆盖思考归并、说明折叠、运行中
    保持展开、上一轮先结算四种场景，以及运行中不显示页脚。
94. 单工具行与执行组头左对齐，工具图标不再套方框。单个工具卡片此前没有和 `Ran N steps`
    的 7px bleed 对齐，chevron 右移了 8px；图标又放在 20px 带边框的小方块里，显得比组图标
    厚重。现在 `.tool-head` 使用同样的负 margin，chevron 与组头同一条竖线；`.tool-icon`
    改成 16px 无边框槽位，glyph 统一到 13px；`builtin.changes` 的 diff 卡片头
    （`.dc-head`）也按同样的 bleed 对齐。组内嵌套的卡片仍保持组自身的缩进。
    聚焦脚本实测两者 chevron 的 x 坐标一致（350 = 350），并断言图标无边框、槽位 16px。
95. `Ran N steps` 只统计工具调用，不再把思考算作一步。此前执行组的计数包含 thought
    步骤，右侧 Overview 的「Tool calls」只算 `kind: "tool"`，同一轮里出现「Ran 4 steps」
    对「3 Tool calls」的偏差。现在组头按工具调用数显示；如果一组里只有思考没有工具，就
    显示「思考用时 X」而不是「执行了 0 步」。聚焦脚本在同一轮里断言组头数字与 Overview
    的工具调用数相等。
96. bash 命令生成的 PNG 没有检查点，结果卡此前只列出同一轮写的 HTML。现在最终回复里引用的
    本地图片会成为产物卡片，并同步出现在右侧 Overview 的产物列表；`/tmp` 临时帧、
    `.workbench` 浏览器截图、URL 与工作区外路径仍然排除。标题按真实数量统计（HTML + PNG
    显示「2 个产物」），网页行写明「在浏览器中打开」、图片写明「在预览中打开」，单张图片
    恢复整行居中的大图。聚焦脚本断言数量、两处文案、整行宽度与产物列表。
97. 共享图片查看器从铺满全屏的黑底改为应用之上的带边框浮层：暗色 scrim 点击外部关闭，头部
    保留文件名、缩放比例与关闭，有磁盘路径的图片增加「保存副本」「在 Finder 中显示」「用默认
    应用打开」。聚焦脚本测量面板四周留白并用 `Esc` 关闭；刷新后的预览脚本继续覆盖附件、消息
    图片与长图滚动三种场景。
98. 回复里用 Markdown 引用的本地图片改为直接渲染在对话正文中，不再挤进结果卡的产物区：
    以前同一张 PNG 既是正文图片又是卡片缩略图，卡片还把文件和图片混在一个带边框的列表里，
    两个产物区分不出来。现在正文图片按 `max-width: min(100%, 720px)` / `max-height: 420px`
    收敛，点击复用共享浮层查看器；引用识别为内联图片的路径会从结果卡跳过，卡片只保留改动
    文件和未被内联引用的产物行，`changed === 0` 时才显示纯产物标题。聚焦脚本断言正文 1 张
    内联图、结果卡 0 张图片、卡片只计 1 个改动文件。
99. 大图查看器去掉多余的「在预览中打开」：图片已经铺在浮层里，再跳到右侧面板没有意义，
    头部只保留保存副本、在 Finder 中显示、用默认应用打开与关闭。同时修正 tooltip 层级——
    它原本是 `z-index: 120`，低于查看器 scrim（160）和最大化 widget（1201），工具栏图标
    的气泡会被面板盖住；现在统一挂在 `body` 上并提到 `3000`。聚焦脚本断言查看器没有预览
    入口，且 hover 图标时 tooltip 的层级高于 scrim、气泡完整落在窗口内。
100. 查看器面板从 1180×820 放大到 1440×920（视口不足时取 100%）：海报与竖版长图在原来的
     框里只能缩到很小，字号几乎看不清，四周还留着大片空白。适配逻辑不变——长图仍然按宽度
     适配并纵向滚动，其余图片先完整放进面板，可用缩放与双击切换原始尺寸。
101. 结果卡里的图片缩略图不再把长图压成一条细缝：竖版海报（高 / 宽 > 1.2）改成顶部裁切的
     预览，单张时是 360px 宽的海报卡、高度 320px，底边加一层渐隐提示下面还有内容；点开浮层
     仍是完整长图并按宽度滚动。横图单张也收窄到 420px 居中（高度 280px），不再铺满整行留下
     大片空白。聚焦脚本断言长图缩略图为 `object-fit: cover`、tile 宽度 ≤ 362px、点开后浮层
     可滚动且按原宽显示。
102. 结果卡改成「先看结果，再看来源」：图片画廊排到文件行之前，HTML / PNG 之类不再像是图片
     的标题；画廊收成贴合内容的独立面板并在卡片里水平居中（单张最大 520px），左右留白对称。
     查看器补上滚轮缩放与拖动平移：滚轮以光标为锚点缩放、只作用于 stage，按住左键拖动看局部，
     `grab` / `grabbing` 光标与滚动条并存，键盘与双击缩放保持不变。聚焦脚本断言图片在文件行
     之上、画廊左右留白差 < 4px、滚轮能把比例放大、拖动改变的是 stage 的滚动位置。
103. 内置浏览器的「适应面板宽度」从 ⋯ 菜单搬到工具栏：窄面板里打开固定宽度页面时，一键就能
     像手机浏览器看桌面版那样整体缩放，不用再翻菜单找勾选项；按钮按下态与当前比例一起显示在
     tooltip 里。同时给访客页面注入 9px 的细滚动条，不再被系统滚动条吃掉十几像素宽度。
     默认仍是 100%（面板宽度即视口），缩放只影响当前标签页的 webview。聚焦脚本载入 900px
     固定宽度页面，断言滚动条 9px、适应后 CSS 视口从 307 变为 902 且横向溢出归零。
104. 查看器滚轮缩放不再抖动：滚动校正原来放在 `requestAnimationFrame`，会先画一帧“新比例、
     旧滚动”，而且 wheel 监听随比例重建、事件之间读到旧闭包，图片尺寸又被取整，三个因素叠
     在一起就是轻微晃动。现在从 ref 读实时比例、在 `useLayoutEffect` 里按光标处的图片相对
     坐标重算滚动、宽高保留小数。脚本断言放大后光标下的图片相对坐标漂移 < 0.02。
105. 内置浏览器打开方式统一：`file://` 页面不再弹「Only http and https links open externally」，
     改走 `shell.openPath` 交给默认应用（`http(s)` 仍进默认浏览器），地址栏与产物行的外链图标
     统一文案「在默认应用打开」，两个入口语义一致。标注（Annotate）不再按域名禁用——Vercel /
     portless 预览通常就是本地代码的部署结果，禁掉反而丢功能；改成在提示词里带上页面 URL，
     远程页面再加一行「源码不在工作区时请直说，不要猜」。
106. 回复页脚收成安静的一整行：一条 hairline 与正文分隔，耗时 / token 统计从等宽 + 字距的
     「终端日志」观感改成 11px UI 字体 + 等宽数字，复制 / 重试变成右侧常驻的低透明度 ghost
     图标。图片图块页脚删掉重复的「在预览中打开」（缩略图本身就能点开查看器），2–4 张图改成
     等分卡片宽度，不再缩成一小簇停在中间。脚本断言页脚撑满回复宽度（763px）、两张图各占
     357px。

原始输出：[docs/evidence/e2e-log.txt](docs/evidence/e2e-log.txt)。
打包冒烟输出：[docs/evidence/packaged-smoke.txt](docs/evidence/packaged-smoke.txt)。
typecheck/lint/test/build 输出：[docs/evidence/checks.txt](docs/evidence/checks.txt)。
上一版以 Carbon Ember 为默认主题的截图归档在
[docs/evidence/archive/carbon-ember](docs/evidence/archive/carbon-ember) 供对照；下面展示的截图
全部来自当前构建，默认主题为 GitHub Light。

### 证据截图

| 默认主题 | 真实 Pi 会话 + 工具卡片 + 产物 |
| --- | --- |
| ![默认主题](docs/evidence/01-default-theme.png) | ![真实会话](docs/evidence/02-real-session-tools-artifact.png) |

| 第三方插件贡献 | 自定义主题 + 插件 UI + 命令 |
| --- | --- |
| ![插件](docs/evidence/03-plugin-installed.png) | ![主题](docs/evidence/04-custom-theme-plugin-active.png) |

| GitHub Light | GitHub Dark |
| --- | --- |
| ![GitHub Light](docs/evidence/66-github-light.png) | ![GitHub Dark](docs/evidence/67-github-dark.png) |

| 插件干净卸载 | 打包应用 |
| --- | --- |
| ![卸载](docs/evidence/05-plugin-removed.png) | ![打包](docs/evidence/06-packaged-app.png) |

![变更审查浮层](docs/evidence/08-change-review.png)

![危险命令护栏](docs/evidence/07-dangerous-command.png)

![工作区文件树](docs/evidence/09-file-tree.png)

![上下文附件菜单](docs/evidence/10-context-menu.png)

| Quick open 文件类型图标 | `@` 菜单文件类型图标 |
| --- | --- |
| ![Quick open](docs/evidence/141-quick-open-file-icons.png) | ![上下文菜单](docs/evidence/142-context-menu-file-icons.png) |

![排队提示词](docs/evidence/11-queued-prompt.png)

| 组件流式渲染 | 紧凑内联卡片 | 最大化查看 |
| --- | --- | --- |
| ![组件流式](docs/evidence/widget-streaming.png) | ![紧凑组件](docs/evidence/171-widget-compact.png) | ![最大化组件](docs/evidence/172-widget-maximized.png) |

| 读取图片预览 | 折叠后仍显示运行态 |
| --- | --- |
| ![读取图片](docs/evidence/read-image-preview.png) | ![折叠运行](docs/evidence/tool-run-collapsed-running.png) |

| 运行中逐步累积 | 回合结束后的摘要 |
| --- | --- |
| ![累积步骤](docs/evidence/56-timeline-accumulating.png) | ![完成时间线](docs/evidence/57-timeline-finished.png) |

![每回合只出现一条聚合 token 行](docs/evidence/58-turn-usage.png)

![浏览器截图后紧接 read：只保留一张图片，截图降级为普通工具行](docs/evidence/browser-shot-dedup.png)

| 产物画廊（产出优先） | 从画廊打开产物 |
| --- | --- |
| ![产物画廊](docs/evidence/artifacts-panel.png) | ![产物预览](docs/evidence/artifacts-preview.png) |

![工作区切换器](docs/evidence/43-workspace-switch.png)

![从标题栏折叠侧边栏](docs/evidence/sidebar-collapsed.png)

![带最近会话的空状态](docs/evidence/45-home-recent.png)

![重启后重新打开上次会话](docs/evidence/46-session-restore.png)

![软换行的文件预览](docs/evidence/47-file-wrap.png)

![多个文件标签与独立草稿](docs/evidence/67-file-tabs.png)

![切换会话后恢复的每会话草稿](docs/evidence/68-session-drafts.png)

| 两个会话同时运行 | 切回后台会话后回合仍在继续 |
| --- | --- |
| ![并行会话](docs/evidence/120-parallel-background-running.png) | ![切回后台会话](docs/evidence/121-parallel-switch-back.png) |

| 项目 B 在前台时项目 A 继续运行 | 直接跳回另一项目的会话 |
| --- | --- |
| ![跨项目运行](docs/evidence/144-cross-project-running.png) | ![跨项目切换](docs/evidence/145-cross-project-switch.png) |

| Harness 生态包 | 由 todo 驱动的计划卡 |
| --- | --- |
| ![Harness 生态包](docs/evidence/harness-overlay.png) | ![计划卡](docs/evidence/plan-todo-card.png) |

| 浮动计划停靠区 |
| --- |
| ![计划停靠区](docs/evidence/plan-todo-dock.png) |

| Customize → 扩展：包目录与本地 profile 资源 |
| --- |
| ![Profile 资源](docs/evidence/168-customize-extensions-profile.png) |

| 通过原生 MCP 工具调用 Exa 搜索 |
| --- |
| ![Exa MCP](docs/evidence/mcp-exa-search.png) |

| 内联扩展对话框 | 回答写入 ask 卡片 |
| --- | --- |
| ![Ask 对话框](docs/evidence/harness-ask-dialog.png) | ![Ask 卡片](docs/evidence/harness-ask-card.png) |

| 两题问卷合并为一张卡片 | 已答标签与多选 |
| --- | --- |
| ![问卷第一题](docs/evidence/agents-ask-question-1.png) | ![问卷第二题](docs/evidence/agents-ask-question-2.png) |

| 并行子智能体状态条 | 只读抽屉中的子智能体对话 |
| --- | --- |
| ![并行子智能体](docs/evidence/agents-parallel.png) | ![子智能体对话](docs/evidence/agents-chat-drawer.png) |

| 子代理卡片 | 搜索与进程卡片 |
| --- | --- |
| ![子代理](docs/evidence/harness-agent-card.png) | ![搜索与进程](docs/evidence/harness-search-process.png) |

| 历史会话先渲染正文、引擎后台启动 |
| --- |
| ![恢复历史会话](docs/evidence/146-session-restore-transcript.png) |

| 并发写冲突提示与项目警示标记 |
| --- |
| ![并发冲突提示](docs/evidence/147-conflict-warning.png) |

![文件树右键菜单](docs/evidence/69-file-menu.png)

![语法高亮文件预览](docs/evidence/70-syntax-highlight.png)

![对运行中回合进行 steer](docs/evidence/71-steer.png)

![渲染后的 Markdown 预览](docs/evidence/72-markdown-preview.png)

![智能体写入的文件出现在已挂载树中](docs/evidence/73-live-file-tree.png)

![回合结果卡：文件增删统计、网页产物与撤销](docs/evidence/84-turn-result.png)

![过程性回复保持紧凑，只有最终回复带复制](docs/evidence/122-assistant-intermediate.png)

| 三张图片产物排成一行 | 全屏大图预览 |
| --- | --- |
| ![结果图片卡片](docs/evidence/123-turn-result-image.png) | ![浮层图片查看器](docs/evidence/124-image-lightbox.png) |

| 记忆按项目分组（活动栏 → 应用内整页） | 自动提炼写入 wiki 卡片 |
| --- | --- |
| ![记忆 wiki](docs/evidence/133-memory-wiki.png) | ![自动记忆](docs/evidence/135-memory-auto.png) |

![`remember` 工具写入第二条项目事实](docs/evidence/136-memory-tool-write.png)

| 项目名分组与内嵌指令 | 在右侧详情编辑 |
| --- | --- |
| ![项目分组与 AGENTS.md](docs/evidence/163-memory-instructions.png) | ![记忆编辑](docs/evidence/162-memory-editor.png) |

| 设置是整页而不是弹窗 | Customize 复用同一页面骨架 |
| --- | --- |
| ![设置页](docs/evidence/137-settings-page.png) | ![Customize 页](docs/evidence/138-customize-page.png) |

| 记忆整页 | `AGENTS.md` 内嵌查看，按需再打开到文件面板 |
| --- | --- |
| ![记忆页](docs/evidence/139-memory-page.png) | ![内嵌 AGENTS.md](docs/evidence/140-agents-in-app.png) |

![带自己的工具运行与报告的委派子智能体](docs/evidence/75-subagent.png)

![逐个 hunk 审查与回滚](docs/evidence/76-hunk-revert.png)

![带立即运行与内联结果的计划任务](docs/evidence/77-automations.png)

![钉在 diff 上的行区间审查评论](docs/evidence/78-review-comments.png)

![带未保存标记的语法高亮文件编辑器](docs/evidence/80-code-editor.png)

![保存后回到高亮预览](docs/evidence/81-editor-saved.png)

![产物行显示相对工作区的所在目录](docs/evidence/63-artifact-paths.png)

![带最近文件与全部文件的快速打开](docs/evidence/48-quick-open.png)

![快速打开搜索结果](docs/evidence/52-quick-open-search.png)

![窄宽度下换行的输入框动作行](docs/evidence/53-composer-narrow.png)

![斜杠菜单同时列出 Pi 技能与工作台命令](docs/evidence/slash-commands.png)

![选中技能后先变成 chip，继续输入正文再发送](docs/evidence/slash-skill-token.png)

![会话概览](docs/evidence/51-overview.png)

![对话内查找](docs/evidence/49-find-in-conversation.png)

![切换会话后恢复的阅读位置](docs/evidence/50-scroll-restore.png)

![编辑消息并通过 rewind 重发](docs/evidence/44-edit-resend.png)

![折叠的计划行与浮动计划停靠区](docs/evidence/12-plan-card.png)

| 回复操作位于 token 用量行 | 用户气泡下的消息操作 |
| --- | --- |
| ![回复下方的复制与重试操作](docs/evidence/65-message-actions.png) | ![用户消息操作与 token 用量](docs/evidence/20-message-actions.png) |

![悬停显示输入时间，回复底部显示本轮总耗时](docs/evidence/message-time-and-turn-duration.png)

![被中断的回合与重试入口](docs/evidence/127-interrupted-turn-retry.png)

![Git 面板](docs/evidence/14-git-panel.png)

| Customize · 插件 | Customize · 技能 |
| --- | --- |
| ![Customize 插件](docs/evidence/16-customize-plugins.png) | ![Customize 技能](docs/evidence/56-customize-skills.png) |

| Customize · MCP | Settings · 工具 |
| --- | --- |
| ![Customize MCP](docs/evidence/17-customize-mcp.png) | ![Settings 工具](docs/evidence/54-settings-tools.png) |

| Customize · Registry | 插件已安装 |
| --- | --- |
| ![一键安装的 Registry](docs/evidence/57-customize-registry.png) | ![插件插槽与命令生效](docs/evidence/03-plugin-installed.png) |

| Customize · Providers | 新增 Provider |
| --- | --- |
| ![自定义与系统 provider 列表](docs/evidence/56-providers-page.png) | ![协议、密钥与模型拉取表单](docs/evidence/57-providers-form.png) |

![Settings · Providers：能力图标、模型自带上下文窗口与 DEFAULT 标记](docs/evidence/170-model-switch.png)

![保存后的 provider 实时贡献模型](docs/evidence/58-providers-saved.png)

![带 CDP 的浏览器面板](docs/evidence/18-browser-panel.png)

![独立的浏览器标签与逐页 CDP target](docs/evidence/61-browser-tabs.png)

![窄面板内响应式页面保持 100%](docs/evidence/browser-fit-width.png)

![固定宽度页面按需缩小到恰好放下](docs/evidence/browser-fit-scaled.png)

![截图裁剪到页面主内容](docs/evidence/125-browser-shot-content.png)

![浏览器页面操作菜单](docs/evidence/browser-actions-menu.png)

![拾取页面元素并显示尺寸、颜色与字体](docs/evidence/browser-annotate-pick.png)

![批注与页面截图一起发送给智能体](docs/evidence/browser-annotate-sent.png)

![最窄检查器下批注胶囊仍保持可读尺寸](docs/evidence/83-annotate-scaled.png)

![在内置浏览器预览本地 HTML 文件](docs/evidence/browser-file-preview.png)

![产物行提供在浏览器中打开](docs/evidence/artifact-web-action.png)

![检查器展开为整窗](docs/evidence/browser-panel-expanded.png)

![全屏面板与收起的对话浮层](docs/evidence/browser-expanded-chat.png)

![对话浮层展开在页面上方](docs/evidence/browser-expanded-chat-open.png)

![browser_navigate 自行打开面板与第一页](docs/evidence/64-browser-auto-open.png)

![持久 PTY 终端](docs/evidence/19-terminal-panel.png)

![独立终端标签](docs/evidence/60-terminal-tabs.png)

![上下文计量与思考等级](docs/evidence/23-context-controls.png)

| 模型旁的思考等级 | 窄输入框仍保持每个控件分离 |
| --- | --- |
| ![输入框底部的思考等级](docs/evidence/62-thinking-chip.png) | ![带思考与访问 chip 的窄输入框](docs/evidence/62-thinking-chip-narrow.png) |

| 附件菜单 | 文本文件内联为上下文 |
| --- | --- |
| ![附件菜单](docs/evidence/36-attach-menu.png) | ![文件附件](docs/evidence/37-file-attachment.png) |

![带 provider 侧栏与思考等级的双栏模型选择器](docs/evidence/38-model-picker.png)

| 独立的思考等级菜单 | 内置浏览器打开网页 |
| --- | --- |
| ![思考等级菜单](docs/evidence/thinking-level-menu.png) | ![内置浏览器](docs/evidence/17-browser-panel.png) |

![终端字体设置：11px 与 Nerd Font](docs/evidence/33-terminal-settings.png)

| 布局开关 | 岛屿布局 |
| --- | --- |
| ![外观里的布局开关](docs/evidence/70-layout-settings.png) | ![岛屿布局](docs/evidence/71-islands-layout.png) |

![关闭全部侧边面板后对话占满窗口](docs/evidence/72-layout-panels-hidden.png)

| 活动栏打开 Customize | 跳回实时尾部 |
| --- | --- |
| ![Customize 插件](docs/evidence/39-customize-plugins.png) | ![跳到最新](docs/evidence/40-jump-latest.png) |

![带折叠思考与工具摘要的回合时间线](docs/evidence/41-turn-timeline.png)

![回合运行中流式输出的 bash](docs/evidence/42-live-tool-output.png)

![默认开启的 codemode 脚本执行](docs/evidence/codemode-default.png)

![会话历史：rewind 与 fork](docs/evidence/24-session-history.png)

![右侧检查器中的会话级产物与预览](docs/evidence/128-session-inspector.png)

![MCP 服务器管理器](docs/evidence/25-mcp-manager.png)

| MCP 表单编辑 | MCP JSON 编辑 |
| --- | --- |
| ![MCP 表单](docs/evidence/mcp-form-editor.png) | ![MCP JSON](docs/evidence/mcp-json-editor.png) |

![桌面通知设置](docs/evidence/26-notifications.png)

![跨会话与文件的全局搜索](docs/evidence/27-global-search.png)

![带项目标签的跨项目会话命中](docs/evidence/59-cross-project-search.png)

![在命中行打开的搜索结果](docs/evidence/28-search-open-file.png)

![内联文件编辑器](docs/evidence/29-file-editor.png)

![从检查器保存文件](docs/evidence/30-file-saved.png)

![按项目分组的会话行，钉住的会话排在最前](docs/evidence/68-session-rows.png)

![独占一行并带图标操作的会话标题](docs/evidence/66-session-actions.png)

![会话导出与归档](docs/evidence/33-session-archived.png)

![可编辑快捷键](docs/evidence/25-shortcuts-settings.png)

![用改绑后的快捷键打开命令面板](docs/evidence/35-shortcut-palette.png)

![真实回合中的图片附件](docs/evidence/22-image-turn.png)

打包应用从 `release/mac-arm64/Pi Workbench.app` 启动；该次运行通过真实 Pi 会话创建文件、
渲染插件 diff 卡片，并从打包二进制回滚。截图来自该构建，而不是开发服务器。

## 分发与源码保护

```bash
pnpm dist                                   # 产出 release/ 下的 .app 与 DMG
pnpm dist:fast                              # 同上但跳过混淆，本机自测用
DMG_PASSWORD='…' pnpm dist:encrypted        # AES-256 加密 DMG
```

构建会打包内置插件、混淆主进程 / preload / 渲染层 bundle 与每个插件 `main.mjs`，再启用 Electron
fuses（禁止 `ELECTRON_RUN_AS_NODE`、`NODE_OPTIONS`、`--inspect`，启用 ASAR 完整性校验与仅从
asar 加载）。当前应用未签名，Gatekeeper 需要手动打开。各层保护的真实边界、为什么 V8 字节码在
本项目中不可行，以及签名 / 公证所需环境变量，见 `docs/distribution.md`。
混淆按内容哈希缓存在 `.workbench/cache/obfuscate`，重复打包只处理真正变化的文件；`dist:fast`
则完全跳过混淆。
内置 `rg`/`fd`、登录 shell `PATH` 合并与设置页「运行时」探测的关系见 `docs/runtime.md`。

## 风险与待办

- Electron 固定为 `43.3.0`。Electron 45 曾下载并通过校验和验证，但在这台 macOS 主机上启动时被
  终止（`SIGKILL`）；Electron 43 正常运行。打包路径使用同一固定版本。
- 分发的 macOS 应用未签名也未公证，Gatekeeper 可能需要手动确认。这是本地第一版，不是公开发布。
- 插件代码按设计运行在同一个渲染器里并拥有完整应用权限（无沙箱）。只安装你信任的插件。清单校验
  防的是路径逃逸与错误身份，不是恶意代码。
- 危险命令护栏是交互护栏，不是安全边界。它匹配明显的命令模式，带混淆的 shell、脚本或 `bash`
  之外的工具可以绕过。无人值守会话在超时后拒绝；它不能替代操作系统隔离。
- diff 快照只覆盖 `write` 与 `edit`，跳过大于 400 KB 的文件，且基于行、没有行内高亮。超过 LCS
  预算的重写会渲染为整体替换，截断的二进制/大文件会拒绝回滚而不是猜测。
- Pi 原生扩展与 MCP 服务器默认加载。e2e 使用 `PI_WORKBENCH_NATIVE=off` 获得确定性证据。
  Settings → Capabilities 列出工具、技能、MCP 服务器（仅名称/传输/描述，绝不含命令或 env）与
  原生加载器诊断。
- 对话流尚未虚拟化。脚本化 200 回合回放在本机约 0.1 s 绘制完成，因此不是当前瓶颈，但数千回合的
  文件尚未测试。全局搜索对最近会话文件与工作区使用有序子串匹配（不是排序/FTS 索引）。工作区、
  会话、窗口边界、侧边栏宽度、检查器宽度与当前检查器标签会跨启动记忆。阅读位置按会话为运行中的
  应用记忆（锚定视口顶部消息，因此能承受流式期间行高变化），但不跨重启；也没有自动更新通道。
  对话内查找在每次回合更新时重新遍历已渲染记录（与文本长度线性相关），关闭查找条时释放范围。
  变更审查对每个展开文件挂载一个 `FileDiff`，而不是虚拟化的多文件 `CodeView`。
- 图片附件上限为四个文件、每个 8 MB，并依赖模型声明支持图片输入；纯文本模型会拒绝该回合。附件
  不写入工作区，因此还没有可复用的附件库。
- 审批刻意保持窄边界：应用以完全访问运行，只拦截明显的破坏性 shell 模式。目前没有逐工具策略
  编辑器或可编辑白名单。
- 审查评论按 Pi 会话与绝对文件路径持久化在插件数据中。重新打开 `⌘⇧G` 会恢复线程，但智能体重写
  文件后行锚点不会重基，因此过期线程可能指向偏移后的区间；捕获的代码片段仍会展示给模型。
- 构建时桩掉了 Shiki 的惰性语言/主题目录，因为所有工作台表面都固定使用内置 Highlights 后端；
  `plugins/builtin/changes/build` 约 1.9 MB 而不是 13 MB。若某个插件从内置 bundle 中显式请求
  Shiki 后端，将没有语法定义，因此新表面必须保持 `preferredHighlighter: "highlights"`。
- Pi 原生兼容只通过公开 SDK API 实现。没有修改或 fork Pi 源码，也没有写入任何 `~/.pi` 或
  `~/.agents` 文件。

## 仓库结构

```text
apps/desktop          Electron 主进程、preload 与 React 渲染层
build                 应用图标源文件（SVG）与打包用的 icns/png
packages/plugin-api   公开契约、清单校验、主题 token
packages/plugin-host  插件生命周期、主题注册表、贡献注册表
packages/pi-bridge    Pi SDK 引擎、事件映射、原生资源发现
plugins/builtin       工作台自身功能插件
plugins/example-focus 覆盖全部贡献类型的第三方示例
scripts               headless Pi、插件打包、e2e、打包冒烟、发布打包
docs                  架构、Pi 集成、插件 API、证据
```
