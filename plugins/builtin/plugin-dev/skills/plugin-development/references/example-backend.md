# 示例：带后端的插件（React + Node）

一个 SSH 主机面板：列表、点一下连上去执行命令、显示输出。

**插件有两半** —— 一半是 Node 进程，一半是网页。什么时候该把逻辑放到哪一半，
比代码本身更重要。

- `main.mjs` 跑在独立的 Node 进程里：连接池、读 `~/.ssh/config`、执行命令
- `web/` 是普通 React 项目：渲染、点击、加载态

## 目录

**`src/` 必须分三层。** 前后端混在一个目录里，三个月后没人分得清哪个文件
碰得到数据库、哪个只能在浏览器里跑 —— 而放错的代价是运行时白屏，构建时
不报错。

```text
demo.ssh/
  plugin.json            ← 入口指向 dist/，不是 src/
  package.json
  vite.config.mjs
  main.mjs               ← Node 那一半的入口（activate）

  src/
    server/              ← 跑在 Node 进程。碰文件、网络、数据库
      ssh.mjs
      config.mjs
    web/                 ← 跑在渲染进程。碰 DOM、React
      panel.tsx          ← mount 入口（vite 的 entry）
      App.tsx
      styles.css
    shared/              ← 两边都 import。**纯逻辑，不碰 node 也不碰 DOM**
      types.ts
      format.mjs

  dist/                  ← 构建产物，plugin.json 指向这里
    main.mjs
    panel.mjs
  node_modules/          ← 只有 main.mjs 的运行时依赖需要分发
```

### 怎么判断放哪

一句话：**这段代码需要什么？**

| 需要 | 放 | 理由 |
|---|---|---|
| `node:fs`、`child_process`、网络、数据库连接 | `server/` | 渲染进程里没有这些 |
| `document`、`window`、React 组件 | `web/` | Node 进程里没有 DOM |
| 纯函数：格式化、颜色计算、类型定义 | `shared/` | 两边用同一份，避免分叉 |

**`shared/` 是最容易写错的。** 图省事把「算颜色的函数」和「读配置文件」
放进同一个文件，然后 web 那边 import 了它 —— 面板一加载就是
`fileURLToPath is not a function`。而 Vite 构建不会报这个：它只会把 node
内置模块标成 external，跑起来才炸。

### 三层之间怎么通信

- `web/` → `server/`：**只能** `api.rpc.invoke("方法名", 参数)`
- `server/` → `web/`：`ctx.rpc.handle("方法名", fn)`，结果自动回传
- `shared/`：被 import，不参与通信

`web/` 里绝不能 `import "../server/xxx.mjs"` —— 那会把 node 代码打进浏览器
包。这条用脚本守：见下面的「边界检查」。

### 边界检查

带后端的插件建议加一个检查脚本，挂进 `build`：

```js
// scripts/check-boundaries.mjs —— 完整版见 plugins/market/gis-studio/scripts/
// 规则：
//   shared/  不能 import node: / duckdb / server/，不能出现 document / window
//   web/     不能 import node: / server/
//   server/  不能出现 document / window
```

跑起来是一行：

```bash
node scripts/check-boundaries.mjs
# [boundaries] ✓ 27 个文件，三层边界干净
```

没有这个的话，「shared 里不小心 import 了 node:fs」只能等到用户打开面板
白屏才发现。

## 依赖怎么装

这是最容易搞混的地方。一个 `package.json`，两类依赖：

```json
{
  "name": "demo-ssh",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "vite build",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "ssh2": "^1.16.0",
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

| | 谁用 | 怎么分发 |
| --- | --- | --- |
| `ssh2` | `main.mjs` | **留在 `node_modules/`**，跟着插件目录走 |
| `react`、`react-dom` | `src/web/` | 被 Vite 打进 `dist/panel.mjs`，不用分发 |

`main.mjs` 的 `import "ssh2"` 解析到插件自己的 `node_modules`（实测过）。
UI 的依赖打完包就没用了 —— 分发时 `node_modules` 里只剩 `ssh2`。

两者能共存，我实测过：同一个插件里 React 面板 + `main.mjs` 里 `import "ms"`，
都能正常工作。

## plugin.json

```json
{
  "id": "demo.ssh",
  "name": "SSH Hosts",
  "version": "1.0.0",
  "apiVersion": "1.0",
  "description": "Manage SSH hosts and run commands.",
  "main": "main.mjs",
  "activationEvents": ["onStartup"],
  "contributes": {
    "commands": [
      { "id": "ssh.refresh", "title": "Refresh hosts" },
      { "id": "ssh.run", "title": "Run a command" }
    ],
    "ui": [
      {
        "id": "ssh.panel",
        "slot": "right.panel",
        "title": "SSH",
        "entry": "dist/panel.mjs"
      }
    ]
  }
}
```

`activationEvents: ["onStartup"]` 是**必须的** —— 没有它主模块不启动，命令也不存在。

## main.mjs

```js
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Client } from "ssh2";

