---
name: plugin-development
description: Build, extend, debug and publish WanderPilot plugins. Use when the user asks to add or change a workbench capability (command, panel, tool, provider, theme, skill, menu, file/artifact renderer), create a plugin from scratch, fix a plugin that fails to load, or package an extension for others to install.
---

# WanderPilot 插件开发

工作台的能力通过插件扩展。插件是应用数据目录下的一个独立文件夹，不改应用源码，也不
依赖应用内部的构建脚本。本技能只讲插件契约与开发流程；字段细节以
`references/api.md` 为准，完整可运行示例见 `references/example.md`。

## 0. 开工前想清楚，该问的才问

**不要从一句「帮我做个插件」直接开始写 `plugin.json`。** 猜错需求的代价不是改一行，
而是整个骨架推翻——贡献点选错，`main.mjs` 和 UI 都得重写。

但**也不是什么都问**（见本节末尾「该自己决定的，绝不要问」）。先把需求想清楚，
只把真正挡住你的那几点拿去确认，一次问一两个，不要抛十个问题。

### 第一轮：它做什么（必问）

用户通常说的是「我想要一个能 XX 的东西」，这还不够。要问出**输入和输出**：

- 它在什么时候被触发？用户点一下、跑完一个回合、还是常驻看着？
- 它的结果给谁看？只给人看、只给 Agent 用、还是两边都要？
- 它有没有需要记住的状态？（跨会话、跨工作区，还是用完就丢）

这三个决定**贡献点**，而贡献点是第一个岔路：

| 回答 | 贡献点 |
| --- | --- |
| 「我点一下它做件事」 | `contributes.commands` |
| 「Agent 应该能自己调它」 | `ctx.agent.registerTool` |
| 「我要一直看着它的状态」 | `contributes.ui` |
| 「两边都要」 | 命令/工具 + UI，**同一个插件** |

### 第二轮：要不要界面（有界面才问）

如果需要界面，才进入 **§4** 问位置。**可以多选**——右侧面板 + 状态栏是常见组合。

同时要问清楚：

- **界面里要能操作，还是只是展示？** 只展示可以做得极简；要操作就得有命令或工具兜底。
- **数据从哪来？** 插件自己算、调外部 API、还是读工作区文件？调外部 API 就要问密钥怎么给
  （`ctx.secrets`，不是写死在代码里）。

### 第三轮：什么时候激活（容易被忽略）

```json
"activationEvents": ["onStartup"]
```

- 声明了 **工具或 Provider** 的插件**必须** `onStartup`，否则激活前它们不存在，
  Agent 根本看不到。
- 只是命令的插件可以用 `["onCommand:todo.clear"]`，平时不占内存。
- 常驻面板必须 `onStartup`。

问「这个插件应该一直待命，还是用到才加载」，把它翻成上面的规则。

### 第四轮：数据放哪（只要存东西就问）

三种作用域，选错会互相污染：

| 用哪个 | 适合 | 不适合 |
| --- | --- | --- |
| `ctx.store` | 插件自己的状态（设置、最后位置） | 大数据、二进制 |
| `ctx.settings` | 用户在设置界面能改的配置项 | 需要保密的值 |
| `ctx.secrets` | API key、令牌 | 普通配置 |

问「这个值用户需要自己改吗 / 是密钥吗」，就能定位到哪一个。

### 开工前的自检

写完 `plugin.json` 之前，你应该能回答这四句：

1. 它做什么，触发条件是什么
2. 结果给谁看，要不要界面，界面在哪
3. 什么时候激活
4. 有没有要持久化的东西，放哪个作用域

**答不上就别写代码**——这四句里的每一句，改起来都比写新代码贵。

### 该自己决定的，绝不要问

提问是有成本的：打断对方、消耗他的注意力、暴露你没在思考。**先判断复杂度，再决定问不问。**

**自己决定，直接做**（这些问了显得没主见）：

- 文件结构、模块怎么拆、函数叫什么名字
- 用 `store` 还是 `settings`（看文档就能定；只有「是不是密钥」值得确认）
- 面板里按钮的措辞、顺序、间距、图标选哪个
- 用 `chat.aside` 还是 `right.panel`——**按 §4 的表自己挑最合适的，报告你的选择即可，
  不用让对方选**。他不满意会说
- 错误处理怎么写、要不要加 loading、日志打在哪
- CSS 变量怎么用（§7 有表）
- 命令 id 怎么起名

**必须问**（问了是专业，不问是猜）：

- **这个插件到底要做什么**——需求本身，这是唯一不能猜的
- 涉及**不可逆或破坏性**的操作（删文件、覆盖数据、对外发消息）
- 涉及**钱、密钥、隐私数据**怎么处理
- 两种方案**代价差很大**且看不出偏好时（比如「要不要内置 30MB 依赖」）
- **真实需求和他的描述冲突**时（他说「简单弄一下」，但描述里全是复杂交互）

### 判断标准

拿不准的时候问自己一句：**「如果我猜错了，返工要多久？」**

- 几分钟 → 自己决定，错了改
- 几小时 → 问一句，省下半天
- 推倒重来 → 必须问清楚

**还有一条更实用的**：能自己查文档/读代码得出结论的，就不要问人。
`api.md` 里有的东西去查，不要在对话里问「`ctx.store` 怎么用」。

### 交付时说清楚你的判断

自己决定的部分，**在最后说明你选了什么、为什么**。比如：

> 界面放在右侧面板（`right.panel`）——数据要看很久，状态栏那点宽度放不下。
> 如果你更想让它常驻底部，我改一下 slot 就行。

这样对方有机会纠正，但不会被中断。**这比一开始就问更省时间。**

## 1. 边界

**先分清两件事：什么不能商量，什么只是我们提供的便利。**

真正不能商量的只有两条 —— 它们是加载器的工作方式，不是风格偏好：

1. **入口导出 `mount(root, api)`，返回清理函数。** 宿主靠它挂载和卸载。
2. **清单字段合法、路径不逃出插件目录。** 否则插件装不上。

