# 示例：React + Vite

一个专注计时器面板。**同一个面板的另外两种写法**见 `example-plain.md`（手写 DOM）和
`example-vue.md`（Vue）。

用 React 的理由：这个面板有倒计时、状态机、两个操作按钮 —— React 的状态管理省事。
产物 **3 KB**，因为 React 用宿主那份，不打进包里（自带 React 的话是 218 KB）。

## 目录

```text
demo.focus/
  plugin.json
  main.mjs
  ui/
    panel.jsx
    react-shim.mjs
  build/
    panel.mjs          ← 由 vite 生成，提交进仓库
  vite.config.mjs
  package.json
```

## plugin.json

```json
{
  "id": "demo.focus",
  "name": "Focus",
  "version": "1.0.0",
  "apiVersion": "1.0",
  "description": "A focus timer in the chat aside.",
  "main": "main.mjs",
  "contributes": {
    "commands": [{ "id": "focus.start", "title": "Start focus block" }],
    "ui": [
      {
        "id": "focus.hud",
        "slot": "chat.aside",
        "title": "Focus",
        "entry": "build/panel.mjs"
      }
    ]
  }
}
```

## main.mjs

```js
export function activate(ctx) {
  ctx.commands.handle("focus.start", async () => {
    const minutes = (await ctx.settings.get()).duration ?? 25;
    await ctx.store.set({ startedAt: Date.now(), minutes });
    return { refresh: true };
  });
  return () => {};
}
```

## ui/react-shim.mjs

**这一步不能省。** 插件模块没有 import map，`import React from "react"` 解析不了。
shim 从全局拿宿主那一份，其余文件从 shim 导入 —— 看起来就像普通 React 项目。

```js
const { react, reactDom, jsxRuntime } = globalThis.__wanderReact;

export default react;

// 具名导出要逐个列出来：`import { useState } from "./react-shim.mjs"` 在打包时
// 要能在 shim 里找到这个名字，否则直接报 "No matching export"。
export const {
  createRoot,
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  useReducer,
  useContext,
  useLayoutEffect,
  useId,
  useTransition,
  useDeferredValue,
  useSyncExternalStore,
  startTransition,
  memo,
  forwardRef,
  createContext,
  createElement,
  cloneElement,
  Children,
  Component,
  Fragment,
  StrictMode,
  Suspense,
  lazy,
} = react;

export const { jsx, jsxs } = jsxRuntime;
export const { createPortal, flushSync } = reactDom;
```

## ui/panel.jsx

```jsx
import { useEffect, useState } from "./react-shim.mjs";

function formatLeft(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function mount(root, api) {
  const { createRoot } = api.react.react;
  const { jsx } = api.react.jsxRuntime;

  function Panel() {
    const [state, setState] = useState(undefined);   // undefined = 还没读到
    const [now, setNow] = useState(Date.now());

    useEffect(() => {
      let alive = true;
      const load = async () => {
        const value = await api.store.get();
        if (alive) setState(value ?? {});
      };
      void load();
      const off = api.events.on("plugin:data", load);
      return () => {
        alive = false;
        off();
      };
    }, []);

    // 每秒重绘一次，只在计时进行中。
    useEffect(() => {
      if (!state?.startedAt) return;
      const timer = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(timer);
    }, [state?.startedAt]);

    if (state === undefined) {
      // 加载中：骨架，不是转圈 —— 转圈不告诉用户什么东西在等。
      return jsx("div", {
        style: { padding: "12px", opacity: 0.5, fontSize: "12px" },
        children: "…",
      });
    }

    const running = Boolean(state.startedAt);
    const left = running ? state.minutes * 60_000 - (now - state.startedAt) : 0;
    const done = running && left <= 0;

    return jsx("div", {
      style: { padding: "12px 14px", fontFamily: "var(--font-ui)" },
      children: [
        // 第一眼看到的东西：还剩多久。等宽字体让数字不左右抖。
        jsx("div", {
          style: {
            font: "600 26px/1.1 var(--font-mono)",
            fontVariantNumeric: "tabular-nums",
            color: running && !done ? "var(--color-accent)" : "var(--color-text)",
          },
          children: running ? formatLeft(left) : "—",
        }),
        jsx("div", {
          style: {
            marginTop: "4px",
            fontSize: "11.5px",
            color: "var(--color-text-dim)",
          },
          children: done
            ? "区块已结束"
            : running
              ? `${state.minutes} 分钟区块进行中`
              : "今天还没开始",
        }),
        jsx("button", {
          type: "button",
          onClick: () => void api.services.commands.invoke("focus.start"),
          disabled: running && !done,
          style: {
            marginTop: "10px",
            padding: "5px 12px",
            border: "1px solid var(--color-border-strong)",
            borderRadius: "6px",
            background: "transparent",
            color: "var(--color-text)",
            font: "500 12px var(--font-ui)",
            cursor: running && !done ? "default" : "pointer",
            opacity: running && !done ? 0.45 : 1,
          },
          children: running && !done ? "进行中" : "开始",
        }),
      ],
    });
  }

  const el = document.createElement("div");
  root.appendChild(el);
  const tree = createRoot(el);
  tree.render(jsx(Panel, {}));
  return () => tree.unmount();
}
```

## vite.config.mjs

```js
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    lib: { entry: "ui/panel.jsx", formats: ["es"], fileName: () => "panel.mjs" },
    outDir: "build",
    emptyOutDir: false,     // 别清掉 plugin.json 之类
    minify: "esbuild",
    target: "chrome126",
  },
});
```

**不要写 `external: [/react/]`。** 那只会阻止打包，却留下
`import { jsx } from "react/jsx-runtime"` —— 插件没有 import map，运行时直接解析失败。
React 只能通过 shim 从全局取，shim 本身要打进产物。

## package.json

```json
{
  "private": true,
  "type": "module",
  "scripts": { "build": "vite build" },
  "devDependencies": { "vite": "^8.0.0" }
}
```

Vite 8 把 esbuild 拆成了独立依赖，用 `minify: "esbuild"` 时要自己装：

```bash
npm install -D vite esbuild
npm run build
```

## 实测大小

```text
build/panel.mjs   3.0 KB   （React 用宿主的）
```

如果自己打包 React，是 218 KB。差别在于有没有走 shim。

这 3 KB 是面板自己的逻辑（倒计时格式化、两个 effect、样式），不是框架开销。

## 开发中

改 `ui/panel.jsx` → `npm run build` → `plugin_reload("demo.focus")`。

Vite 的 HMR 在插件里用不上（插件不走 dev server），所以是「存盘 → 构建 → reload」
三步。构建本身 < 100ms。