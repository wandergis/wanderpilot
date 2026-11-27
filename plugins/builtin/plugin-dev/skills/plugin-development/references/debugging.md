# 出问题了

按症状查。每一条都是真实踩过的，不是理论。

## 先分清「代码」和「清单」

**改代码 → `plugin_reload` 就够。改清单 → 必须重启应用。**

清单（`plugin.json`）只在进程启动时读一次。改了 `contributes`、`entry`、`version`
之后 reload 不会重新读它 —— 界面看起来毫无变化，你会以为代码没生效。

判断方法：**你改的文件是 `.json` 还是代码？** json 就重启。

## 症状表

### 插件列表里显示 `invalid:<目录> · v0.0.0`

清单校验没过。整个 `contributes` 被丢掉，所以没有界面也没有命令。

去 Customize → Plugins → 点该插件的错误页，那里有具体是哪个字段。常见原因：

- `id` 不是全小写点分隔（`todo.clearDone` → `todo.clear-done`）
- 版本号不是 semver
- 某个 `entry` 以 `/` 开头或含 `..`

### 装上了，但面板是这样一块红色虚线框

框里写着错误原文 —— **直接读它**。最常见的两句：

```
does not provide an export named 'xxx'
```

共享模块里的导出名对不上。改了 `shared.mjs` 的导出之后，所有 import 它的地方都要跟着改。

```
Cannot find module .../main.mjs
```

只有 UI 的插件**可以没有 `main.mjs`**。看到这条说明宿主版本太旧（0.6.2 之前）。

### 面板空白，没有虚线框

1. `plugin_logs` 读日志，找 `[ui]` 开头的条目
2. 打开浏览器 DevTools，看 console
3. 确认 `mount` 真的返回了清理函数 —— 返回 `undefined` 不会报错，但 reload 会泄漏

### 面板能显示，但完全没有样式

**用了 CSS 打包器但样式没跟着进产物。** Vite 库模式默认把 CSS 抽成旁边的 `.css`
文件，而插件加载时只 import entry 那一个模块 —— 那个 `.css` 永远不会被加载。

修法见 `example-vue.md` 的 `inlineCssInJs` 插件。检查方法：构建后看 `build/` 里有没有
多余的 `.css`，有就说明样式没进 JS。

### 面板加载时报 `process is not defined`

打包器没替换 `process.env`。Vue 的运行时读 `process.env.NODE_ENV`，浏览器里没有
`process`。

```js
define: { "process.env.NODE_ENV": '"production"' }
```

### 面板加载时报 `Cannot find module 'react'` / `Failed to resolve import`

**你把 React 标成了 external，或者写了裸的 `import React from "react"`。**

插件模块**没有 import map** —— 裸导入解析不了。React 只能从 `api.react` 或
`globalThis.__wanderReact` 取。写法见 `example-react.md` 的 shim。

### 改了共享模块的导出，reload 之后整个面板失败

`plugin_reload` 会把入口模块重新 import，并且 revision 进 URL 路径
（`.../r<revision>/ui/panel.mjs`），相对 import 会跟着走。

如果仍然失败，检查：**所有 import 它的地方用的是同一个 specifier**。写成
`"./shared.mjs"` 和 `"./shared.mjs?v=2"` 会构造出**两个模块实例** —— 模块级单例
（计数器、缓存、连接）会被分裂成两份。

### reload 说成功了，但面板没变化

按这个顺序查：

1. 改的是清单还是代码？（清单要重启）
2. `plugin_list` 里那个插件的 `revision` 变了没有？
3. 手动重开那个面板的 tab

`plugin_reload` 现在会检查本次有没有 UI 错误，有就返回 `isError: true` 并带上原文。
看到它说失败，别去面板上找原因，原因已经在返回里了。

### 插件突然从列表消失

**被自动禁用了。** 插件在运行时连续抛错三次（一分钟内），或者 UI 反复挂载失败。

自动禁用会**把面板 tab 一起移除**，看起来比面板报错更像"插件没了"。

恢复：Customize → Plugins → 找到它 → 启用。

注意：**UI 挂载失败不再计入这个阈值**（0.6.2 之后）。因为 reload 本身就是一次挂载
尝试，一边改一边 reload 很容易撞到三次 —— 现在只有运行时异常才会触发禁用。

### 按钮点了没反应

1. 命令 id 对不对？`ctx.commands.handle("x")` 和清单里的 `id` 必须完全一致
2. 命令有没有在 `activate` 里注册？（插件是 `active` 吗）
3. 用了 `api.services.commands.invoke` 还是 `api.commands.invoke`？前者是 UI 侧，
   后者在 `ctx` 上

## 调试手段

### `plugin_logs`

```text
plugin_logs("your.plugin", limit=50)
```

日志是环形缓冲（每插件 500 条），**重启才清**。所以别把旧错误当成新错误 —— 看时间戳。

### 在 DevTools 里看

插件的 UI 就跑在主窗口里，不是 iframe。DevTools 的 console、Elements、Network 都能用。

`root.dataset.pwUi` 设成你的插件 id，Elements 里搜 `[data-pw-ui="your.plugin"]`
就能直接定位到你的 DOM。

### 确认改动真的加载了

改完 reload，在 DevTools 里确认那个 DOM 节点带上了你刚加的 class 或属性。
**「看起来像生效了」和「真的加载了新代码」是两件事** —— 缓存问题是真实存在的。

## 一条元规则

**别靠读代码判断，靠跑起来的界面判断。**

"应该是这里"经常是错的，而且错了不会有任何报错。先打开应用看那个面板，
再回来看代码。