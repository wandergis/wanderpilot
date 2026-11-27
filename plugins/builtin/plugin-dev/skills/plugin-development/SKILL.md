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

**只有这四条。**

### 一、`plugin.json` 在插件根目录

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

两边怎么通信、依赖怎么分别分发、完整例子 ——
见 [example-backend.md](references/example-backend.md)。

## 用成熟的前端库

插件就是前端代码，所以**整个前端生态都能用**。做表格、图表、编辑器、拖拽 ——
都有打磨过很多年的现成库，自己写是浪费时间，而且大概率更差。

`npm install` 之后照常用，**宿主不限制你装什么**。

### 重的东西也装得下

这条值得单独说，因为它反直觉。我实测过：一个 React 面板同时用 Three.js 和一个
图表库，产物 **2.5 MB（gzip 660 KB），构建 774 毫秒**。加载正常。

所以别因为"这个库有点大"就退而求其次 —— 也别为了省体积自己实现一个
渲染引擎、图表引擎或者代码编辑器。

**体积不是你的约束条件。** 唯一的约束见下。

### 一个真约束

产物必须是**一个 ES 模块**，所以依赖得打进产物里。Vite 的库模式默认就这么做 ——
别去 `external` 掉它们，插件加载时没有 import map，裸依赖解析不了。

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

**先判断你要管多少状态，再选。** 这比"面板复不复杂"准得多。

| 状态 | 大概长什么样 | 用什么 |
| --- | --- | --- |
| 一个值，几个按钮 | 开关、一个计数、一行状态 | 手写 DOM。加构建步骤不值 |
| 几个互相影响的值 | 画板、编辑器、多步表单、可拖拽的列表 | 框架。手写 DOM 更新逻辑会散一地 |
| 有撤销、有键盘、有焦点管理 | 上述任一项再加这些 | 框架，而且别省 |

判断标准一句话：**改一处状态，要在几个地方同步改 DOM？** 超过两处就该上框架。

**你不需要为"简单"而选手写 DOM。** 构建只要一条 `npm run build`，插件装上之后
用户感觉不到差别——但你自己维护时会感觉到。React / Vue 不是在写小程序时才值得用。

三份 UI 示例是同一个面板的不同写法，想比较可以对照看：

- [example-plain.md](references/example-plain.md) —— 手写 DOM，零构建
- [example-react.md](references/example-react.md) —— React + Vite
- [example-vue.md](references/example-vue.md) —— Vue + Vite

另外 [example-backend.md](references/example-backend.md) 是另一种结构（UI + Node 两半），
要连数据库、SSH、文件监听、起本地服务时才需要看。

## 开发循环

**每一步都在真实面板里看结果。** 这是唯一的开发方式。

### 第一步：写出能加载的最小版本

`plugin.json` + 一个 `mount()`，里面先只渲染一行文字。不用好看，先让它出现。

```js
export function mount(root) {
  root.textContent = "hello from my plugin";
  return () => { root.innerHTML = ""; };
}
```

### 第二步：装上之前先跑一遍检查

这个技能自带一个检查脚本，**装之前**就能查出大部分会让插件加载失败的错：

```bash
node <技能目录>/scripts/plugin-check.mjs <你的插件目录>
```

它自己带着 API 成员名的快照（`scripts/api-surface.json`），**不需要宿主仓库、
不需要 `tsx`、不需要装任何依赖** —— 复制那个目录就能跑。

它查的是那些只有装进去、点开面板才会暴露的问题：

| 检查 | 不查会怎样 |
| --- | --- |
| `entry` 指向的文件存在 | 面板上一行红字，你得回去找哪个路径写错了 |
| `entry` 是能跑的 JS（不是 `.tsx` 源码） | `Failed to fetch dynamically imported module` |
| `api.ui` / `ctx.ui` 上的成员名存在 | 运行到那一句才 `undefined is not a function` |
| UI 入口真的 `export` 了 `mount` | `does not provide an export named 'mount'` |
| `main.mjs` 真的 `export` 了 `activate` | 命令和工具都不注册，没有任何报错 |
| `plugin.nls.json` 的 key 覆盖所有语言 | 用户看到 `%command.start%` |

报错会指出文件、行号和正确的成员名。**这一步几秒钟，比装上去再排查快得多。**

宿主装的时候还会跑一遍完整的清单校验（`validateManifest`）—— 那里查的是 schema、
重复 id、自依赖这类。脚本查的是它**不查**的那些，两者互补。

### 第三步：装上，看它是不是真的出现了

```
plugin_install("<插件目录>")
```

面板出现在你声明的位置上（`right.panel` 就在右侧，`chat.aside` 就在对话旁边）——
**这时候你已经有了真实的容器宽度、真实的主题、真实的相邻面板**，后面所有判断都以
它为准。

没出现的话，看那个红色虚线框里的原文，或 `plugin_logs`。

### 第四步：每加一块就看一次

加列表 → `plugin_reload` → 看。加筛选 → `plugin_reload` → 看。

一次只改一件事，改完立刻 reload。这样出问题时你知道是刚才那次改动造成的。

用打包器的，先 `npm run build` 再 reload（或者跑 `--watch` 让它自动构建）。

### 第五步：调样式也在那里调

字号、间距、颜色 —— 在真实面板里改数字，看完再改。因为
`--color-text` 这类变量是谁定义的、`--font-ui` 实际是什么字体、面板比你想的窄多少，
都只有在那儿才能看见。

### 什么可以离开真实面板

**纯函数** —— 解析、格式化、状态转换 —— 直接 `node` 跑一个脚本，比什么都快：

```bash
node -e 'import("./ui/parse.mjs").then(m => console.log(m.parse("# hi")))'
```

只有这种情况值得离开。样式、布局、交互、报错 —— 都在面板里看。

---

## 参考

示例在上面的「从哪个示例开始」里挑。其余四份按需查：

| 文件 | 什么时候读 |
| --- | --- |
| [capabilities.md](references/capabilities.md) | 某个贡献点的全部字段、slot 的完整清单、`api.services.*` 的签名 |
| [api.md](references/api.md) | 清单校验规则、`ctx` / `api` 的完整方法表、进程模型 |
| [visual.md](references/visual.md) | 动手写 UI 之前。设计判据，不是规则 |
| [debugging.md](references/debugging.md) | 装不上、面板空白、reload 没反应、样式没生效 |
| [example-extras.md](references/example-extras.md) | 要加清单文案多语言、主题文件、技能或 Agent 工具 |

## 不用问、直接决定

文件怎么拆、模块怎么命名、用 store 还是 settings、按钮措辞、面板怎么排版、图标选哪个、
用不用框架、用哪个构建器 —— 这些自己定，**交付时说一句你选了什么、为什么**。

必须问的只有：**这个插件到底要做什么**（需求本身）、不可逆操作、钱或密钥怎么处理、
两种方案代价差很大且看不出偏好。

判断标准一句话：**如果我猜错了，返工要多久？** 几分钟就自己定。