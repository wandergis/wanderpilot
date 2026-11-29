# 插件开发实战：从空目录到一个可安装的插件

本文用一个完整例子（比 `plugins/market/example-focus` 略小）走一遍插件链路：清单、主模块、UI、
命令、工具、设置、密钥、诊断、打包、调试和发布。接口字段以 `docs/plugin-api.md` 为准，
这里只讲“怎么把它写出来”。

## 0. 先想清楚插件的边界

工作台把插件分成两层：

- **主模块**（`main.mjs`）：跑在 Node 里，负责命令逻辑、Agent 工具、Provider、RPC、
  文件读写和宿主服务调用。安装在用户目录的插件跑在 Electron `utilityProcess`，内置插件
  跑在主进程内。
- **UI 模块**（`ui/*.mjs`）：跑在渲染进程，挂到某个 slot，直接操作 DOM，通过 `api` 调用
  宿主服务和主模块。

两层共享同一个插件级 `store`，但**没有共享内存**：安装型插件跨进程，参数必须是可结构化
克隆的普通值（不允许函数、类实例、`Date` 之外的复杂对象也尽量转为字符串/数字）。

## 1. 目录结构与最小清单

```text
plugins/market/example-focus/
  plugin.json
  main.mjs
  ui/
    hud.mjs
  themes/
    botanical.json
  skills/
    focus-coach/SKILL.md
```

`plugin.json` 是唯一入口，最小可用版本：

```json
{
  "id": "example.focus",
  "name": "Focus Studio",
  "version": "0.1.0",
  "apiVersion": "1.0",
  "description": "A focus timer with a theme, a slot and an agent tool.",
  "main": "main.mjs",
  "contributes": {
    "commands": [
      {
        "id": "focus.start",
        "title": "Start a focus block",
        "keybinding": "Mod+Alt+F"
      }
    ],
    "ui": [
      {
        "id": "focus.hud",
        "slot": "chat.aside",
        "title": "Focus HUD",
        "entry": "ui/hud.mjs",
        "order": 10
      }
    ]
  }
}
```

清单校验发生在加载期：`id` 必须是反向域名式的小写标识，`apiVersion` 必须是 `1.0`，
命令 id 在插件内唯一，`contributes.ui[].slot` 必须属于宿主开放列表。校验失败时插件停在
`error`，Customize 会显示原因。

### 可选：清单本地化

想给中文用户显示中文标题时，不用复制多份清单：把 `plugin.json` 里的展示字段换成占位符，
再加一个 `plugin.nls.json`。

`plugin.json`（只改动展示字段，其余照常）：

```json
{
  "id": "example.focus",
  "name": "%name%",
  "version": "0.1.0",
  "apiVersion": "1.0",
  "description": "%description%",
  "main": "main.mjs",
  "contributes": {
    "commands": [{ "id": "focus.start", "title": "%command.start%" }]
  }
}
```

`plugin.nls.json`：

```json
{
  "en": {
    "name": "Focus Studio",
    "description": "A focus timer.",
    "command.start": "Start a focus block"
  },
  "zh-CN": {
    "name": "专注工作室",
    "description": "专注计时器。",
    "command.start": "开始专注"
  }
}
```

占位符必须占满整个字符串（`%name%`），支持 `name`、`description`、命令/UI/菜单/预览器标题
和 `configuration` 的标题与描述。解析顺序是当前语言 → `en` → 裸 key；切换语言后即时生效。

清单之外的运行时文案也走同一套顺序：主模块用 `ctx.i18n.scope({ en, "zh-CN" })`（例如
`ctx.notify(t("focus.notify.started", { minutes }))`），UI 模块用 `api.i18n.scope(...)`；
`ctx.i18n.locale` 和 `api.i18n.locale` 都是实时语言，UI 还要用 `api.i18n.onChange` 重绘。
`plugins/market/example-focus` 同时演示了清单占位符、`plugin.nls.json`、UI/主模块词典和注册表
`nls` 四层本地化。

### 常用清单字段

| 字段 | 用途 |
| --- | --- |
| `activationEvents` | `onStartup`（默认）/ `onCommand:<id>` / `workspaceContains:<path>`；惰性插件激活后为 `inactive`，首次执行命令才载入主模块 |
| `engines.workbench` | 版本范围，例如 `^0.1.0`；不满足时直接 `error` |
| `extensionDependencies` | 依赖的插件 id，按深度优先激活，缺失/禁用/失败都会中止 |
| `capabilities` | 安装披露（`fs`、`process`、`network`、`secrets`、`clipboard`、`agent`、`browser`、`terminal`、`ui`），只展示不拦截 |
| `configuration` | 声明式设置 schema，Customize 自动渲染表单 |
| `menus` + `when` | 右键菜单；`when` 支持 `&&`、`||`、`!`、比较和正则 |
| `fileViewers` / `artifactRenderers` | 按扩展名/MIME/产物 kind 接管预览 |
| `themes` / `skills` | 主题 JSON 和技能目录 |

