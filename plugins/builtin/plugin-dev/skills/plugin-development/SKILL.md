---
name: plugin-development
description: Build, extend, debug and publish WanderPilot plugins. Use this whenever the user wants to add, change or fix anything in the workbench that is not core — a panel anywhere (side, rail, status bar, overlay), a command or shortcut, an agent tool, a model provider, a theme, a skill, a context menu item, a file or artifact renderer. Also use it when they say "make me a plugin", "can this be a plugin", "I want a custom panel for X", when a plugin fails to load or its panel renders blank, and when packaging one for others. Even if they never say "plugin", if the feature would live in one, read this first.
---

# WanderPilot 插件开发

**插件就是一段前端代码。** 它是个普通 ES 模块，宿主在你的面板位置给它一个 DOM 容器，
你把界面渲染进去 —— 和你写任何网页组件没有区别，只是它跑在一个更大的应用里。

宿主负责加载和卸载。除此之外不干涉你：**框架、构建器、依赖、目录结构、视觉风格，
都由你决定。**

> **不要读宿主的源码。** 如果这个仓库在你眼前，`apps/desktop/src` 和
> `plugins/builtin` 是宿主的实现，不是插件契约 —— 读它们会让你写出一份依赖内部细节的
> 插件，下次宿主改代码它就坏。你要的东西都在 `references/` 里。

## 你的插件能做什么

一个插件可以声明一种或几种贡献：

**加功能** —— 命令和快捷键、常驻面板、给 Agent 加工具、接一个模型提供商。
**接进现有界面** —— 接管工具输出的渲染、右键菜单加一项、给 `@` 加一个上下文来源、
定义某种文件或产物的展示方式。
**换皮** —— 主题、技能、用户可配置项。

**不要为每个小功能拆一个插件** —— 拆开就没有共享的 store 和 rpc 了。

具体的贡献点是：`commands`、`ui`、`chatBlocks`、`context`、`menus`、`fileViewers`、
`artifactRenderers`、`themes`、`skills`、`configuration`，加上 `ctx.agent.registerTool`
和 `ctx.agent.registerProvider`。

各自干什么、字段怎么写、面板能放哪（`ui[].slot` 的完整清单）——
全在 [capabilities.md](references/capabilities.md)。**它是唯一真相，这里不复制。**

## 你必须交出来的形状

**交付物是一个 `.zip`。** 不是那个目录，不是源码。

标准只有一句：**在别人的机器上装完就能跑 —— 不用 npm install，不用装任何东西。**

插件目录是**你**开发时的工作区；别人拿到的东西是打包后的文件：

```bash
node <技能目录>/scripts/plugin-pack.mjs <插件目录>
# → <id>-<version>.zip
```

这条标准决定了包里放什么：

- `main.mjs` 里 `import` 的包 —— **必须带**，宿主不会替插件装依赖
- 被 Vite 打进 `dist/` 的 UI 依赖（react、xterm）—— 不用带，已经在产物里
- `vite` / `typescript` / `@types` —— 绝不带，它们只在你构建时存在

最容易错的是第一条：UI 依赖打了进去，容易以为「依赖都在产物里」，然后忘了
`main.mjs` 是运行时解析 import 的。装到别人机器上第一条命令就 `ERR_MODULE_NOT_FOUND`。

