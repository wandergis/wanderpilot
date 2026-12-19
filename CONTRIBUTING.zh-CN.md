# 参与开发

[English](CONTRIBUTING.md) · [简体中文](CONTRIBUTING.zh-CN.md)

这份文件讲怎么构建、怎么验证、怎么把一个改动交上来。产品能力看
`README.zh-CN.md`；架构说明在 `docs/`，踩过的坑在 `docs/traps.md`，
`AGENTS.md` 是给 agent 看的简短入口。

## 准备环境

需要 Node 24 和 pnpm 10。Electron 43 内置的是 Node 24，测试和运行时用同一个
大版本，免得上线才发现用了 24 才有的 API。`.nvmrc` 钉了版本；pnpm 的版本钉在
`package.json` 的 `packageManager` 字段里，`corepack enable` 会读到。

```bash
pnpm install
pnpm rebuild:native   # 对 Electron 的 ABI 重建 node-pty，装完必须跑一次
pnpm build
pnpm dev
```

`pnpm install` 会跳过 `node-pty` 的安装脚本，回落到它的 prebuilds，而那里的
`spawn-helper` 没有执行权限。不跑 `pnpm rebuild:native` 就开终端，会直接报
`posix_spawnp failed`。

## 本地跑起来

应用连一个 OpenAI 兼容网关。开发时自带一个监听在
`http://127.0.0.1:3425/v1`；没有它模型列表是空的、对话跑不起来，但所有界面
仍然能正常渲染。

```bash
export OPENAI_BASE_URL=http://127.0.0.1:3425/v1
export OPENAI_API_KEY=magpie
pnpm dev
```

要用真的提供商，打开 **设置 → 提供商**，选一个预设、粘一个 Key 就行，不需要
环境变量。

## 提交前要跑的检查

```bash
pnpm typecheck     # tsc，整个 workspace
pnpm test          # vitest，约 800 个用例
pnpm lint          # oxlint
```

`pnpm e2e` 会跑一轮真实对话并截图。它需要可用网关、耗时约五分钟，适合在改动
跨模块时跑，不必每次编辑都跑。

### 不跑全套也能验证

多数改动不需要 e2e。这个项目常用的办法是写一个临时的 Electron 脚本，让应用
跑在一个一次性 profile 上：

```js
import { _electron as electron } from "playwright";
const app = await electron.launch({
  args: ["apps/desktop"],
  env: { ...process.env, WANDERPILOT_DATA_DIR: "/tmp/probe", WANDERPILOT_NATIVE: "off" },
});
```

`WANDERPILOT_DATA_DIR` 让这次运行碰不到你的真实配置，
`window.workbenchBridge.invoke(...)` 能调到界面用的同一套 IPC。比 e2e 快十倍
左右，这里的多数修复都是这么验证的。

## 一段话讲清架构

Electron 在主进程里托管 `@earendil-works/pi-coding-agent`。渲染层只是个壳；
所有看得见的界面——对话、文件树、检查器标签、状态栏——都由插件在运行时通过
`wander-plugin://` 协议贡献。`packages/pi-bridge` 包住 agent，
`packages/plugin-host` 负责运行插件并校验它们注册了什么。加一个功能通常是加
一个插件，而不是改壳。

## 加一个插件

参考 `docs/plugin-development-guide.md`。简要版：

1. `plugins/builtin/<name>/plugin.json` 声明贡献点。
2. `main.mjs` 导出 `activate(ctx)`；`ui/*.mjs` 导出 `mount(root, api)`。
3. 跑 `pnpm build:plugins`。清单在启动时只读一次，所以改清单要重启；改
   `main.mjs` 只需 reload。

插件是纯 ESM。UI 模块跑在渲染层，不能 import Node 内置模块。

## 代码约定

- 应用和包用 TypeScript，插件模块用纯 ESM。
- 注释写「为什么」，不写「做了什么」。不明显的取舍、对平台 bug 的绕行、驱动
  某个决定的实测数据，值得写一行；把代码翻译一遍不值得。
- 提交信息用中文约定式，正文讲清「为什么要这么改」。
- 不加新的运行时依赖，除非 PR 里说明理由。这个应用故意保持纯本地：没有后端、
  账号、云同步、容器或虚拟机。

## 开 PR 之前

- `pnpm typecheck`、`pnpm test`、`pnpm lint` 都过。
- 描述写在「行为变成什么样」，而不是「改了哪些文件」。
- 如果改动会影响截图，跑一次 `node scripts/capture-landing.mjs`，
  让 `docs/screenshots/` 保持最新。
- 如果踩到一个花了你时间的坑，把它写进 `docs/traps.md` 的对应小节。那个文件存在
  的意义，就是别让下一个人再付一次学费。

## 授权

贡献按 `LICENSE` 里的 MIT 协议接受。