`plugins/market/example-focus` 是这些要素的完整样例：`plugin.json` 使用占位符并声明
`engines.workbench`、`capabilities`、`activationEvents` 和 `configuration`（时长、标签、
通知开关），`plugin.nls.json` 提供中英文清单文案，`main.mjs` 通过 `ctx.settings` 读取配置
并用 `ctx.i18n` 输出通知，三个 UI 入口各自用 `api.i18n`。照它抄一遍即可覆盖第三方插件的
主链路，而不是只写一个能加载的空壳。

## 2. 主模块：命令、数据与设置

```js
export function activate(ctx) {
  ctx.commands.handle("focus.start", async ({ args }) => {
    const minutes = Number(args) || 25;
    await ctx.setData({
      startedAt: Date.now(),
      endsAt: Date.now() + minutes * 60_000,
      minutes,
    });
    ctx.notify(`Focus block started — ${minutes} minutes`, "success");
    return { refresh: true };
  });

  return () => {
    // 可选清理；宿主在停用或重载前调用。
  };
}
```

- `ctx.data` 是激活时的快照，`ctx.store.get()/set()` 是实时的持久化读写，`ctx.setData()`
  等价于 `store.set` 并触发 UI 的 `plugin:data` 事件。
- `ctx.commands.handle` 的返回值可以是 `{ data }`、`{ overlay }`、`{ refresh }`，调用方
  （命令面板或 `api.services.commands.invoke`）能拿到 `data`。
- `ctx.settings.get()/set()` 只能写 `contributes.configuration` 里声明过的 key，类型、
  enum 和范围都由宿主校验。
- `ctx.i18n.scope({ en, "zh-CN" })` 返回主模块用的翻译函数；`ctx.i18n.locale` 是实时语言，
  所以命令和通知不需要缓存语言。
- `ctx.secrets.get/set/delete/keys()` 存插件级密钥；UI 侧只有 `has/set/delete/keys`，
  明文不回传渲染进程。

## 3. 主模块：Agent 工具与 Provider

```js
ctx.agent.registerTool({
  name: "focus_note",
  label: "Focus note",
  description: "Append a note to the focus notebook.",
  parameters: {
    type: "object",
    properties: { note: { type: "string" } },
    required: ["note"],
    additionalProperties: false,
  },
  async execute(input, runtime) {
    runtime.onUpdate?.("writing note…");
    return { text: `Saved: ${input.note}`, details: { cwd: runtime.cwd } };
  },
});

ctx.agent.registerProvider({
  id: "focus-lab",
  name: "Focus Lab",
  baseUrl: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
  apiKey: "$OPENAI_API_KEY",
  api: "openai-completions",
  models: [{ id: "qoder/dfmodel", name: "DF Model", input: ["text"] }],
});
```

工具名必须是 `^[a-z][a-z0-9_]*$`。工具和 Provider 只有在主模块激活后才存在，所以声明它们
的插件不能只靠 `onCommand` 惰性激活（除非接受“执行过命令后才出现”）。重新注册同一个
Provider id 会替换旧值；批量改动后调用 `ctx.agent.refreshProviders()` 让会话重建。

需要在任意工具执行前后插一段自己的逻辑时，用工具中间件，不要包装 `execute`：

```js
ctx.tools.intercept({
  id: "focus.audit-writes",
  order: 50,
  tools: ["write", "edit"],
  before(call) {
    ctx.log.info("write requested", { cwd: call.cwd });
  },
  after(outcome) {
    return { details: { ...(outcome.details ?? {}), audited: true } };
  },
});
```

`before` 返回 `{ block: true, reason }` 可拒绝调用，返回 `{ args }` 可改写参数（内置危险命令
守卫看到的是改写后的参数）；`after` 可返回 `text` / `details` / `isError` 补丁。中间件覆盖
内置、插件、MCP 与 codemode 调用，按 `order` 升序执行，同 id 重复注册会替换；单个 handler
超过 5 秒或抛错会被跳过并记为插件错误，不会阻断工具调用。

## 4. 主模块：诊断、进度、文件监听与 OAuth

```js
export function activate(ctx) {
  const out = ctx.output.createChannel("sync");

  ctx.commands.handle("sync.run", async () => {
    ctx.log.info("sync requested");
    await ctx.ui.progress(
      { title: "Syncing notes", message: "collecting", cancellable: true },
      async (task) => {
        task.report("uploading", 40);
        if (task.signal.aborted) return;
        out.appendLine(`uploaded at ${new Date().toISOString()}`);
        task.report("done", 100);
      },
    );
  });

  const stop = ctx.watch(["**/*.md"], (event) => {
    ctx.log.debug(`${event.event} ${event.path}`);
  });
  return () => stop();
}
```