/** 连接池放模块级 —— store 要能 JSON 序列化，socket 不行。 */
const pool = new Map();

/** 读 ~/.ssh/config 的 Host 段。真项目里用 ssh-config 这个包。 */
async function loadHosts() {
  let text = "";
  try {
    text = await readFile(join(homedir(), ".ssh", "config"), "utf8");
  } catch {
    return [];
  }
  const hosts = [];
  let current;
  for (const line of text.split("\n")) {
    const host = line.match(/^\s*Host\s+(.+)$/i);
    if (host) {
      if (current) hosts.push(current);
      current = { alias: host[1].trim(), hostname: host[1].trim() };
      continue;
    }
    const name = line.match(/^\s*HostName\s+(.+)$/i);
    if (name && current) current.hostname = name[1].trim();
    const user = line.match(/^\s*User\s+(.+)$/i);
    if (user && current) current.user = user[1].trim();
  }
  if (current) hosts.push(current);
  // 带通配符的段是默认值，不是真主机。
  return hosts.filter((h) => !h.alias.includes("*"));
}

async function connect(alias, ctx) {
  if (pool.has(alias)) return pool.get(alias);
  const target = (await loadHosts()).find((h) => h.alias === alias);
  if (!target) throw new Error(`unknown host: ${alias}`);

  const client = new Client();
  await new Promise((resolve, reject) => {
    client
      .on("ready", resolve)
      .on("error", reject)
      .connect({
        host: target.hostname,
        username: target.user ?? process.env.USER,
        // 密钥走 ctx.secrets —— 它不会进渲染进程。
        privateKey: await ctx.secrets.get(`key:${alias}`),
      });
  });
  pool.set(alias, client);
  return client;
}

const exec = (client, command) =>
  new Promise((resolve, reject) => {
    client.exec(command, (err, stream) => {
      if (err) return reject(err);
      let out = "";
      stream
        .on("data", (chunk) => (out += chunk))
        .on("close", () => resolve(out))
        .on("error", reject);
    });
  });

export async function activate(ctx) {
  // 启动时就载一次，面板一打开就有内容。
  await ctx.store.set({ hosts: await loadHosts() });

  ctx.commands.handle("ssh.refresh", async () => {
    await ctx.store.set({ hosts: await loadHosts() });
    return { refresh: true };
  });

  // 参数是 { args?: string }，不是裸字符串。
  ctx.commands.handle("ssh.run", async ({ args }) => {
    const [alias, ...rest] = String(args ?? "").split(" ");
    if (!alias) return { refresh: false };
    await ctx.store.set({ busy: alias });
    try {
      const client = await connect(alias, ctx);
      const output = await exec(client, rest.join(" ") || "uptime");
      await ctx.store.set({
        hosts: await loadHosts(),
        busy: undefined,
        selection: { alias, output: output.trim(), at: Date.now() },
      });
    } catch (error) {
      await ctx.store.set({ busy: undefined, error: String(error) });
    }
    return { refresh: true };
  });

  return () => {
    // 不关的话 reload 之后旧连接还挂着，几次就把连接数配额耗光。
    for (const client of pool.values()) client.end();
    pool.clear();
  };
}
```

## src/shared/types.ts

```ts
export interface Host {
  alias: string;
  hostname: string;
  user?: string;
}

export interface Selection {
  alias: string;
  output: string;
  at: number;
}

export interface SshState {
  hosts?: Host[];
  busy?: string;
  error?: string;
  selection?: Selection;
}

/**
 * 面板用到的宿主 API —— 按需声明。
 * 不依赖宿主导出的类型，插件不需要多一个包。
 */
export interface PanelApi {
  store: { get: () => Promise<SshState | undefined> };
  events: { on: (name: string, fn: () => void) => () => void };
  services: { commands: { invoke: (id: string, args?: string) => Promise<unknown> } };
}
```

## src/web/App.tsx

```tsx
import { useCallback, useEffect, useState } from "react";
import type { PanelApi, SshState } from "./types";

