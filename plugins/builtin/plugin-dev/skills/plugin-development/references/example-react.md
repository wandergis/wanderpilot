# 示例：React + Vite

一个专注计时器面板。**同一个面板的另外两种写法**见 `example-plain.md`（手写 DOM）和
`example-vue.md`（Vue）。

这就是一个**普通的 React 项目** —— `npm install react`，正常 `import`，Vite 打包。
没有任何要向宿主的特殊写法。



## 目录

```text
demo.focus/
  plugin.json
  README.md
  package.json
  tsconfig.json
  vite.config.mjs
  src/
    panel.tsx        ← entry：导出 mount
    App.tsx
    styles.css
  dist/
    panel.mjs        ← 由 vite 生成
```

`src/` 和 `dist/` 是**普通 React 项目**的布局，不是宿主规定的。叫 `ui/`、`app/`、
`client/` 都行 —— `plugin.json` 的 `entry` 指对就行。

用 `.jsx` 也可以，去掉 `tsconfig.json`、把后缀改掉即可。下面用 TSX 写。

## plugin.json

```json
{
  "id": "demo.focus",
  "name": "Focus",
  "version": "1.0.0",
  "apiVersion": "1.0",
  "description": "A focus timer in the chat aside.",
  "contributes": {
    "ui": [
      {
        "id": "focus.hud",
        "slot": "chat.aside",
        "title": "Focus",
        "entry": "dist/panel.mjs"
      }
    ]
  }
}
```

## package.json

```json
{
  "private": true,
  "type": "module",
  "scripts": {
    "build": "vite build",
    "watch": "vite build --watch",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "react": "^19.0.0",
    "react-dom": "^19.0.0"
  },
  "devDependencies": {
    "typescript": "^5.7.0",
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "vite": "^8.0.0",
    "esbuild": "^0.28.0",
    "@vitejs/plugin-react": "^5.0.0"
  }
}
```

Vite 8 把 esbuild 拆成了独立依赖，用 `minify: "esbuild"` 时要自己装。

## tsconfig.json

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true
  },
  "include": ["src"]
}
```

`noEmit: true` —— 类型检查交给 `tsc`，产物交给 Vite，两者不打架。

## src/vite-env.d.ts

`import "./styles.css"` 是副作用导入，TS 默认不认识 `.css`。三行声明就够：

```ts
/// <reference types="vite/client" />
```

（或者手写 `declare module "*.css";`。`vite/client` 里连 `?raw`、`?url` 这些
导入后缀都一起声明了。）

## src/App.tsx

```tsx
import { useEffect, useState } from "react";
import "./styles.css";

/** 宿主 store 里存的东西。它是你定的，不是宿主定的。 */
interface FocusState {
  startedAt?: number;
  minutes?: number;
}

/** 面板拿到的 api 只用到这几个方法 —— 按需声明，不用全写。 */
export interface PanelApi {
  store: { get: () => Promise<FocusState | undefined> };
  events: { on: (name: string, fn: () => void) => () => void };
  services: { commands: { invoke: (id: string) => Promise<unknown> } };
}

const formatLeft = (ms: number): string => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

export function App({ api }: { api: PanelApi }) {
  const [state, setState] = useState<FocusState | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());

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
  }, [api]);

  // 每秒重绘一次，只在计时进行中。
  useEffect(() => {
    if (!state?.startedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state?.startedAt]);

  if (state === undefined) return <div className="focus-pending">…</div>;

  const running = Boolean(state.startedAt);
  const left = running ? (state.minutes ?? 0) * 60_000 - (now - (state.startedAt ?? 0)) : 0;
  const done = running && left <= 0;

  return (
    <div className="focus">
      <div className={`focus-time${running && !done ? " live" : ""}`}>
        {running ? formatLeft(left) : "—"}
      </div>
      <div className="focus-sub">
        {done ? "区块已结束" : running ? `${state.minutes} 分钟区块进行中` : "今天还没开始"}
      </div>
      <button
        type="button"
        className="focus-btn"
        disabled={running && !done}
        onClick={() => void api.services.commands.invoke("focus.start")}
      >
        {running && !done ? "进行中" : "开始"}
      </button>
    </div>
  );
}
```

`PanelApi` 是你按需写的 —— 你没有 import 宿主的类型定义。写错了 `tsc` 会报，
但那是你对自己的代码做的检查，不是对宿主的。

## src/styles.css

```css
.focus { padding: 12px 14px; font-family: var(--font-ui); }
.focus-pending { padding: 12px 14px; font-size: 12px; opacity: .5; }

