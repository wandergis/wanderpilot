---
name: plugin-development
description: Build, extend, debug and publish WanderPilot plugins. Use when the user asks to add or change a workbench capability (command, panel, tool, provider, theme, skill, menu, file/artifact renderer), create a plugin from scratch, fix a plugin that fails to load, or package an extension for others to install.
---

# WanderPilot 插件开发

插件是应用数据目录下的一个文件夹。它是普通 ES 模块，宿主负责加载 —— 不改应用源码，
也不依赖应用内部的构建脚本。

**框架、构建器、视觉、目录组织、状态管理都由你决定。** 宿主只要求最后交出来的东西
符合一个形状。

> **不要读宿主的源码。** 如果这个仓库在你眼前，`apps/desktop/src` 和
> `plugins/builtin` 是宿主的实现，不是插件契约 —— 读它们会让你写出一份依赖内部细节的
> 插件，下次宿主改代码它就坏。
>
> 你需要的每个签名都在 `references/` 里。缺了是文档的问题，不是让你去翻源码。
> 尤其 `api.services.*`（宿主自己的数据：文件树、工作区、搜索、浏览器）的完整签名
> 在 `capabilities.md` 的 services 一节。

---

## 你的插件能做什么

| 想做的事 | 用哪个贡献点 |
| --- | --- |
| 加一个命令、快捷键 | `contributes.commands` |
| 加一个常驻面板 | `contributes.ui` + `slot` |
| 接管某个工具的输出渲染 | `contributes.chatBlocks` |
| 加一个 `@` 上下文来源 | `contributes.context` |
| 右键菜单加一项 | `contributes.menus` |
| 定义一种文件的预览方式 | `contributes.fileViewers` |
| 定义产物的展示方式 | `contributes.artifactRenderers` |
| 加一套主题 / 一个技能 | `contributes.themes` / `.skills` |
| 给 Agent 加一个工具 | `ctx.agent.registerTool` |
| 接入一个模型提供商 | `ctx.agent.registerProvider` |
| 让用户能配置你的插件 | `contributes.configuration` |

一个插件可以同时声明多个。**不要为每个小功能拆一个插件** —— 拆开就没有共享的
store 和 rpc 了。

面板放在哪，由 `ui[].slot` 决定。可选位置：右侧面板、对话侧边、输入框按钮区、
左侧图标栏、状态栏、顶部工具栏、模态浮层、常驻图层……完整清单见
[capabilities.md](references/capabilities.md)。

## 宿主能给你什么

不多，但都是真实的便利。**用不用都行。**

- **主题 token**：`--color-text`、`--font-ui` 这类 CSS 变量，跟着用户切主题自动变
- **尺寸阶梯** `--panel-*`：跟着宿主调整自动变
- **状态、配置、密钥**：`ctx.store` / `ctx.settings` / `ctx.secrets`
- **交互原语**：`pick` / `input` / `confirm` / `clipboard` / `openPanel` /
  `openTranscript`，不用自己用 `<div>` 拼弹窗
- **宿主的数据**：`api.services.files` / `.workspace` / `.search` / `.browser`
- **i18n**：用户能切语言，文案不要写死

**React 和图标不在这个列表里。** 它们是普通依赖 —— 像写任何 React 项目一样
`npm install react`，用 Vite 或 esbuild 打包，产物里就有。Vue、Svelte、Solid、
原生 Web Component 同理。

（宿主内部自己也在跑 React，但那是它的实现细节。别去读 `globalThis.__wanderReact`
—— 那样的插件依赖宿主内部结构，下次它改代码你就坏。）

---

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

### 二、每个 `entry` 指向的文件存在，且是相对路径

不能以 `/` 或 `\` 开头，不能含 `..`。指向什么格式都行，只要是浏览器能加载的 ES 模块。

### 三、UI 入口导出 `mount(root, api)`，返回清理函数

```js
export function mount(root, api) {
  // 往 root 里渲染任何东西
  return () => {
    // 卸载：解绑事件、停定时器、unmount 框架树
  };
}
```

**返回值不能省。** 宿主靠它卸载旧实例 —— 没有它，reload 会泄漏。

### 四、主模块导出 `activate(ctx)`

```js
export function activate(ctx) {
  ctx.commands.handle("focus.start", async () => ({ refresh: true }));
  return () => {};
}
```

`main.mjs` 是**可选的** —— 只有 UI 的插件不需要它。声明工具或 Provider 的插件必须
`"activationEvents": ["onStartup"]`，否则激活前它们不存在。

---

## 目录：只有一条规则

**`plugin.json` 在根目录，`entry` 指向的文件在它指的地方。** 其余随便。

下面是我们自己的习惯，你可以照抄，也可以完全不一样：

```text
<plugin-id>/
  plugin.json              ← 必须有
  main.mjs                 ← 可选
  ui/<panel>.mjs           ← 名字随意，entry 指对就行
  build/<panel>.mjs        ← 如果你要打包
  skills/…  themes/…  plugin.nls.json   ← 都是可选