除此之外**全是便利，不是要求**。宿主提供这些，你用不用都行：

| 宿主提供 | 你可以 |
| --- | --- |
| React 实例（`api.react`，几乎零体积） | 用共享的，或者自己打包一份（贵，但随你） |
| `lucide` 图标 + `iconSvg` | 用，或者自带图标集 |
| `--panel-*` 尺寸阶梯 | 跟，或者自己定一套（内部自洽就行） |
| `api.i18n`、`api.store`、`api.settings` | 用，或者自己管（但用户可见文案仍要能切语言） |

**判定标准是「宿主能不能正确加载和卸载它」，不是「它长得像不像内置插件」。**
共享的东西省的是你的时间，不是替你做决定。

### 「跟宿主一致」到什么程度

这件事值得说清楚，因为它决定了你的插件能有多少自己的样子。

| 层面 | 要不要跟宿主一致 | 为什么 |
| --- | --- | --- |
| **能用、能卸载** | **必须** | `mount` 契约、清单合法。不一致就装不上 |
| **响应主题切换** | **必须** | 用 `--color-*` / `--font-*` 这类变量取色。写死 `#fff` 会在深色主题下变成一块白斑 —— 那是坏了，不是风格 |
| **能切语言** | **必须** | 用户可见文案走 i18n。写死中文，英文用户看不懂 |
| **无障碍** | **必须** | 焦点可见、对比度够、键盘可达。这是功能，不是品味 |
| **字号、间距、圆角** | 建议 | 跟宿主省事，自己定一套也行 —— 只要内部自洽 |
| **视觉语言**（配色倾向、布局骨架、图标风格、动效） | **随便** | 这是你的插件自己的事。宿主的插件长什么样，和你没关系 |

分界线在**「坏了」和「不一样」**之间：

- 深色主题下白底黑字 → **坏了**
- 你的面板看起来和内置面板完全不是一家 → **不一样，但可以**

**不要为了「统一」牺牲你想做的东西。** 一个专门画图的面板本来就不该长得像文件列表；
一个仪表盘该有自己的数字层级，而不是套用面板的行高。共享 token 的用途是让你不用自己
维护一套主题映射，不是让你的插件变成内置插件的复制品。

- 只使用公开插件 API；不要修改、fork 或依赖 Pi 的内部实现。
- 不写用户的 `~/.pi`、`~/.agents`；插件自己的状态用插件 store、settings 和 secrets。
- 用户可见文案全部走 i18n：清单字符串用 `plugin.nls.json`，UI 用 `api.i18n.scope`，主模块
  用 `ctx.i18n.scope`（命令与通知不要写死中文或英文）。