- `ctx.log` 有 `debug/info/warn/error` 四级，`ctx.log(msg)` 等于 `info`。
- `ctx.output.createChannel(name)` 的条目带 `[name]` 前缀，与日志共用每插件 500 条环形
  缓冲；`show()` 会打开 Customize 的插件页。
- `ctx.ui.progress` 的 `signal` 在用户点取消时 abort，任务结束后进度卡自动关闭。
- `ctx.watch` 基于 `fs.watch(recursive)`，切换工作区或停用插件时自动释放。
- 需要第三方登录时用 `ctx.services.auth.oauth(options)`：系统浏览器 + 回环地址 + PKCE，
  返回 token 后自己写进 `ctx.secrets`。宿主不保存 token。

这些日志不需要自己写页面：Customize → Plugins 的每一行都有 Logs 面板（级别、时间、
消息、detail、刷新、清空），`status: "error"` 的插件还会显示错误文本和 Reload 按钮。

## 5. UI 模块：slot 与 api

```js
export function mount(root, api) {
  root.dataset.pwUi = "focus-hud";
  const render = async () => {
    const data = (await api.store.get()) ?? {};
    root.innerHTML = `<div class="hud">${data.endsAt ? "Running" : "Idle"}</div>`;
  };
  const off = api.events.on("plugin:data", render);
  void render();
  return () => off();
}
```

要点：

- `mount(root, api)` 可以返回清理函数，切换 slot 内容时调用。
- `api.store` 与主模块共享；`api.services.commands.invoke(id, args)` 能直接触发自己的命令。
- `api.events.on("plugin:data" | "theme" | "chat" | "session" | "status" | ...)` 是宿主事件，
  记得在清理函数里取消订阅。
- 文案一律走 `api.i18n.scope({ en, "zh-CN": zh })`，不要硬编码中文或英文；缺语言时回退英文。
- 颜色、字体、间距使用主题 token（`--color-*`、`--font-ui`、`--font-mono`），不要写死品牌色；
  图标用 Lucide 或内联 SVG，不要用 emoji。
- UI 模块是普通 ES module，可以 `import` npm 包；但 manifest 里必须指向
  `scripts/build-plugins.mjs` 产出的 `build/<name>.mjs`，见下一节。

### 菜单、面板、预览器

```json
{
  "contributes": {
    "menus": [
      {
        "id": "focus.menu.start",
        "command": "focus.start",
        "location": "files.context",
        "title": "Start a focus block",
        "when": "resourceExt == '.md'"
      }
    ],
    "fileViewers": [
      {
        "id": "focus.viewer",
        "title": "Focus board",
        "extensions": [".focus"],
        "entry": "ui/viewer.mjs",
        "priority": 60
      }
    ]
  }
}
```

- UI 侧用 `api.menus.list(location, context)` 读取过滤后的菜单项，用
  `api.fileViewers.match(path)` / `api.fileViewers.mount(root, viewer, context)` 接管预览。
- 需要完整浮层时用 `api.ui.openPanel({ id, entry, title, width })`，返回关闭函数。
- 产物行渲染器用 `api.artifactRenderers.match/mount`，入口约定与预览器相同。

## 6. 构建：什么时候需要 `build/`

`scripts/build-plugins.mjs` 只处理 manifest 中 `entry` 以 `build/` 开头的 UI 入口：

| 清单 entry | 源文件 | 是否打包 |
| --- | --- | --- |
| `ui/hud.mjs` | `ui/hud.mjs` | 否，直接以 ES module 加载 |
| `build/hud.mjs` | `ui/hud.mjs` | 是，esbuild 打成自包含 bundle |

如果 UI 只用了浏览器 API 和主题 token，直接写 `ui/hud.mjs` 即可；一旦 `import` 了 npm 包，
把清单改成 `build/hud.mjs`，源文件仍放在 `ui/hud.mjs`，然后运行：

```bash
node scripts/build-plugins.mjs
```

主模块不被这个脚本处理：安装在用户目录的插件由 `utilityProcess` 直接加载 `main.mjs`，
所以主模块里 `import` 的依赖必须能在应用运行时的解析路径里找到（内置插件位于仓库内，
安装型插件建议自带依赖或只用 Node 内置模块）。

## 7. 调试