```

`ui/` 和 `build/` **没有特殊含义**，只是路径字符串的一部分。放 `src/`、`dist/`、
`lib/` 都行。

---

## 从哪个示例开始

同一份东西，三种写法。选你熟的，或者都不看，自己写：

| 起点 | 什么时候用 | 依赖 |
| --- | --- | --- |
| [手写 DOM](references/example-plain.md) | 面板简单、不想引入构建步骤 | 无 |
| [React + Vite](references/example-react.md) | 有列表、表单、多步状态 | react、vite |
| [Vue + Vite](references/example-vue.md) | 熟悉 Vue | vue、vite |

三份示例实现的是**同一个面板**，可以直接对照着看。

## 开发循环

改文件 → `plugin_reload` → 看结果。**没有构建步骤**（纯 ES 模块，宿主直接加载源码）。
用了打包器的，重新打包再 reload。改了清单的贡献点才需要重启。

### 先把它装进 app，然后再谈细节

**顺序是：写出能加载的最小版本 → `plugin_install` → 看那个面板 → 再改。**

反过来做的代价很大，而且看起来每一步都很合理：

- 先在 `/tmp` 里写一个独立页面试样式 —— 那份 UI 的容器宽度、主题变量、相邻面板
  都不存在，搬进插件必然要再调一轮
- 先搭一套 headless DOM 探针把所有交互都断言一遍 —— 你在测一个**不存在于任何地方**
  的面板，而且调试探针本身会花掉比调面板更多的时间
- 遇到一个 React key 警告就去读 `react-dom` 的源码 —— 那和你的插件无关

这三个坑我实测都踩过。第三轮里，23 次工具调用全花在追一个 key 警告上，
而插件那时候**一次都还没装进 app**。

所以：

```bash
# 1. 写 plugin.json + ui/panel.mjs（能渲染出一行字就够）
# 2. plugin_install("<插件目录>")
# 3. 看那个面板
# 4. 改 → plugin_reload → 再看
```

**第 2 步不要跳过。** 面板能加载之后，后面每一轮改动都有真实反馈；
在加载之前，你调的每一样东西都是猜的。

**什么时候才值得离开真实面板：**

- **纯函数**（解析、格式化、状态转换）—— 直接 `node` 跑，比什么都快
- 宿主起不来，或插件根本装不上 —— 那时目标不是调样式

**样式、间距、层级、对比度、key 警告 —— 永远在真实面板里看。** 用 `browser_open`
开一个 `file://` 页面调插件 UI，或者为了弄懂一条 React 警告去读 `node_modules`
里的框架源码，都是在浪费双方的时间。

---

## 参考

| 文件 | 什么时候读 |
| --- | --- |
| [capabilities.md](references/capabilities.md) | 想知道某个贡献点或 slot 的全部选项 |
| [api.md](references/api.md) | 写代码时查 `ctx` / `api` 的具体方法签名 |
| [visual.md](references/visual.md) | 动手写 UI 之前。设计判据，不是规则 |
| [example-plain.md](references/example-plain.md) | 从零开始，不想要构建步骤 |
| [example-react.md](references/example-react.md) | 想用 React |
| [example-vue.md](references/example-vue.md) | 想用 Vue |
| [example-extras.md](references/example-extras.md) | 清单文案、主题、技能、Agent 工具 |
| [debugging.md](references/debugging.md) | 插件装不上、面板空白、reload 没反应 |

## 不用问、直接决定

文件怎么拆、模块怎么命名、用 store 还是 settings、按钮措辞、面板怎么排版、图标选哪个、
用不用框架、用哪个构建器 —— 这些自己定，**交付时说一句你选了什么、为什么**。

必须问的只有：**这个插件到底要做什么**（需求本身）、不可逆操作、钱或密钥怎么处理、
两种方案代价差很大且看不出偏好。

判断标准一句话：**如果我猜错了，返工要多久？** 几分钟就自己定。