**根目录要有一个 `README.md`。** 装上之后别人手里只有这个 zip —— 没有它，插件就是
一个名字不明、不知道碰了什么的标签页。半屏以内，回答四件事：是什么、装完在哪、
怎么用、碰了什么。写法见 [workflow.md](references/workflow.md#readmemd)。

这不是流程洁癖。目录里有一堆不该出去的东西：`vite` 和 `typescript`（几十 MB
的构建工具）、`src/`（和 `dist/` 会漂移）、`preview/`（你自己搭的调试页）。
原样交出去，对方装到的是一个你不认识的东西。

包里只有跑起来要用到的文件，而且脚本会**核对清单里每个 `entry` 真的在里面** ——
忘了 build 的包能装上但面板挂不起来，那个错要到对方打开时才出现。

详细的排除规则和为什么 —— [workflow.md 的交付一节](references/workflow.md#交付打成插件包)。

### 一、`plugin.json` 在插件根目录

（下面四条讲的是包里必须有什么。）


```json
{
  "id": "example.focus",
  "name": "Focus Studio",
  "version": "0.1.0",
  "apiVersion": "1.0",
  "description": "…",
  "contributes": { }
}
```

`id` 匹配 `^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$`。命令和 UI 的 id 全小写、点分隔。

### 二、每个 `entry` 指向的文件存在、是相对路径、是**能直接跑的 JS**

不能以 `/` 或 `\` 开头，不能含 `..`。

**指向的必须是 JS** —— 构建产物，或者手写的 `.mjs` / `.js`。指向 `.ts` / `.tsx` 源码
会失败：协议层按扩展名给 MIME，`.tsx` 拿到 `application/octet-stream`，浏览器拒绝执行，
面板上显示 `Failed to fetch dynamically imported module`。

源码用 TypeScript 完全没问题，但 `entry` 得是构建出来的 JS。

`ui/`、`src/`、`build/` 这些目录名没有特殊含义 —— 三种常见形态见
[api.md 的目录结构](references/api.md#目录结构)。

### 三、UI 入口导出 `mount(root, api)`，返回清理函数

```js
export function mount(root, api) {
  // 往 root 里渲染任何东西
  return () => {
    // 卸载：解绑事件、停定时器、unmount 框架树
  };
}
```

**返回值不能省。** 宿主靠它卸载旧实例。漏了不会立刻报错 —— 表现是 reload 之后
旧面板的定时器还在跑、事件还绑着、React 树还没 unmount，越 reload 越卡。

### 四、主模块导出 `activate(ctx)`

```js
export function activate(ctx) {
  ctx.commands.handle("focus.start", async () => ({ refresh: true }));
  return () => {};
}
```

`main.mjs` 是**可选的** —— 只有 UI 的插件不需要它。声明工具或 Provider 的插件必须
`"activationEvents": ["onStartup"]`，否则激活前它们不存在。

## 插件有两半：一个 Node 进程，一个网页

最容易低估的一件事。

| | 跑在哪 | 能干什么 |
| --- | --- | --- |
| `main.mjs` | **独立 Node 进程**（Electron utilityProcess） | 任何 Node 能力 |
| UI `entry` | 应用窗口里的网页 | 任何浏览器能力 |

`main.mjs` **不沙箱化** —— `node:net`、`ssh2`、`createServer()`、`child_process`、
读写任意文件都可以。它也能 `import` 插件自己 `node_modules` 里的包。

所以**带服务端的插件是支持的**：SSH 连接池、数据库、文件监听、本地 HTTP 服务都行。

判断依据一句话：**这件事需要 Node 吗？** 需要就放 `main.mjs`。

放错的代价很具体：在 UI 里读文件要用户授权目录、在 UI 里存密钥等于存进
localStorage、在 UI 里做长连接会被页面刷新打断。

### 目录必须分三层

前后端混在一个 `src/` 里，三个月后没人分得清哪个文件碰得到数据库、哪个
只能在浏览器跑。放错是**运行时白屏，构建不报错**。

```text
src/
  server/    ← 跑在 Node 进程：文件、网络、数据库
  web/       ← 跑在渲染进程：DOM、React 组件
  shared/    ← 两边都 import：纯逻辑，不碰 node 也不碰 DOM
```

判断标准就一条：**这段代码需要什么？** 要 `node:fs` 就去 `server/`，
要 `document` 就去 `web/`，都不要就是 `shared/`。

`shared/` 最容易写错 —— 把「算颜色的函数」和「读配置」放一个文件，web 那边
一 import，面板加载就 `fileURLToPath is not a function`。

带后端的插件建议加个边界检查脚本挂进 `build`，规则写死在这三行里。
完整写法见 [example-backend.md](references/example-backend.md#边界检查)。

两边怎么通信、依赖怎么分别分发、完整例子 ——
见 [example-backend.md](references/example-backend.md)。

## 用成熟的前端库

插件就是前端代码，所以**整个前端生态都能用**。做表格、图表、编辑器、拖拽 ——
都有打磨过很多年的现成库，自己写是浪费时间，而且大概率更差。

`npm install` 之后照常用，**宿主不限制你装什么**。

### 挑库只看合不合适

体积不用考虑。实测过一个面板同时用 Three.js 和图表库，构建不到一秒，装上去正常 ——
那种量级的东西都能用。

所以渲染引擎、图表引擎、代码编辑器，这些都有现成的，自己实现一遍不划算。

**体积不是你的约束条件。**

### 打包：两个必配项

**1. 依赖要打进产物。** 产物是一个 ES 模块，加载时没有 import map，裸依赖解析不了。
Vite 库模式默认就这么做 —— 别 `external` 掉它们。

**2. 资源用相对 URL。** 插件 UI 挂在 `wander-plugin://<id>/r<revision>/<entry>`，
路径里带 revision 段，绝对路径 `/assets/x.js` 会把它丢掉。两行配置：

```js
base: "",
experimental: { renderBuiltUrl: () => ({ relative: true }) },
```

配完这些，**worker / wasm / 图片 / JSON 都照普通前端写** —— `?worker`、`?url`、
`import`、`new URL(…, import.meta.url)` 全部可用，没有插件专用 API：

```js
import ProbeWorker from "./workers/probe.js?worker";
import wasmUrl from "./decoder.wasm?url";
```

唯一的例外是 `fetch` 不能读插件目录里的文件（`import` / `XHR` / `new Worker` 都能）。
完整配置和读文件的三种写法在 `references/frameworks.md` 的「构建配置长这样」和
「读文件」两节。

## 宿主额外提供的（可选）

下面这些是宿主自己的东西，用了能更快融入，**但全部可选**：

- **颜色和字体 token**：`--color-text`、`--color-accent`、`--font-ui` 这类 CSS 变量。
  写死 `#fff` 在深色主题下是白斑——这是唯一一件建议一定要做的事，因为它会坏。
  **具体怎么配色、用多大的字，你自己定。**
- **状态、配置、密钥**：`ctx.store` / `ctx.settings` / `ctx.secrets`
- **交互原语**：`pick` / `input` / `confirm` / `clipboard` / `openPanel` /
  `openTranscript`，不用自己拼弹窗
- **宿主的数据**：`api.services.files` / `.workspace` / `.search` / `.browser`
- **i18n**：用户能切语言

不用它们完全没问题 —— 只是"跟宿主长一样"这件事本身有用户价值，值得权衡。

---

## 选技术栈

**动手之前先判断，并且把判断说出来。**

不是写给我看的，是写给你自己的：一句话的形式是

> 用 Vue，因为有网格状态、工具状态和撤销栈，改一笔要同步三处 DOM。

说不出来这句话，就是还没判断。

跳过的代价是写完发现选错了——那时候重写比一开始多想两分钟贵得多。

### 构建步骤是一次性成本

「加个 Vite 要配置」这个念头几乎每次都会出现。算一下它的账：

- 配置一次，之后每轮改动是 `npm run build`（Vite 实测 200-400ms）
- 不用 Vite 的话，每轮改动是你手工维护的 DOM 同步逻辑
- 前者的成本在第一天，后者的成本在每一天

**真正要花钱的地方不是写得多快，是三个月后还敢不敢改它。**

### 先回答这三个问题

**1. 有几处状态要互相同步？**

数一下：画一笔要改格子、改撤销栈、改「有改动」标志。这是三处。一个开关要改
它自己和一行状态——两处。**超过两处，手写 DOM 的更新逻辑就会散在各个事件回调里**，
你会开始漏掉某一处，而且漏掉的时候不报错。

**2. 有没有需要「重建整个视图」的情况？**

撤销、切换模式、加载一份文件——这些会让你一次性替换大半个界面。手写 DOM 里
这意味着重新 `innerHTML` 然后重新绑所有监听器（还会丢焦点）。框架里这只是一种状态变更。

**3. 你以后还会改它吗？**

插件不是一次性脚本。如果三个月后你想加一个功能，手写 DOM 的那 600 行你还认得出
该在哪插吗？

### 然后自己得出结论

上面三个答案会指向某个方向。**如果指向手写 DOM，理由应该是「状态只有一两个、
不会长」，不是因为「这个面板看起来简单」。**

「看起来简单」不是判据——我做番茄钟时觉得它简单，但它有运行态、暂停态、剩余时间、
今日轮次四处要同步。像素画板看着复杂，反而是同一个人在两小时内写完的。

### 三种写法的取舍

| 写法 | 代价 | 什么时候划算 |
| --- | --- | --- |
| 手写 DOM | 零构建，但每加一个状态都要手工同步所有受影响的 DOM | 状态一两个、基本不会长 |
| React / Vue + Vite | 一条 `npm run build`，多一个 `dist/` | 状态超过两处，或者你打算继续加东西 |
| 直接写 TS + Vite（不用框架） | 有类型但没组件模型 | 逻辑重、界面轻 |

**体积和构建时间不是理由**（实测数据在上面「重的东西也装得下」那节）。

### `npm install` 是正常操作，不是风险

实测：在一个空目录里 `npm install react react-dom vite @vitejs/plugin-react`
—— **25 秒装完，零错误**。网络是通的，用户机器上也有 node 和 npm。

所以直接装。真的装不上会报错，那时候再退也不迟；为了避开一个想象中的失败去写
600 行手工 DOM 更新逻辑，是拿确定成本换不确定风险。

**想确认能不能装，跑一下就知道，不必先假设。**

### 示例

同一个面板的三种写法，想比较可以对照看：

- [example-plain.md](references/example-plain.md) —— 手写 DOM
- [example-react.md](references/example-react.md) —— React + Vite
- [example-vue.md](references/example-vue.md) —— Vue + Vite

**读哪一份由你的判断决定，不是由这张清单决定。** 想用 Svelte、Solid、Preact、Lit、
原生 Web Component——都可以。**换框架只改三处**（挂载、Vite 的 `plugins`、
`entry` 指向），其余一字不动 —— 见 [frameworks.md](references/frameworks.md)。

[example-backend.md](references/example-backend.md) 是另一种结构（UI + Node 两半），
要连数据库、SSH、文件监听、起本地服务时才需要看。

**示例里的样式、字号、间距都只是那一份的样子，不是规范。** 照抄结构就行，
视觉是你的活 —— [visual.md](references/visual.md)。

## 开发循环

**每一步都在真实面板里看结果。**

```
写一个能加载的最小版本
  → plugin-check（装之前查错）
    → plugin_install
      → 看那个面板
        → 改 → plugin_reload → 再看
```

三条不能跳的：

- **先装上，再谈细节。** 写一个能加载的最小版本（一个 `mount()` 渲染一行字就够），
  装上，看它出现。从那之后每轮改动都有真实反馈；在那之前你调的每样东西都是猜的。
- **用 `plugin-look` 看，不用眼睛猜。** `plugin_reload` 会自动把面板切到前台。
  想真的看见它长什么样、量到 px、点一下看反馈 —— 用技能自带的
  [`scripts/plugin-look.mjs`](references/workflow.md#想真的看见它用-cdp)（走 CDP，
  不需要装任何东西）。

  **它看的就是那个插件面板本身** —— 不是另一个调试环境，是让你能看见它的眼睛。
  所以全程在同一个窗口里，不存在「先在浏览器里调好界面，再进面板验证」这种两步走。
- **每改一件事就看一次。** 出问题时你才知道是刚才那次造成的。

详细的五步、装到哪里、出错时怎么办 —— [workflow.md](references/workflow.md)。

## 参考

示例在上面的「从哪个示例开始」里挑。其余按需查：

| 文件 | 什么时候读 |
| --- | --- |
| [capabilities.md](references/capabilities.md) | 某个贡献点的全部字段、slot 的完整清单、`api.services.*` 的签名 |
| [api.md](references/api.md) | 清单校验规则、`ctx` / `api` 的完整方法表、进程模型 |
| [visual.md](references/visual.md) | 动手写 UI 之前。设计判据，不是规则 |
| [frameworks.md](references/frameworks.md) | 想用 React/Vue 之外的框架 |
| [workflow.md](references/workflow.md) | 开发循环的五步、装到哪里、什么时候该离开真实面板 |
| [debugging.md](references/debugging.md) | 装不上、面板空白、reload 没反应、样式没生效 |
| [example-extras.md](references/example-extras.md) | 要加清单文案多语言、主题文件、技能或 Agent 工具 |

## 交出去之前，再说一句你做对了什么

不是让你邀功。是因为**用户看不出你避开了什么坑** —— 一个不抖的计时器和一个抖的，
在他看来都只是「计时器」；直到他盯着看三十秒才发现有一半时间数字在左右挪。

值得说一句的，通常是这三类：

**你按什么更新的。** 「每秒只重绘钟表那一行，天气和水量按分钟推导、值没变就不写 DOM」
—— 这句话解释了为什么没有卡顿，也告诉用户以后加东西该放哪。

**你降级到了什么。** 「`api.ui.clipboard` 拿不到时回落 `navigator.clipboard`」
—— 用户以后遇到环境差异，会知道你已经想过了。

**你量了什么数。** 做主题时报一下对比度（正文 14.9:1、最弱的 3.7:1），
做面板时报一下实际尺寸 —— 这些数让「我觉得不错」变成「它确实不错」。

一句话就行，跟交付说明放一起，不要单独一节。

## 不用问、直接决定

文件怎么拆、模块怎么命名、用 store 还是 settings、按钮措辞、面板怎么排版、图标选哪个、
用不用框架、用哪个构建器 —— 这些自己定，**交付时说一句你选了什么、为什么**。

必须问的只有：**这个插件到底要做什么**（需求本身）、不可逆操作、钱或密钥怎么处理、
两种方案代价差很大且看不出偏好。

判断标准一句话：**如果我猜错了，返工要多久？** 几分钟就自己定。