export function App({ api }: { api: PanelApi }) {
  const [state, setState] = useState<SshState>({});
  const [filter, setFilter] = useState("");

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

  const run = useCallback(
    (alias: string) => void api.services.commands.invoke("ssh.run", alias),
    [api],
  );

  const hosts = (state.hosts ?? []).filter((h) =>
    h.alias.toLowerCase().includes(filter.toLowerCase()),
  );

  return (
    <div className="ssh">
      <input
        className="ssh-filter"
        value={filter}
        placeholder="筛选主机"
        onChange={(event) => setFilter(event.target.value)}
      />

      <div className="ssh-list">
        {hosts.length === 0 && <div className="ssh-empty">没有匹配的主机</div>}
        {hosts.map((host) => (
          <button
            key={host.alias}
            type="button"
            className="ssh-row"
            data-busy={state.busy === host.alias || undefined}
            onClick={() => run(host.alias)}
          >
            <span className="ssh-alias">{host.alias}</span>
            <span className="ssh-host">{host.hostname}</span>
          </button>
        ))}
      </div>

      {state.error && <div className="ssh-error">{state.error}</div>}

      {state.selection && (
        <pre className="ssh-out">
          {state.selection.alias}
          {"\n\n"}
          {state.selection.output}
        </pre>
      )}
    </div>
  );
}
```

## src/web/styles.css

```css
.ssh { padding: 10px 12px; font: 12px var(--font-ui); display: flex; flex-direction: column; gap: 8px; }

.ssh-filter {
  width: 100%; padding: 4px 8px; font: inherit;
  background: transparent; color: var(--color-text);
  border: 1px solid var(--color-border-strong); border-radius: 5px;
}
.ssh-filter:focus { outline: none; border-color: var(--color-accent); }

.ssh-list { display: flex; flex-direction: column; }

.ssh-row {
  display: flex; justify-content: space-between; gap: 8px;
  padding: 5px 0; background: none; border: 0;
  border-bottom: 1px solid var(--color-border);
  color: var(--color-text); font: inherit; text-align: left; cursor: pointer;
}
.ssh-row:hover { color: var(--color-accent); }
.ssh-row[data-busy] { opacity: .5; cursor: progress; }

.ssh-alias { font-weight: 500; }
.ssh-host { color: var(--color-text-dim); font-size: 11px; }
.ssh-empty { padding: 8px 0; color: var(--color-text-dim); font-size: 11px; }
.ssh-error { color: var(--color-danger); font-size: 11px; }

.ssh-out {
  margin: 0; padding: 8px; border-radius: 4px;
  background: var(--color-code-bg); color: var(--color-text-muted);
  font: 11px/1.5 var(--font-mono); white-space: pre-wrap; overflow-x: auto;
}
```

## src/web/panel.tsx

```tsx
import { createRoot } from "react-dom/client";
import { App } from "./App";
import type { PanelApi } from "./types";
import "./styles.css";

export function mount(root: HTMLElement, api: PanelApi) {
  const el = document.createElement("div");
  root.appendChild(el);
  const tree = createRoot(el);
  tree.render(<App api={api} />);
  return () => tree.unmount();
}
```

## vite.config.mjs

```js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/** 插件只加载 entry 一个模块 —— 样式必须进 JS，见 example-react.md。 */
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
  build: {
    lib: { entry: "src/web/panel.tsx", formats: ["es"], fileName: () => "panel.mjs" },
    outDir: "dist",
    cssCodeSplit: false,
    minify: "esbuild",
    target: "chrome126",
  },
  define: { "process.env.NODE_ENV": '"production"' },
});
```

## 一个容易犯的错：store 是整体替换

上面每个 `ctx.store.set(...)` 都把 `hosts` 一起带上了。这不是啰嗦：

```js
await ctx.store.set({ hosts });                    // { hosts }
await ctx.store.set({ selection: {...} });         // ← 只有 selection，hosts 没了
```

`set` **替换**整个值，不做合并。我在实测时就漏了一次，结果是点一下主机，列表
整个变空。

要保留旧字段就显式展开：

```js
const prev = (await ctx.store.get()) ?? {};
await ctx.store.set({ ...prev, selection: { alias, output } });
```

或者像我上面那样，每次写全 —— 状态小的时候更不容易错。

## 为什么这么分工

| 放在 `main.mjs` | 放在 React |
| --- | --- |
| SSH 连接、执行命令 | 渲染列表、筛选、点击 |
| 读 `~/.ssh/config` | 加载态、错误提示 |
| 连接池、重试 | 任何用户能看见的东西 |
| **任何碰密钥的东西** | 任何用户交互 |

放错的代价很具体：在 React 里读文件要用户授权目录、在 React 里存密钥等于存进
localStorage、在 React 里做长连接会被页面刷新打断。

（判断依据和分工的理由在 SKILL.md 的「插件有两半」一节。）

## 密钥

```js
await ctx.secrets.set(`key:${alias}`, privateKeyPem);   // main.mjs 里写
const key = await ctx.secrets.get(`key:${alias}`);      // main.mjs 里读
```

`ctx.secrets` 的值**不会进渲染进程** —— 这是它和 `ctx.store` 的区别。
不要 `await ctx.store.set({ key })`，那等于把私钥送到网页里。

---

## 先装进 app，再谈细节

写完 `mount` 就 `plugin_reload` 看那个面板。别另外搭 HTML 页面 ——
真面板里的宽度、主题、相邻面板没有替代品。