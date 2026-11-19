---
name: plugin-development
description: Build, extend, debug and publish Pi Workbench plugins. Use when the user asks to add or change a workbench capability (command, panel, tool, provider, theme, skill, menu, file/artifact renderer), create a plugin from scratch, fix a plugin that fails to load, or package an extension for others to install.
---

# Pi Workbench 插件开发

工作台的能力通过插件扩展。插件是应用数据目录下的一个独立文件夹，不改应用源码，也不
依赖应用内部的构建脚本。本技能只讲插件契约与开发流程；字段细节以
`references/api.md` 为准，完整可运行示例见 `references/example.md`。

## 0. 边界

- 只使用公开插件 API；不要修改、fork 或依赖 Pi 的内部实现。
- 不写用户的 `~/.pi`、`~/.agents`；插件自己的状态用插件 store、settings 和 secrets。
- 用户可见文案全部走 i18n：清单字符串用 `plugin.nls.json`，UI 用 `api.i18n.scope`，主模块
  用 `ctx.i18n.scope`（命令与通知不要写死中文或英文）。
- 图标用应用自带的图标体系或内联 SVG，禁止 emoji；颜色与间距用主题 token，不硬编码品牌色。
- `capabilities` 是安装披露，不是权限边界；不要把插件描述成沙箱。

## 1. 先选贡献点

| 需求 | 贡献点 |
| --- | --- |
| 可执行动作、快捷键 | `contributes.commands` + `ctx.commands.handle` |
| 常驻面板/状态条/浮动区 | `contributes.ui` + `slot` |
| 接管某个工具的输出 | `contributes.chatBlocks` |
| `@` 文件/上下文来源 | `contributes.context` |
| 右键菜单 | `contributes.menus` + `when` |
| 自定义文件预览 | `contributes.fileViewers` |
| 产物行渲染 | `contributes.artifactRenderers` |
| 主题 / 技能 | `contributes.themes` / `contributes.skills` |
| 给 Agent 加工具 | `ctx.agent.registerTool`（需 `onStartup`） |
| 新增模型提供商 | `ctx.agent.registerProvider`（需 `onStartup`） |
| 配置项 / 密钥 | `contributes.configuration` + `ctx.settings` / `ctx.secrets` |

一个插件可以同时声明多种贡献；不要为每个小功能拆一个插件。

## 2. 放哪里

安装后的插件位于应用数据目录的 `plugins/<id>/`。macOS 默认是
`~/Library/Application Support/Pi Workbench/workbench/plugins/<id>/`。

开发时可以直接把文件夹放进去，也可以走 Customize → Plugins → Add plugin 选择目录。
启停、安装、卸载都是热插拔，不需要重启应用。插件目录内的入口、主题和技能路径必须是
相对路径，不能逃出插件目录。

## 3. 最小骨架

```text
<plugin-id>/
  plugin.json
  main.mjs                  # 有宿主侧逻辑时
  ui/<panel>.mjs            # 有 UI 时
  skills/<skill>/SKILL.md   # 给 Agent 的技能
  themes/<name>.json        # 主题
  plugin.nls.json           # 清单多语言
```

```json
{
  "id": "example.focus",
  "name": "%plugin.name%",
  "version": "0.1.0",
  "apiVersion": "1.0",
  "description": "%plugin.description%",
  "main": "main.mjs",
  "activationEvents": ["onStartup"],
  "contributes": {
    "commands": [{ "id": "focus.start", "title": "%command.start%" }],
    "ui": [
      {
        "id": "focus.hud",
        "slot": "chat.aside",
        "title": "%panel.title%",
        "entry": "ui/hud.mjs",
        "order": 10
      }
    ]
  }
}
```

只要技能或主题的插件可以用 `activationEvents: ["onCommand:..."]` 保持惰性；声明工具或
Provider 的插件必须 `onStartup`，否则激活前它们不存在。

## 4. 主模块

```js
export function activate(ctx) {
  ctx.commands.handle("focus.start", async () => {
    await ctx.store.set({ startedAt: Date.now() });
    ctx.notify("Focus block started", "success");
    return { refresh: true };
  });

  ctx.agent.registerTool({ name, label, description, parameters, execute });
  return () => {};
}
```

- `ctx.data` 是激活时的快照；读写持久化用 `ctx.store.get()/set()`。
- 配置与凭据用 `ctx.settings`、`ctx.secrets`；不要把明文写进 store。
- 诊断用 `ctx.log` 与 `ctx.output.createChannel()`；日志会出现在 Customize → Plugins → Logs。
- 长任务用 `ctx.ui.progress()`，它带可取消的 `task.signal`。
- `ctx.watch()` 监听工作区，工作区切换或停用时自动释放。
- 跨进程/跨插件的数据必须可结构化克隆，函数和类实例传不过去。

## 5. UI 模块

```js
export function mount(root, api) {
  const t = api.i18n.scope({ en: { run: "Run" }, "zh-CN": { run: "运行" } });
  const button = document.createElement("button");
  button.textContent = t("run");
  button.addEventListener("click", () => api.services.commands.invoke("focus.start"));
  root.replaceChildren(button);

  const off = api.i18n.onChange(() => (button.textContent = t("run")));
  return () => {
    off();
  };
}
```

- 入口导出 `mount(root, api)`，返回清理函数；聊天卡片还可导出 `update(root, context)` 原地更新。
- UI 是普通 ES 模块：纯 DOM 或自带框架。宿主不提供 React 内部。
- 需要 npm 依赖时先自行打包成单文件，把 `entry` 指向打包结果；应用不会解析 `node_modules`。
- `api.store`、`api.settings`、`api.secrets`（只有 `has/set/delete/keys`）是插件作用域。
- `api.rpc` 打通主模块与 UI；`api.events.on` 订阅主题、会话、插件状态等变化。

## 6. 开发循环

1. 在插件目录写 `plugin.json`、`main.mjs`、UI 入口。
2. 装到 `plugins/<id>/`，在 Customize → Plugins 里 Reload。
3. 命令面板/`/` 菜单验证入口；面板验证挂载与主题。
4. 出错时打开该插件的错误页看失败信息、堆栈与日志；修好再 Reload。
5. 改 UI 文件时提升 `version`，否则可能命中旧模块缓存。

验证要点：

- 禁用插件后，它贡献的命令、面板、工具、Provider、主题应立即消失，其他插件不受影响。
- 切换工作区、切换语言、切换主题后，面板不报错、不丢状态。
- 失败路径可读：清单写错有明确字段名，运行时报错能在 Logs 找到堆栈。

## 7. 常见错误

- 没有插件入口的概念，把功能硬编码进应用外壳。
- 只声明 `onCommand` 却贡献工具或 Provider。
- 清单里写绝对路径或 `../` 跳出插件目录。
- UI 直接 `import` npm 包却没有打包，`entry` 仍指向源码。
- 只补一种语言的清单文案，或 UI 文案硬编码。
- 把 `capabilities` 当成权限系统来做方案。

## 8. 分发

- 交付物就是插件目录：清单、主模块、打包后的 UI、主题、技能、`plugin.nls.json`。
- 发布前升 `version`，更新 `description` 与 `capabilities` 披露。
- 安装方式：Customize → Plugins → Add plugin 选择目录。需要市场条目时，由宿主目录提供
  `checksums` 与 `minAppVersion` 校验；插件作者只需保证目录内容与版本一致。

## 9. 参考

- `references/api.md`：清单字段、贡献点、`ctx`/UI API、服务、主题、隔离与分发规则。
- `references/example.md`：从零到可安装的完整插件（命令、面板、工具、技能、主题）。