1. **Customize → Plugins**：安装型插件有 Logs 面板和启用开关；`error` 状态的插件点错误标签
   会进入独立错误页，显示失败信息、堆栈、插件目录、能力列表和实时日志，并提供 Reload 与
   禁用。Reload 会禁用再启用，等于重新读盘。错误页的 **Fix with agent** 会带着插件目录、
   错误、堆栈和最近日志新开一个会话，交给 `plugin-development` 技能定位并修复；修完回到
   插件列表点 Reload 复验即可。
2. **独立数据目录**：设置 `WANDERPILOT_DATA_DIR` 指到临时目录，避免污染真实设置。
3. **确定性测试**：设置 `WANDERPILOT_NATIVE=off`，跳过原生资源发现。
4. **冒烟脚本**：参考 `.workbench/plugin-ui-smoke.mjs` 的写法，用 Playwright 打开应用、
   触发命令、断言行内 UI；正式证据脚本放 `scripts/`，临时脚本放 `.workbench/`（已 gitignore）。
5. **单元测试**：`packages/plugin-host/src/plugin-host.test.ts` 里的 `writePlugin()` 会现场
   生成一个插件目录，可以直接扩展来覆盖新命令或新事件。

验证顺序建议：相关单测 → `pnpm typecheck` → `pnpm lint` → `pnpm test` →
`pnpm build`。只有在行为涉及真实 Pi 会话时才启动应用；不要用全量 e2e 当回归手段。

## 8. 自举开发：让 agent 自己写插件

应用内置一个只带技能的插件 `builtin.plugin-dev`，贡献 `plugin-development` 技能。它在
「给工作台加一个能力」时会自动进入 agent 的上下文，把流程固定成：选贡献点 → 建
`plugins/builtin/<name>` 骨架 → 相关单测 → `pnpm typecheck` / `pnpm build` →
Customize Reload 看 Logs → 定向截图 → 补 i18n 与中英文 README → 提交。

- 技能在 Customize → Skills 里可见；禁用 `builtin.plugin-dev` 会同时从 Pi 技能加载器移除。
- 技能只写流程、边界和验收标准，不复制字段表；字段仍以 `docs/plugin-api.md` 为准。
- 自举闭环由三件事组成：技能（怎么改）、插件 API（能改什么）、Customize 的 Reload /
  Logs / 独立错误页（改坏了怎么定位）。

## 9. 发布到本地注册表

`plugins/registry.json` 是随应用分发的本地注册表。一个条目：

```json
{
  "id": "example.focus",
  "name": "Focus Studio",
  "version": "0.3.0",
  "description": "A focus timer with a theme and an agent tool.",
  "category": "example",
  "download": "packages/example.focus-0.3.0.zip",
  "sha256": "<zip 的 sha256，由 build-market 回填>",
  "minAppVersion": "0.1.0",
  "apiVersion": "1.0",
  "capabilities": ["agent", "ui"],
  "changelog": "Adds manifest/UI localization and a settings schema.",
  "nls": {
    "zh-CN": {
      "name": "专注工作室",
      "description": "专注计时器示例。",
      "category": "效率",
      "changelog": "新增清单与 UI 本地化以及设置 schema。"
    }
  }
}
```

安装时 `verifyCatalogChecksums` 会逐文件核对 sha256，路径逃逸或哈希不符都会中止复制；
`minAppVersion` / `apiVersion` 不满足时直接拒绝。`capabilities` 只用于安装披露，
`signature` 目前只记录、不验签。`nls` 只覆盖 `name`、`description`、`category` 和
`changelog`，市场以英文名为主标题、当地语言为副标题，与已安装列表保持一致。

## 10. 常见坑

- **跨进程边界**：安装型插件的 `ctx` 调用参数会被结构化克隆，`Date`、`Map` 之外的对象
  建议先转成普通值；函数不能传。
- **worker 里不要 import 工作台包**：`apps/desktop/src/main/plugin-worker.mjs` 跑在
  `utilityProcess`，没有打包器处理 `@wanderpilot/plugin-api`；它内部的 glob 逻辑是
  本地副本，改 `packages/plugin-api/src/glob.ts` 时要同步。
- **i18n key 必须成对**：`packages/plugin-api/src/i18n.ts` 的 `EN_MESSAGES` 与
  `ZH_CN_MESSAGES` 缺一个都会让 typecheck 失败；插件自带 locales 同理。
- **主题 token**：硬编码颜色在浅色/深色主题下会失真；用 `--color-*`。
- **Shiki 裁剪**：`@pierre/diffs` 的语法目录在构建时被裁掉，新界面必须保持
  `preferredHighlighter: "highlights"`。
- **惰性激活**：只声明了 `onCommand` 的插件在首次执行命令前没有工具和 Provider；
  如果 UI 依赖主模块数据，记得在 UI 里先 `commands.invoke` 再渲染。