.focus-time {
  font: 600 26px/1.1 var(--font-mono);
  /* 每秒变一次的数字，不用等宽字体会左右抖 */
  font-variant-numeric: tabular-nums;
  color: var(--color-text);
}
.focus-time.live { color: var(--color-accent); }

.focus-sub { margin-top: 4px; font-size: 11.5px; color: var(--color-text-dim); }

.focus-btn {
  margin-top: 10px; padding: 5px 12px;
  border: 1px solid var(--color-border-strong); border-radius: 6px;
  background: transparent; color: var(--color-text);
  font: 500 12px var(--font-ui); cursor: pointer;
}
.focus-btn:disabled { cursor: default; opacity: .45; }
```

## src/panel.tsx

`entry` 指向这个文件 —— 普通的 React 挂载：

```tsx
import { createRoot } from "react-dom/client";
import { App, type PanelApi } from "./App";

export function mount(root: HTMLElement, api: PanelApi) {
  const el = document.createElement("div");
  root.appendChild(el);
  const tree = createRoot(el);
  tree.render(<App api={api} />);
  return () => tree.unmount();
}
```

`PanelApi` 是 `App.tsx` 里自己声明的接口，不是宿主导出的类型 —— 插件不需要
依赖宿主包，类型也是自己那份。

**返回清理函数不能省。** `tree.unmount()` 不调，reload 之后旧的 React 树还在跑。

## vite.config.mjs

```js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * 插件只加载 entry 一个模块，旁边的 .css 永远不会被 import —— 样式必须进 JS。
 *
 * Vite 库模式即使设了 cssCodeSplit: false 也会把 CSS 抽成独立文件（实测过），
 * 所以要自己把它塞进产物末尾。
 */
function inlineCss() {
  return {
    name: "inline-css",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const css = Object.entries(bundle).filter(([name]) => name.endsWith(".css"));
      if (css.length === 0) return;
      const text = css.map(([, chunk]) => String(chunk.source)).join("\n");
      const entry = Object.values(bundle).find((c) => c.type === "chunk" && c.isEntry);
      if (!entry) return;
      entry.code +=
        `\nconst s = document.createElement("style");` +
        `s.textContent = ${JSON.stringify(text)};` +
        `document.head.appendChild(s);\n`;
      for (const [name] of css) delete bundle[name];
    },
  };
}

export default defineConfig({
  plugins: [react(), inlineCss()],
  // 面板地址带 revision 段（wander-plugin://<id>/r<revision>/dist/panel.mjs），
  // 绝对路径 /assets/x.js 会把 r<revision>/dist 丢掉，404。
  // 这两行让它产出 new URL("assets/x.js", import.meta.url)。
  // 现在用不上 worker 也加上 —— 哪天加一张图就省得回头查。
  base: "",
  experimental: { renderBuiltUrl: () => ({ relative: true }) },
  build: {
    lib: { entry: "src/panel.tsx", formats: ["es"], fileName: () => "panel.mjs" },
    outDir: "dist",
    cssCodeSplit: false,
    minify: "esbuild",
    target: "chrome126",
  },
  // React 的运行时读 process.env.NODE_ENV。浏览器里没有 process，不替换就会在
  // 面板加载时报 "process is not defined"。
  define: { "process.env.NODE_ENV": '"production"' },
});
```

**构建完 `ls dist/` 确认一下。** 应该只有 `panel.mjs`。如果看到 `.css`，说明样式没进
产物 —— 面板会显示出来但完全没有样式，看起来像 UA 默认渲染的裸元素，而且不报错。

## 开发

```bash
npm install
npm run watch     # 改 src/ 自动重打包
```

然后 `plugin_reload("demo.focus")` 看结果。

---
