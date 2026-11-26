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

- 只使用公开插件 API；不要修改、fork 或依赖 Pi 的内部实现。
- 不写用户的 `~/.pi`、`~/.agents`；插件自己的状态用插件 store、settings 和 secrets。
- 用户可见文案全部走 i18n：清单字符串用 `plugin.nls.json`，UI 用 `api.i18n.scope`，主模块
  用 `ctx.i18n.scope`（命令与通知不要写死中文或英文）。
- **图标一律从 `lucide` 取，不要手画路径。** 一个图标约 400 字节（打包器会 tree-shake，
  不是 25 MB）。手抄的坐标在下一次设计调整后就和图标集脱钩，而两个意思相同、粗细不同的
  图标并排时，只有用户看得出别扭。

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

> 界面放在右侧面板（`right.panel`）——数据要看很久，状态栏那点宽度放不下。
> 想让它常驻底部的话我改一下 slot 就行。

有机会纠正，但不会被中断。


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
- `api.store`、`api.settings`、`api.secrets`（只有 `has/set/delete/keys`）是插件作用域。
- `api.rpc` 打通主模块与 UI；`api.events.on` 订阅主题、会话、插件状态等变化。

### UI 尺寸：只能用 chrome 阶梯

面板里的高度和字号**不要写死 px**，用宿主注入的 CSS 变量。这组变量是契约的一部分，
宿主自己也在用；擅自写死会让你的面板和内置面板差半像素、差 4px，看起来就是"不对劲"。

| 变量 | 值 | 用在哪 |
| --- | --- | --- |
| `--panel-head-h` | 26px | 面板头部 / 工具栏 / 标签条的行高 |
| `--panel-tab-size` + `--panel-tab-weight` | 10.5px / 600 | 面板名（和 Inspector 顶部那排同级） |
| `--panel-subtab-size` + `--panel-subtab-weight` | 10px / 500 | 面板内子视图（如 `ARTIFACTS / FILES`） |
| `--panel-subtab-pad` / `--panel-subtab-tracking` | 3px 7px / .07em | 子标签内边距与字距 |
| `--panel-control-size` | 20px | 方形图标按钮、地址栏、小标签块 |
| `--panel-row-h` | 22px | 列表/标签行的行高 |
| `--panel-code-size` + `--panel-code-line` | 12.5px / 1.55 | 面板内代码预览 |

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

### 视觉要有一个主张

上面是**约束**（不能写死的、要继承的）。这一节不是清单，是一条提醒。

插件做出来只有一种样子时，最省事的做法是「标题 + 一串等高的行」。它能用，但九个插件
都这么长，用户会觉得这些东西是同一个模板生成的——而它们本来该长成各自该有的样子：
一个待办列表和一个图表插件不该有相同的骨架。

所以在动手之前，先决定**这个东西的视觉重心是什么**，用一句话说出来：

- 「一眼看到还剩多少」——那就让那个数字大，其余退后
- 「扫一遍找要改的那行」——那就让行本身有呼吸，别加框
- 「这是我今天要不要用的东西」——那状态（开 / 关 / 跑着）要比标题更显眼

然后照那句话排版，而不是照「别人家插件长什么样」。

**什么时候值得停下来问用户**：只有当视觉本身就是需求（「我想要一个能放在桌面上看的
仪表盘」），或者你已经做了两版、拿不准哪个更像他要的东西。除此之外不要问——把样子做
出来再给他看，他有意见会说，那比一个「你希望什么风格？」的问题有用得多。

**不要做的事**：为了好看加装饰（渐变、阴影、圆角卡片套卡片）；为了一致把不同语义的
东西做成同一个样子；为了填满空间加没用的信息。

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
| Tab 出现但内容空白 | UI 入口 mount 抛错（看 Logs） |

### 验证要点

- 禁用插件后，它贡献的命令、面板、工具、Provider、主题应立即消失，其他插件不受影响。
- 切换工作区、切换语言、切换主题后，面板不报错、不丢状态。
- 失败路径可读：清单写错有明确字段名，运行时报错能在 Logs 找到堆栈。

### 推荐开发姿势：mock api + 浏览器 harness

UI 是普通 ES 模块 + DOM，可以脱离应用运行。写一个假 `api`（mock store/settings/
i18n/events/ui.toast），在浏览器里 `mount(root, api)`，样式和交互都能验证，不用碰
应用。比重启一次一次调快一个数量级。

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