- **图标：建议从 `lucide` 取，不强制。** 一个图标约 400 字节（打包器会 tree-shake，
  不是 25 MB），省事且和宿主同源。但你完全可以自带图标集 —— 只要**统一粗细和视觉重量**，
  别让同一面板里两个图标看起来像两套系统。手画路径唯一真正的问题是：它会在下一次设计
  调整后和你自己的图标集脱钩，而且两个意思相同、粗细不同的图标并排时只有用户看得出别扭。

  这个仓库里的内置插件用：

      import { iconSvg } from "@wanderpilot/plugin-api/icons";
      import { Pencil } from "lucide";
      button.innerHTML = iconSvg(Pencil, { size: 13 });

  **自己打包的插件没有那条 alias**（它是构建期的路径映射，不出现在运行时的插件环境里），
  把下面这段放进插件即可，行为和上面完全一致：

      // 把 lucide 的 iconNode（[["path", { d }], …]）转成 svg 字符串
      export function iconSvg(node, { size = 14, strokeWidth = 1.6 } = {}) {
        const body = node
          .map(([tag, attrs]) =>
            `<${tag} ` +
            Object.entries(attrs).map(([k, v]) => `${k}="${String(v).replace(/"/g, "&quot;")}"`).join(" ") +
            "/>")
          .join("");
        return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none"` +
          ` stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round"` +
          ` stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
      }

  描边固定 `currentColor`：写死颜色就跟不上主题，那是功能缺陷不是风格问题。
- 禁止 emoji 当图标；颜色与间距用主题 token，不硬编码品牌色。
- `capabilities` 是安装披露，不是权限边界；不要把插件描述成沙箱。

## 2. 先选贡献点

| 需求 | 贡献点 |
| --- | --- |
| 可执行动作、快捷键 | `contributes.commands` + `ctx.commands.handle` |
| 常驻面板/状态条/浮动区 | `contributes.ui` + `slot`（位置自己定，见 §4） |
| 接管某个工具的输出 | `contributes.chatBlocks` |
| `@` 文件/上下文来源 | `contributes.context` |
| 右键菜单 | `contributes.menus` + `when` |
| 自定义文件预览 | `contributes.fileViewers` |
| 产物行渲染 | `contributes.artifactRenderers` |
| 主题 / 技能 | `contributes.themes` / `contributes.skills` |
| 给 Agent 加工具 | `ctx.agent.registerTool`（需 `onStartup`） |
| 新增模型提供商 | `ctx.agent.registerProvider`（需 `onStartup`） |
| 配置项 / 密钥 | `contributes.configuration` + `ctx.settings` / `ctx.secrets` |

一个插件可以同时声明多种贡献；不要为每个小功能拆一个插件。

## 3. 放哪里

安装后的插件位于应用数据目录的 `plugins/<id>/`。macOS 默认是
`~/Library/Application Support/WanderPilot/workbench/plugins/<id>/`。

开发时可以直接把文件夹放进去，也可以走 Customize → Plugins → Add plugin 选择目录。
启停、安装、卸载都是热插拔，不需要重启应用。插件目录内的入口、主题和技能路径必须是
相对路径，不能逃出插件目录。

## 4. 界面放在哪：自己判断，说清选择

**默认自己决定** —— 按下面的对照表挑最合适的，报告你的选择即可。规则见 §0
「该自己决定的，绝不要问」。

只有两种情况才去问：功能本身含糊到看不出该放哪；或者两个位置的代价差很大，
而你确实看不出对方偏好。

**不要**把 16 个 slot 列成一堆让对方选。他不该知道 `chat.aside` 是什么。

### 按功能推荐的对照表

照这张表挑一个（或两个），不用把表给对方看。

| 插件在做什么 | 推荐 | 为什么 |
|---|---|---|
| 常驻的工作面板（日志、文件树、调试器） | `right.panel` | 和现有面板并列，空间最大，用户熟悉 |
| 和当前会话强相关（记忆、待办、计划） | `chat.aside` | 切会话跟着换，不会串到别的对话 |
| 全局功能入口（工具集合、快捷命令） | `app.rail.top` / `app.rail.bottom` | 一个图标，点开展开，最省地方 |
| 状态显示（模型、token、网络） | `statusbar.left` / `statusbar.right` | 一行文字，永远可见，不占布局 |
| 输入框旁边的快捷动作 | `composer.actions` | 贴着输入框，发送前顺手点 |
| 对话顶部的切换/工具栏 | `chat.header` | 只影响当前会话的头部 |
| 会话列表顶部的筛选/搜索 | `sidebar.header` | 和列表本身是一体的 |
| 临时弹窗（确认、向导、设置） | `overlay` | 模态，遮住全屏，用完就关 |
| 常驻装饰（角落动画、壁纸、氛围） | `overlay.persistent` | 一直显示且不挡点击，`overlay` 做不到这点 |

### 完整 slot 清单（写代码时查）

| slot | 位置 | 适合 | 注意 |
|---|---|---|---|
| `titlebar.right` | 标题栏右侧 | 全局按钮 | 空间很窄，只放图标 |
| `app.rail.top` | 左侧图标栏，上半 | 主功能入口 | 只有图标，没有文字 |
| `app.rail.bottom` | 左侧图标栏，下半 | 设置、帮助类 | 同上 |
| `sidebar.header` | 会话列表顶部 | 筛选、搜索 | 高度有限 |
| `sidebar.primary` | 会话列表主体 | **不要用** | 这是会话列表本身 |
| `sidebar.bottom` | 会话列表底部 | 统计、账户 | 高度有限 |
| `chat.header` | 对话区顶部 | 会话级工具栏 | 和标题抢空间 |
| `chat.aside` | 对话区侧边 | 会话相关内容 | 窄，切会话会换内容 |
| `chat.floating` | 对话区悬浮层 | 可拖动的浮窗 | 会遮住内容，谨慎用 |
| `chat.activity` | 对话区活动条 | 进度、状态 | 只在跑任务时出现 |
| `composer.actions` | 输入框按钮区 | 快捷动作 | 一行，放不下几个 |
| `right.panel` | 右侧面板 | 主力工作面板 | 和浏览器/终端共用标签栏 |
| `statusbar.left` | 状态栏左侧 | 状态文字 | 一行，长度有限 |
| `statusbar.right` | 状态栏右侧 | 状态文字 | 同上 |
| `overlay` | 模态浮层 | 弹窗、向导 | 模态，会挡住操作 |
| `overlay.persistent` | 常驻图层 | 装饰、氛围 | 默认 `pointer-events: none` |

`sidebar.primary` 是会话列表本体，插件放进去会把列表挤变形。如果用户说
「放在侧边栏」，问清楚是**会话列表那一栏**（`sidebar.header` / `sidebar.bottom`）
还是**右侧面板**（`right.panel`）——这两个是最常被混为一谈的。

### 一个插件可以有好几个位置

`contributes.ui` 是**数组**（上限 20），不是只能挑一个。面板 + 状态栏摘要、
图标栏入口 + 右侧面板，都是正常的形状 —— 各自给一个 `id`、指向各自的 `entry`：

```json
"ui": [
  { "id": "demo.panel",  "slot": "right.panel",    "entry": "ui/panel.mjs" },
  { "id": "demo.status", "slot": "statusbar.right", "entry": "ui/status.mjs" }
]
```

所以问用户位置时，**可以多选**。常见的组合：

- 右侧面板放主体，状态栏放一行摘要
- 图标栏放入口，对话区侧边放实际内容
- 对话区头部放开关，右侧面板放面板本体

真要拆成两个插件是错的：同一个功能拆开就没有共享的 `store` 和 `rpc` 了。

### 怎么报告你的选择

一句话说清选了什么、为什么，附一句「不满意可以换」：

- 看的多、待得久 → `right.panel`
- 和对话相关 → `chat.aside`
- 只是个开关 → `app.rail.top`
- 一行信息 → `statusbar.right`

**§0「交付时说清楚你的判断」已经给了话术**，这里不重复。


## 5. 最小骨架

```text
<plugin-id>/
  plugin.json
  main.mjs                  # 有宿主侧逻辑时
  ui/<panel>.mjs            # 有 UI 时
  skills/<skill>/SKILL.md   # 给 Agent 的技能
  themes/<name>.json        # 主题
  plugin.nls.json           # 清单多语言
```

### 字段硬约束

清单校验用的是 zod schema，写错会直接 fallback 成 `invalid:<dir> · v0.0.0`（界面全丢，只有日志）。

| 字段 | 约束 | 示例 |
| --- | --- | --- |
| 插件 `id` | `^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$`，3-64 | `"example.todo"` ✅ `"example.todoList"` ❌ |
| 命令 `id` / UI `id` | `^[a-z0-9][a-z0-9._-]*$`（**全小写，点分隔**） | `"todo.add"` ✅ `"todo.clearDone"` ❌ |
| 配置项 `key` | `^[a-z][a-zA-Z0-9._-]{0,63}$`（首字母小写，后续允许大写） | `"maxItems"` ✅ |
| 命令 `title` ≤ 80，`description` ≤ 240，`keybinding` ≤ 40 | |
| `activationEvents` | `onStartup` / `onCommand:<小写id>` / `workspaceContains:<path>` |
| 任何 `entry`/`main` | 相对路径，不得以 `/` 或 `\` 开头，不得含 `..` |
| `version` | semver，如 `"0.1.0"` |

**命名习惯**：命令 id 用 `todo.clear-done` 或 `todo.clear_done`，不要用 camelCase。

```json
{
  "id": "example.focus",
  "name": "%plugin.name%",
  "version": "0.1.0",
  "apiVersion": "1.0",
  "description": "%plugin.description%",
  "main": "main.mjs",
  "activationEvents": ["onStartup"],
  "contributes": {
    "commands": [{ "id": "focus.start", "title": "%command.start%" }],
    "ui": [
      {
        "id": "focus.hud",
        "slot": "chat.aside",
        "title": "%panel.title%",
        "entry": "ui/hud.mjs",
        "order": 10
      }
    ]
  }
}
```

只要技能或主题的插件可以用 `activationEvents: ["onCommand:..."]` 保持惰性；声明工具或
Provider 的插件必须 `onStartup`，否则激活前它们不存在。

## 6. 主模块

```js
export function activate(ctx) {
  ctx.commands.handle("focus.start", async () => {
    await ctx.store.set({ startedAt: Date.now() });
    ctx.notify("Focus block started", "success");
    return { refresh: true };
  });

  ctx.agent.registerTool({ name, label, description, parameters, execute });
  return () => {};
}
```

- `ctx.data` 是激活时的快照；读写持久化用 `ctx.store.get()/set()`。
- 配置与凭据用 `ctx.settings`、`ctx.secrets`；不要把明文写进 store。
- 诊断用 `ctx.log` 与 `ctx.output.createChannel()`；日志会出现在 Customize → Plugins → Logs。
- 长任务用 `ctx.ui.progress()`，它带可取消的 `task.signal`。
- `ctx.watch()` 监听工作区，工作区切换或停用时自动释放。
- 跨进程/跨插件的数据必须可结构化克隆，函数和类实例传不过去。

## 7. UI 模块

```js
export function mount(root, api) {
  const t = api.i18n.scope({ en: { run: "Run" }, "zh-CN": { run: "运行" } });
  const button = document.createElement("button");
  button.textContent = t("run");
  button.addEventListener("click", () => api.services.commands.invoke("focus.start"));
  root.replaceChildren(button);

  const off = api.i18n.onChange(() => (button.textContent = t("run")));
  return () => {
    off();
  };
}
```

- 入口导出 `mount(root, api)`，返回清理函数；聊天卡片还可导出 `update(root, context)` 原地更新。
- UI 是普通 ES 模块：纯 DOM 或自带框架。宿主不提供 React 内部。
- 需要 npm 依赖时先自行打包成单文件，把 `entry` 指向打包结果；应用不会解析 `node_modules`。
  **框架随意** —— React 可以直接用宿主那一份（产物约 500 字节），Vue / Svelte / Solid
  自己打包。要求和示例见 §7.5。
- `api.store`、`api.settings`、`api.secrets`（只有 `has/set/delete/keys`）是插件作用域。
- `api.rpc` 打通主模块与 UI；`api.events.on` 订阅主题、会话、插件状态等变化。

### UI 尺寸：建议用 chrome 阶梯

面板里的高度和字号**建议用宿主注入的 CSS 变量**，而不是写死 px。

**这是建议不是规定。** 如果你的面板有自己的一套视觉语言（图表、时间轴、画布、仪表盘），
完全可以不套这个阶梯 —— 只要**内部自洽**。真正要避免的不是「和宿主不一样」，而是
「你自己一半跟阶梯、一半写死」，那样在你的面板内部就会出现两套节奏。

跟阶梯的唯一好处是：宿主下次调整 chrome 时你自动跟上，不用改代码。这是一个便利，
不是一条规则。

| 变量 | 值 | 用在哪 |
| --- | --- | --- |
| `--panel-head-h` | 26px | 面板头部 / 工具栏 / 标签条的行高 |
| `--panel-tab-size` + `--panel-tab-weight` | 10.5px / 600 | 面板名（和 Inspector 顶部那排同级） |
| `--panel-subtab-size` + `--panel-subtab-weight` | 10px / 500 | 面板内子视图（如 `ARTIFACTS / FILES`） |
| `--panel-subtab-pad` / `--panel-subtab-tracking` | 3px 7px / .07em | 子标签内边距与字距 |
| `--panel-control-size` | 20px | 方形图标按钮、地址栏、小标签块 |
| `--panel-row-h` | 22px | 列表/标签行的行高 |
| `--panel-code-size` + `--panel-code-line` | 12.5px / 1.55 | 面板内代码预览 |

**阶梯到 12.5px 就封顶了**，这是有意的：面板里的常规文字不该比代码还大。但如果你的
插件有一个**必须一眼读出**的数字或状态（倒计时、总计、剩余额度），它需要比 12.5px 大，
而这里没有 token 可用。这时候：

```css
/* 以 --panel-code-size 为基准做倍数，不要写死 30px。 */
.hero-number {
  font: 600 calc(var(--panel-code-size) * 2.4) var(--font-mono);
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}
```

倍数取 **2.2–2.8**（约 28–35px）。小于 2 就压不住面板，大于 3 在 320px 宽的面板里会溢出。
**这是这个阶梯唯一被允许越界的地方**，而且只能有一个元素用它——两个大数字等于没有大数字。

```css
/* 对 */
.my-tab { font: var(--panel-subtab-weight) var(--panel-subtab-size) var(--font-ui); }
.my-icon-btn { width: var(--panel-control-size); height: var(--panel-control-size); }

/* 错：值看着对，但它不跟着宿主走，下次宿主调整你就掉队了 */
.my-tab { font: 500 10px var(--font-ui); }
.my-icon-btn { width: 24px; height: 24px; }
```

- **两级标签必须同时降字号和字重**（父 10.5/600，子 10/500）。只缩字号不降字重，
  读起来仍是两个同级标题 —— 这是实测过的。
- 方形按钮的 `width` 和 `height` 都要用 `--panel-control-size`，只改一边就不方了。
- 图标建议 13–14px，放进 20px 按钮；图标再大就没有呼吸空间，再小则点不中。
- 活动态用纯底色（`var(--color-selection)`），**不要加边框**；边框会和面板标签的同款
  状态打架，看起来像两个不同的控件体系。
- 面板根节点不要自己加左右 padding：宿主已经在 `.panel-pane` 上给了 6px。
  层层叠加（6 + 5 + 1 + 8）会在 320px 宽的面板里吃掉 20px。

这些变量定义在文档根元素上（`:root`），插件 UI 挂载在普通 DOM 里，所以直接继承得到，
不需要自己声明，也不需要 `@import` 任何东西。第三方插件同样能读到。

宿主只对自己内置的插件做静态检查；外部插件没有这层检查，得自己保证。

面板之外的容器（整页、模态浮层）各有自己的头部尺寸，不要拿面板的阶梯去套：
整页标题 20px/600，浮层沿用页面标题。真正的分界是——面板是工具，页面是文档。

### 视觉与交互：这是插件的分界线

插件功能对不对，用户测一次就知道；插件好不好用，用户描述不出来，但**他每次用都会有点烦**。
那点烦大部分来自两件事：**看不出主次**，和**该能做的事做不到**。

#### 动手之前，先说出一句话

**这个插件的第一眼是什么。**

不是功能描述（「一个专注计时器」），是**视线落点**（「一眼看到还剩 7 分钟」）。
说不出来，通常意味着信息主次还没定——写出来的东西就会所有元素一样重，那就是模板感。

然后照那句话排。不是照「别的插件长什么样」。

#### 交付前的五项验收

这五条不是风格问题，做不到就是没做完。逐条对：

1. **可点的东西有四个状态** —— `hover`、`:focus-visible`、`active`、`:disabled`。
   少一个，用户就会在某一刻以为卡住了。
2. **空 / 加载 / 出错都有交代** —— 空状态写「为什么空、下一步做什么」，不写「暂无数据」；
   超过 200ms 用骨架不用转圈；出错说清哪个操作失败、怎么恢复。
3. **会变的数字用 `tabular-nums`** —— 否则每秒左右抖。时长用 `api.format.duration()`，
   不要自己拼，否则同一个应用里会出现两种时长写法。
4. **窄到 320px 不塌** —— 面板挤窄的时候不换行错位、按钮不被挤出去。
   **窄的时候没问题，宽的时候通常也没问题；反过来不成立**，所以只看窄的。
5. **只用键盘能走完** —— Tab / Enter / Escape 走一遍。走不通的地方就是对键盘用户不存在的地方。

#### 交互不是只有按钮

宿主给了一批交互原语，**大多数插件一个都没用上，因为不知道有**。能用现成的就别自己拼
`<div>`——自己拼的键盘焦点顺序大概率是错的，用户还得重新学一遍怎么用：

| 原语 | 什么时候用 |
| --- | --- |
| `api.ui.pick({ options })` | 让用户从列表挑一个 |
| `api.ui.input({ ... })` | 要用户填一个值（已经是模态 + 校验 + 取消的完整流程） |
| `api.ui.confirm({ ... })` | 破坏性操作前确认 |
| `api.ui.clipboard.writeText(text)` | 复制结果，不用处理权限和焦点 |
| `api.ui.openTranscript({ items })` | 展示一段对话，直接复用主对话的样式 |
| `api.ui.openPanel({ ... })` | 需要更多空间，用完就关，不留 Tab |
| `api.format.duration(ms)` | 显示时长 |
| `api.events.on("chat", …)` | 跟着对话变化，不用自己轮询 |

#### 多想一点

需求只说「专注计时器」，没说要 `tabular-nums`、没说按钮在计时中要 `disabled`、
没说空状态要写「今天还没开始」。**这些都没人说，但少任何一个，用户每天会烦一次。**

这就是插件从「能用」到「好用」的全部距离：在需求之外，替用户想一步。

- 按钮点了会花 2 秒？先把它设成 `disabled` 并改文案，不要让用户再点一次。
- 结果可以复制？加一个 `api.ui.clipboard.writeText`，不要让他手动选中。
- 操作有后果？用 `api.ui.confirm`，而不是直接执行再让他撤销。
- 列表可能很长？给他一个筛选，不要让他滚。

**代价都很小，但不做，用户就得自己想办法。**

#### 详细的设计判据

`references/visual.md` 里有完整的四层：硬性验收、动手前要回答的问题、
「别人都这么做但你要知道自己在用」的默认值、以及做完之后怎么自己看出问题
（缩小看、眯眼看、换假数据、走一遍键盘）。

写 UI 之前读一遍，尤其是 §3——那里列的每一条都不是禁止，是「用之前要有理由」。

#### 什么时候值得停下来问用户

只有三种：视觉本身就是需求（要截图发出去的东西）；两个方向代价差很大；你已经做了两版
拿不准。除此之外**做出来给他看**——对着实物提意见比对着「你希望什么风格？」效率高得多。

## 7.5 用框架写 UI：React / Vue / 随便什么

**宿主不限制你用什么框架。** 它只要求一件事：**入口导出一个 `mount(root, api)`，
返回清理函数**。里面是手写 DOM、React、Vue、Svelte、Solid 还是原生 Web Component，
宿主不关心 —— 那是一个普通 ES 模块。

### React：不要自己打包 React，宿主已经有了

宿主自己就是 React 应用，所以它把**同一份 React 实例**交给你：

```js
// ui/panel.jsx
const { react: React, jsxRuntime } = globalThis.__wanderReact;
const { jsx, jsxs } = jsxRuntime;

export function mount(root, api) {
  const { createRoot, useState } = api.react.react;

  function Panel() {
    const [n, setN] = useState(0);
    return jsxs("div", {
      style: { padding: 12, fontFamily: "var(--font-ui)" },
      children: [
        jsx("div", { children: `count: ${n}` }),
        jsx("button", { type: "button", onClick: () => setN((v) => v + 1), children: "+1" }),
      ],
    });
  }

  const el = document.createElement("div");
  root.appendChild(el);
  const tree = createRoot(el);
  tree.render(jsx(Panel, {}));
  return () => tree.unmount();     // ← 必须卸载，reload 时宿主会调它
}
```

打包它：

```bash
npx esbuild ui/panel.jsx --bundle --format=esm --platform=browser \
  --target=chrome126 --minify --outfile=build/panel.mjs
```

**产物约 500 字节**，因为 React 没打进去。

#### 为什么不能 `import React from "react"`

插件模块**没有 import map**，裸导入解析不了。所以：

- **不要把 react 标成 external** —— `--external:react` 只是不打包，却留下
  `import { jsx } from "react/jsx-runtime"`，运行时直接报解析失败
- **要改写引入**：从 `globalThis.__wanderReact` 或 `api.react` 取

如果想让代码看起来像普通 React，加一个 `ui/react-shim.mjs`：

```js
// ui/react-shim.mjs
const { react, reactDom, jsxRuntime } = globalThis.__wanderReact;
export default react;
// Hooks and every other named export come straight from React. Listing them is
// dull but necessary: `import { useState } from "./react-shim.mjs"` fails at
// bundle time if the name is not re-exported here.
export const {
  createRoot, useState, useEffect, useMemo, useCallback, useRef, useReducer,
  useContext, useLayoutEffect, useId, useTransition, useDeferredValue,
  useSyncExternalStore, startTransition, memo, forwardRef, createContext,
  createElement, cloneElement, Children, Component, Fragment, StrictMode,
  Suspense, lazy,
} = react;
export const { jsx, jsxs } = jsxRuntime;
export const { createPortal, flushSync } = reactDom;
```

其余文件 `import { useState } from "./react-shim.mjs"` 即可，删掉 `react` 的裸导入。
打包加 `--jsx=automatic --jsx-import-source=./ui/react-shim.mjs` 就能继续用 JSX 语法。
这样写出来和普通 React 项目几乎一样，产物体积仍然只有几百字节。

### Vue / Svelte / Solid：自己打包

宿主只共享 React，别的框架得打进产物里。这仍然完全可行 —— 只是体积由你承担：

```bash
# Vue 3，约 60 KB minified
npx vite build            # 或 esbuild + vue 插件
```

要求一样：**入口 `mount(root, api)`，返回清理函数**。Vue 的话：

```js
import { createApp } from "vue";
import Panel from "./Panel.vue";

export function mount(root) {
  const app = createApp(Panel);
  app.mount(root);
  return () => app.unmount();
}
```

### 什么时候值得上框架

| 情况 | 建议 |
| --- | --- |
| 一个数字、一个按钮、一行状态 | **手写 DOM**。打包 200 KB 的框架换一个按钮不划算 |
| 列表、表单、多步状态、动画 | **React（用共享的）**。状态管理白拿，产物还是几百字节 |
| 团队熟悉 Vue/Svelte | **用你熟的**。带进去的体积是真实代价，但开发速度是真实的收益 |

**唯一不可商量的是那两条契约**：`mount(root, api)` 和返回清理函数。其余随便。

### 用 Vite 也行

想看 HMR 的话，Vite 是个合理选择 —— 但要把它配置成**库模式单文件输出**，不是应用：

```js
// vite.config.js
export default {
  build: {
    lib: { entry: "ui/panel.jsx", formats: ["es"], fileName: () => "panel.mjs" },
    outDir: "build",
    emptyOutDir: false,          // 别清掉 plugin.json 之类
  },
  define: { "process.env.NODE_ENV": '"production"' },
};
```

React 那几个模块在 Vite 里同样要用 `rollupOptions.external` **排除**，再靠上面的 shim
从全局取 —— 否则又会打进一份。

## 8. 开发循环与热更新

### 热更新语义

`reload()` 做 deactivate → activate，并**重新 import 一次主模块**（URL 带时间戳，不吃缓存）。
但它**不重新读取 `plugin.json`**：manifest 在进程启动时只读一次，之后仍用内存里那份。

| 你改了什么 | 需要的动作 |
| --- | --- |
| `main.mjs` 的代码（命令实现、工具逻辑） | **Reload 够用** |
| `ui/*.mjs` 的样式或结构 | **Reload 够用** |
| `plugin.nls.json` 的文案 | Reload 够用 |
| 增删命令 / 改 slot / 改 entry / 改 version / 加贡献点 | **必须完全重启** |

UI 模块的 URL 现在是 `?v=<version>-<dir>-<revision>`，`revision` 每次 reload 自增，
所以改 UI 不用再升 version、也不用重启 —— 这是之前的一个 bug（缓存键只有
`version + dir`，开发时两者都不变，reload 拿到的是缓存里的旧模块，看起来像重载没生效）。

**改 manifest 仍然必须重启**，因为 manifest 不在 reload 的读取范围内。判断方法：
你改的是**代码**还是**清单**。代码 → reload；清单 → 重启。

### 什么时候刷新：一张表，一个答案

改完东西，几乎总是同一句话：**调 `plugin_reload`**。

**用 `mode=link` 装插件时，整个流程只有两步：改代码 → `plugin_reload`。** 没有同步、
没有拷贝、不用重启。软链让安装目录直接指向源码，改完就是改完。

| 你做了什么 | 正确动作 | 为什么 |
| --- | --- | --- |
| 改 `ui/*.mjs`（样式、结构、逻辑） | `plugin_reload` | revision 进 URL **路径**，`import "./state.mjs"` 跟着一起变 |
| 给共享模块（`state.mjs` / `audio.mjs` / `locales.mjs`）新增或改名导出 | `plugin_reload` | 同上——路径带了 `r<revision>/`，浏览器不会复用旧模块 |
| 改 `main.mjs`（命令、工具、Provider） | `plugin_reload` | 主模块带时间戳重新 import |
| 改 `plugin.nls.json`（文案） | `plugin_reload` | 激活时重新读 |
| 增删命令 / 改 slot / 改 entry / 改配置项 | **重装或重启应用** | manifest 只在进程启动时读一次 |
| 想清插件状态 | **不要用卸载重装** | 见下 |

（`r<revision>/` 是宿主 2024 年之后的行为。更早的版本只给入口加 `?v=`，共享模块的 import
地址不变，于是加导出后必须手动把 import 的 `?v=N` 加一——那一步现在没有了。）

**两个禁止的动作**，都踩过：

1. **不要用「卸载 + 重装」代替 reload。** `plugin_uninstall` 会
   `delete state.data[id]` 并 `rm -rf` 插件目录——**用户的数据全没了**。有人用这招绕缓存，
   把攒到 10 的计数清成了 0。reload 不碰数据，也不碰目录。
2. **不要动辄重启应用。** 重启是唯一能看清单的地方，但它也是唯一会打断用户的动作。
   只有上表最后一行需要它。

判断方法一句话：**改的是代码 → reload；改的是清单 → 重启。** 其余都不是理由。

### 怎么确认 reload 真的成功了

`plugin_reload` 返回 `active` 就说明新代码跑起来了；`error` 时它会带着堆栈，直接看那段。

再确认一层：`plugin_list` 里这个插件仍是 `active`（而不是 `disabled`）。**不要**用
`ps | grep worker` 之类的进程检查当作判据——内置插件根本不单独起进程，第三方插件的 worker
PID 变了也说明不了代码是否生效。状态字段才是宿主自己的结论。

如果返回 `active` 但行为没变，按这个顺序查：

1. 改的是不是**源码目录**？`mode=link` 时安装目录是软链，改源就等于改装好的；`mode=copy`
   时改源**没装进去**，得重装。
2. 改的是不是 manifest 的贡献点？那需要重装/重启。
3. 还有没有旧模块被别处持有——`api.rpc` 的 handler 是在 `activate` 时注册的，reload 会重注册。

### 刷新之后，把结果摆到用户面前

reload 成功只是「它能跑了」，用户看不到任何东西。面板类插件 reload 之后，宿主会自动切到
它的 Tab（`plugin_reload` 返回里带 `focusedPanel`），所以下一步是**告诉用户去看**，而不是
「已经重载好了」然后结束：

- 有面板：`plugin_reload` 会聚焦它，回一句「面板已切过去，你看看对不对」
- 只有命令：说明怎么触发（命令面板 / `/` 菜单里输入什么）
- 只有工具或 Provider：说明它改了什么、在哪里体现

一句话：**别让用户自己去找你刚改的那个东西。**

### 自动禁用

`installed` 插件 60 秒内连续 3 次运行时错误 → 自动禁用 + toast 通知。builtin 插件只 log
不自动禁用（面板坏了比插件消失好）。被自动禁用的插件写进了 `plugin-state.json` 的
`disabled` 数组，需要手动重新启用或重启。

### 开发步骤

1. 在插件目录写 `plugin.json`、`main.mjs`、UI 入口。
2. 装到 `plugins/<id>/`，在 Customize → Plugins 里 Reload。
3. 命令面板/`/` 菜单验证入口；面板验证挂载与主题。
4. 出错时打开该插件的错误页看失败信息、堆栈与日志；修好再 Reload。
5. **只 reload，不重启。** 改完 `ui/*.mjs` 或 `main.mjs` 调用 `plugin_reload`——它会 bump
   `revision`，UI 模块 URL 随之变化，缓存不会命中旧代码。升 `version` 只是给发布记录用，
   不影响缓存，也**不需要**重启应用。

### 交付前自检

1. **id 正则校验** — 跑一遍所有命令 id、UI id，确认全小写点分隔：
   ```js
   const CJK = /^[a-z0-9][a-z0-9._-]*$/;
   // 检查 plugin.json 里每个 command.id 和 ui.id
   ```
2. **真实加载一次** — 确认 Customize → Plugins 卡片上的版本号 == `plugin.json` 里的
   `version`。如果显示 `invalid:xxx · v0.0.0`，清单校验挂了。
3. **禁用测试** — 禁用插件后，确认命令、面板、工具、Provider、主题全部消失。
4. **没写死尺寸** — `grep` 一遍自己的 UI 样式，确认面板里的高度、字号都来自
   `--panel-*` 变量，而不是 `24px` / `10px` 这样的字面量。

### 症状 → 原因对照

| 症状 | 原因 |
| --- | --- |
| 卡片显示 `invalid:<dir> · v0.0.0`，有日志但无界面 | 清单校验抛错，contributes 全空 |
| 有日志、有工具数，但没有 Tab/Panel | 同上（UI 贡献被丢掉） |
| Reload 后卡片版本号还是旧的 | reload 不重读清单 → 重启 |
| 改了 UI 没变化 | 没 reload，或 reload 失败（看错误页）。升 version 与缓存无关 |
| 插件突然从列表消失 | 60s 内 3 次运行时错误被自动禁用 |
| Tab 出现但内容空白 | UI 入口 mount 抛错。**不要只看状态**，见下 |
| 面板上有一个红色虚线框 | UI 挂载失败，框里就是错误原文 |

### UI 挂载失败时，怎么看懂它

UI 入口的 import 和 `mount()` 都在渲染进程里跑，**在插件激活之后**。所以它失败时：

- 插件的 `status` 仍然是 `active`（激活成功了）
- 面板位置出现一个红色虚线框，**框里就是错误原文**
- 同一个消息会写进这个插件的日志

**所以判断插件是不是真的好的，不能只看 `plugin_list` 的 status。** 按这个顺序查：

1. 看面板上有没红色虚线框 —— 有就是 UI 挂了，框里直接写着原因
2. 没框但也是空白 —— `plugin_logs` 拿日志，找 `[ui]` 开头的条目
3. `plugin_reload` 现在会在返回里带上 UI 错误，并标成失败。**看到它说失败就别去点面板找原因了**，原因已经在返回里

最常见的两条错误原文：

```
does not provide an export named 'xxx'
```

共享模块里的导出名对不上。改了 `shared.mjs` 的导出之后，所有 import 它的地方都要跟着改。

```
Cannot find module .../main.mjs
```

只有 UI 的插件**可以没有 `main.mjs`**。如果看到这条，说明存在版本不匹配 —— 更新宿主。

### 验证要点

- 禁用插件后，它贡献的命令、面板、工具、Provider、主题应立即消失，其他插件不受影响。
- 切换工作区、切换语言、切换主题后，面板不报错、不丢状态。
- 失败路径可读：清单写错有明确字段名，运行时报错能在 Logs 找到堆栈。

### UI 迭代：在真实面板里改，不要先在别处搭一遍

**最容易掉进去的坑：先写一个独立的 HTML 页面把界面调好，再搬进插件。**

看起来省事，实际上把同一份 UI 写了两遍。搬过去之后容器宽度、主题变量、字号阶梯全变了，
所以还得重调一轮 —— 而这一轮才是真正花时间的。**调完即成品**，只有直接在插件里做才成立。

正确的循环只有两步：

1. 改 `ui/panel.mjs`
2. `plugin_reload("your.plugin")` —— 面板当场刷新

**没有构建步骤。** 你的插件是纯 ES 模块，宿主直接加载源码，改完存盘就是改完了。
（只有想用 npm 包时才需要自己打包一次，见 §7；那种插件要重新打包再 reload。）

没有构建等待，没有搬运动作。看到的就是最终效果。

**什么时候才值得离开真实面板**，只有两种情况：

- 想验证**逻辑**（状态机、算出错、清理函数）—— 那种事不需要看，用下面那个 mock harness
  写断言比截图快得多
- 应用起不来，或者插件根本装不上 —— 那时的目标不是调样式

样式、间距、层级、对比度这类事，**永远在真实面板里看**。

### 用 mock api 验逻辑，不靠看代码

UI 是普通 ES 模块 + DOM，可以脱离应用运行。这是**最高性价比的一步**——它抓到的 bug
（空 `aria-label`、永远渲染不出的骨架、错误的解构引用）没有一个是重读 CSS 能发现的。

```js
// harness.mjs —— node harness.mjs 即可，不需要安装插件、不需要开应用
import { JSDOM } from "jsdom";
import { mount } from "./ui/hud.mjs";

const dom = new JSDOM(`<div id="root"></div>`);
globalThis.document = dom.window.document;

// 只实现你要用到的那几个方法，其余留空即可
const store = { startedAt: Date.now() - 60_000, minutes: 25 };
const api = {
  plugin: { name: "Focus Studio" },
  store: { get: async () => store, set: async (v) => Object.assign(store, v) },
  settings: { get: async () => ({ duration: 25 }) },
  i18n: { scope: () => (k, v) => `${k}${v ? JSON.stringify(v) : ""}`, onChange: () => () => {} },
  events: { on: () => () => {} },
  format: { duration: (ms) => `${Math.floor(ms / 60000)}:00`, time: (s) => s },
  services: { commands: { invoke: async () => {} } },
  ui: { toast: () => {}, confirm: async () => true,
        clipboard: { writeText: async () => {}, readText: async () => "", writeImage: async () => true } },
};

const root = document.getElementById("root");
root.dataset.pwUi = "focus-hud";
const dispose = mount(root, api);

// 断言的是行为，不是外观
console.assert(root.querySelector("[data-time]").textContent.includes(":"), "倒计时没渲染");
console.assert(root.querySelector(".hud").dataset.state === "running", "状态不对");
dispose();
```

三个必须测的：**初始渲染**（不是空白）、**点一下之后**（状态真的变了）、
**清理函数**（`dispose()` 之后事件真的解绑了）。

要量尺寸和颜色就再套一个 `puppeteer-core`，把 `root` 的 `getBoundingClientRect()` 和
`getComputedStyle` 读出来——**窄到 320px 量一次**，这是 §7 验收第 4 条唯一可靠的验证方式。

## 9. 常见错误

- 没有插件入口的概念，把功能硬编码进应用外壳。
- 只声明 `onCommand` 却贡献工具或 Provider。
- 清单里写绝对路径或 `../` 跳出插件目录。
- UI 直接 `import` npm 包却没有打包，`entry` 仍指向源码。
- 只补一种语言的清单文案，或 UI 文案硬编码。
- 把 `capabilities` 当成权限系统来做方案。
- 命令 id 用了 camelCase（如 `todo.clearDone`），校验失败导致整个 contributes 丢失。
- 面板里的高度字号写死 px。宿主下次调整 chrome 阶梯时，你的面板会成为唯一没跟上的那个。
- 子标签只缩字号不降字重，结果和面板名读起来是同级标题。
- 活动态加边框（`border: 1px solid ...`）。内置面板用纯底色，混在一起像两套控件体系。
- 面板根节点自己再加一圈左右 padding。宿主已给 6px，层层叠加会吃掉窄面板的宽度。

## 10. 分发

- 交付物就是插件目录：清单、主模块、打包后的 UI、主题、技能、`plugin.nls.json`。
- 发布前升 `version`，更新 `description` 与 `capabilities` 披露。
- 安装方式：Customize → Plugins → Add plugin 选择目录。需要市场条目时，由宿主目录提供
  `checksums` 与 `minAppVersion` 校验；插件作者只需保证目录内容与版本一致。

## 11. 参考

- `references/api.md`：清单字段、贡献点、`ctx`/UI API、服务、主题、隔离与分发规则。
- `references/example.md`：从零到可安装的完整插件（命令、面板、工具、技能、主题）。
  它的 UI 部分**刻意不给 CSS**——结构和注释里的要求写全，样式留给你，因为同一个功能
  放在不同位置就该长成不同样子。
- `references/visual.md`：设计判据。硬性验收、动手前要回答的问题、默认值的代价、
  以及做完之后怎么自己看出问题。**写 UI 之前读它。**
