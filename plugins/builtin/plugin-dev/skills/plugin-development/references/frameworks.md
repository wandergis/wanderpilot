# 用哪个框架

**不用为每个框架找一份示例。** 换框架只改三个地方，别的都一样 —— 这份文档给的就是
那三个地方。

示例只提供了 React、Vue、手写 DOM 三份，因为它们最常用。Svelte、Solid、Preact、
Lit、Alpine、原生 Web Component —— 或者任何明天才出现的框架 —— 都按下面的办法接，
**不需要等谁写一份示例**。

## 不变的只有一件事

```js
export function mount(root, api) {
  // 把界面渲染进 root
  return () => { /* 卸载 */ };
}
```

框架负责的是「怎么渲染」，宿主只认这一个入口和它的返回值。所以：

| 什么都不用改 | 什么需要改 |
| --- | --- |
| `plugin.json` | 入口文件的名字和位置（`entry` 跟着改） |
| `main.mjs` | 构建插件（`vite` 里的 `plugins`） |
| `README.md` | `mount` 里那三行挂载代码 |
| 主题 token、`api.services`、`ctx.*` | — |
| 打包、安装、交付流程 | — |

## 换框架改三处

### 1. `mount` 里的挂载

各家的 API 不一样，但这三行是模板：

```js
// React
import { createRoot } from "react-dom/client";
const tree = createRoot(el); tree.render(<App />);
return () => tree.unmount();

// Vue
const app = createApp(App); app.mount(el);
return () => app.unmount();

// Svelte 5
import { mount as svelteMount, unmount } from "svelte";
const tree = svelteMount(App, { target: el, props: { api } });
return () => unmount(tree);

// Solid
import { render } from "solid-js/web";
const dispose = render(() => <App />, el);
return dispose;

// Preact
import { render } from "preact";
render(<App />, el);
return () => render(null, el);

// Lit / Web Component
el.appendChild(new MyElement());
return () => el.replaceChildren();
```

**返回值不能省。** 没有它，reload 之后旧实例还挂着。

### 2. Vite 的 `plugins` 那一行

```js
// React
import react from "@vitejs/plugin-react";
plugins: [react()]

// Vue
import vue from "@vitejs/plugin-vue";
plugins: [vue()]

// Svelte
import { svelte } from "@sveltejs/vite-plugin-svelte";
plugins: [svelte()]

// Solid
import solid from "vite-plugin-solid";
plugins: [solid()]

// Preact
import preact from "@preact/preset-vite";
plugins: [preact()]

// 不用框架（手写 DOM / Lit / 原生组件）
plugins: []
```

其余配置一个字都不用改 —— `lib.entry`、`formats: ["es"]`、`cssCodeSplit: false`、
`define: { "process.env.NODE_ENV": '"production"' }`、`target: "chrome126"` 对所有框架通用。

### 3. `entry` 指向的文件

`lib.entry` 指 `src/panel.tsx` 还是 `src/panel.js`，`plugin.json` 的 `entry` 就跟着指
构建产物（`dist/panel.mjs`）。这个从来没变过。

三份示例的差别就这一处：

| 示例 | 源码 | `entry` 指向 | 目录 |
| --- | --- | --- | --- |
| 手写 DOM | `ui/panel.mjs` | 同一个文件（没构建） | `ui/` |
| React | `src/panel.tsx` | `dist/panel.mjs` | `src/` → `dist/` |
| Vue | `ui/panel.js` | `build/panel.mjs` | `ui/` → `build/` |

`src/`、`ui/`、`dist/`、`build/` 这些名字**都是示例自己的习惯，没有含义**。换个项目叫
`app/`、`lib/`、`out/` 一样跑 —— 只有 `entry` 那个字符串要紧。

## 实测过的框架

这套做法在下面几种上跑通过 —— 构建成功、装进应用、点得动：

| 框架 | 有示例 | 备注 |
| --- | --- | --- |
| 手写 DOM | `example-plain.md` | 零构建 |
| React 19 | `example-react.md` | |
| Vue 3 | `example-vue.md` | 样式的坑在这一份里讲得最细 |
| Svelte 5 | 没有 | 按上面三处改的，一次构建通过 |

样式方案也一样能接，不跟框架绑定：**Tailwind 4 测过**（`@tailwindcss/vite`，
加第 2 条那个 `inlineCss` 插件就行，别的不用改）。组件库、CSS Modules、
styled-components 同理 —— 它们最终都变成 CSS，而 CSS 只要进了产物就能用。

其它框架没测。**没测不等于不行** —— 只要产物导出了 `mount` 并返回清理函数，
宿主不关心里面是什么。

## 三个通用坑

**① 产物必须是单个 ES 模块，样式要进去。** Vite 库模式默认把 CSS 抽成旁边的 `.css`，
而插件只加载 `entry` 一个模块 —— 那个 `.css` 永远不会被加载。`cssCodeSplit: false`
**不够**，要自己内联：

```js
function inlineCss() {
  return {
    name: "inline-css", apply: "build", enforce: "post",
    generateBundle(_o, bundle) {
      const css = Object.entries(bundle).filter(([n]) => n.endsWith(".css"));
      if (!css.length) return;
      const text = css.map(([, c]) => String(c.source)).join("\n");
      const entry = Object.values(bundle).find((c) => c.type === "chunk" && c.isEntry);
      if (!entry) return;
      entry.code += `\nconst s=document.createElement("style");s.textContent=${JSON.stringify(text)};document.head.appendChild(s);\n`;
      for (const [n] of css) delete bundle[n];
    },
  };
}
```

（Svelte 和 Lit 的样式本来就在组件里，不需要这一步；React、Vue、Tailwind 需要 ——
Tailwind 编译出来的就是一份独立 CSS，走的是同一个问题。）

**② `process.env.NODE_ENV`。** React 和 Vue 的运行时都读它，浏览器里没有 `process`。

```js
define: { "process.env.NODE_ENV": '"production"' }
```

**③ 构建完 `ls dist/`。** 只应该有一个 `panel.mjs`。看到 `.css` 就是第 ① 条没做对。

## 真的缺示例吗

如果你发现自己在为某个框架反复查资料、反复失败，那说明缺的不是一份示例，是这条：

**先确认 `mount` 契约对了，再看框架。** 一个只渲染 `<div>hi</div>` 的骨架在哪个框架
下都能装上；装不上的时候，问题几乎总在契约（`entry` 指错、没导出 `mount`、没有返回值），
不在框架。