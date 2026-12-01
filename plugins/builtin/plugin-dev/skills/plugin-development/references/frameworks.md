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
## 构建配置长这样

把这份抄走，改 `entry` 和框架插件就行：

```js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react(), inlineCss()],

  // 面板挂在 wander-plugin://<id>/r<revision>/dist/panel.mjs，
  // 路径里带 revision 段，所以资源必须用相对 URL。
  // 这两行让产物写成 new URL("assets/x.js", import.meta.url)。
  base: "",
  experimental: { renderBuiltUrl: () => ({ relative: true }) },

  // React / Vue 的运行时读它，浏览器里没有 process。
  define: { "process.env.NODE_ENV": '"production"' },

  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    lib: {
      entry: "src/panel.tsx",
      formats: ["es"],
      fileName: () => "panel.mjs",
    },
  },
});

/**
 * 样式要内联进 panel.mjs。
 *
 * 库模式默认把 CSS 抽成旁边的 .css，而插件只加载 entry 一个模块 —— 那个文件
 * 永远不会被请求。`cssCodeSplit: false` 不够，得自己塞进去。
 * （Svelte / Lit 的样式本来就在组件里，不需要这一步。）
 */
function inlineCss() {
  return {
    name: "inline-css",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const css = Object.entries(bundle).filter(([, item]) => item.type === "asset" && item.fileName.endsWith(".css"));
      if (css.length === 0) return;
      const text = css.map(([, item]) => String(item.source)).join("\n");
      for (const [name] of css) delete bundle[name];
      const entry = Object.values(bundle).find((item) => item.type === "chunk" && item.isEntry);
      if (!entry) return;
      entry.code = `\n(function(){var s=document.createElement("style");s.textContent=${JSON.stringify(text)};document.head.appendChild(s);})();\n${entry.code}`;
    },
  };
}
```

构建完 `ls dist/`，应该只有一个 `panel.mjs`（外加你自己 import 的资源）。看到 `.css`
就是 `inlineCss` 没跑。

## 引用资源

**照普通前端写，没有插件专用 API。** 相对路径的 import 和 `new URL(…, import.meta.url)`
都由构建器处理，产出的就是标准的 `new URL("assets/x", import.meta.url)`。

```js
// 自己的 worker
import ProbeWorker from "./workers/probe.js?worker";
const worker = new ProbeWorker();
worker.onmessage = (event) => console.log(event.data);
worker.postMessage({ hello: 1 });

// wasm —— 小文件（默认 4 KB 内）会被内联成 data: URL，可以直接用
import wasmUrl from "./decoder.wasm?url";
const { instance } = await WebAssembly.instantiateStreaming(fetch(wasmUrl));

// 数据文件 —— 走 import 而不是 fetch
import config from "./config.json";
const other = new URL("./table.csv", import.meta.url);
```

用 TypeScript 的话，`src/vite-env.d.ts` 里要有这一行，否则 `?worker` / `?url` 找不到类型：

```ts
/// <reference types="vite/client" />
```

## 读文件

`fetch()` **不能**用来读插件目录里的文件。`import()`、`new Worker()`、`XMLHttpRequest`、
`<img>` 都行，只有 `fetch` 会被拦。

按需要选一个：

```js
// 1. 构建期就该知道的 —— 直接进 bundle
import config from "./config.json";

// 2. 要原始字节，文件不大 —— 内联成 data: URL，不经过网络
import smallUrl from "./small.bin?url";
const bytes = await (await fetch(smallUrl)).arrayBuffer();

// 3. 要原始字节，文件大 —— XHR 能读插件协议
function loadBytes(path) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("GET", new URL(path, import.meta.url).href);
    request.responseType = "arraybuffer";
    request.onload = () => resolve(request.response);
    request.onerror = () => reject(new Error(`读不到 ${path}`));
    request.send();
  });
}
const wasmBytes = await loadBytes("./decoder.wasm");
```

用户自己的数据文件不用绕 —— 用 `api.services.files`，那是宿主的接口。

## 用一个自带 worker 的库

有些库从 `import.meta.url` 推自己的资源地址，并且只认 `http(s)`（MapLibre 6 就是）。
这类库要找到它的配置点显式传地址：

```js
import * as maplibregl from "maplibre-gl";

// worker 文件要能随包分发：从 node_modules 拷进 dist，或用 ?url 拿地址
maplibregl.setWorkerUrl(new URL("./maplibre-gl-worker.mjs", import.meta.url).href);
```

判断方法：如果这个库跑起来「什么都不发生也不报错」，去看它有没有类似
`setWorkerUrl` / `workerUrl` / `locateFile` 的配置点。
## 真的缺示例吗

如果你发现自己在为某个框架反复查资料、反复失败，那说明缺的不是一份示例，是这条：

**先确认 `mount` 契约对了，再看框架。** 一个只渲染 `<div>hi</div>` 的骨架在哪个框架
下都能装上；装不上的时候，问题几乎总在契约（`entry` 指错、没导出 `mount`、没有返回值），
不在框架。