# Contributing

[English](CONTRIBUTING.md) · [简体中文](CONTRIBUTING.zh-CN.md)

Thanks for looking. This file covers what you need to build, test and land a
change. Product capabilities live in `README.md`; architectural notes are in
`docs/`, the traps already hit are in `docs/traps.md`, and `AGENTS.md` is the
short entry point for agents.

## Setup

Requires Node 24 and pnpm 10. Electron 43 runs Node 24, so the test run and the
app share one runtime — checking against an older Node would let a 24-only API
pass review and fail at launch. `.nvmrc` pins it; the pnpm version is pinned in
`package.json` → `packageManager`, which `corepack enable` picks up.

```bash
pnpm install
pnpm rebuild:native   # node-pty against Electron's ABI — required once
pnpm build
pnpm dev
```

`pnpm install` skips `node-pty`'s install script and falls back to its
prebuilds, where `spawn-helper` is not executable. Opening the terminal without
`pnpm rebuild:native` fails with `posix_spawnp failed`.

## What runs locally

The app talks to an OpenAI-compatible gateway. A bundled one listens on
`http://127.0.0.1:3425/v1` during development; without it the model list is
empty and turns cannot run, but every UI surface still renders.

```bash
export OPENAI_BASE_URL=http://127.0.0.1:3425/v1
export OPENAI_API_KEY=magpie
pnpm dev
```

For a real provider, open **Settings → Providers**, pick a preset and paste a
key. No environment variable is needed for that path.

## Checks

Run these before opening a pull request:

```bash
pnpm typecheck     # tsc, whole workspace
pnpm test          # vitest, ~800 tests
pnpm lint          # oxlint
```

`pnpm e2e` drives a real agent turn and captures screenshots. It needs a working
gateway, takes about five minutes, and is worth running when a change crosses
module boundaries — not on every edit.

### Verifying a change without the full suite

Most changes need less than e2e. The pattern the project uses is a throwaway
Electron script that boots the app against a temporary profile:

```js
import { _electron as electron } from "playwright";
const app = await electron.launch({
  args: ["apps/desktop"],
  env: { ...process.env, WANDERPILOT_DATA_DIR: "/tmp/probe", WANDERPILOT_NATIVE: "off" },
});
```

`WANDERPILOT_DATA_DIR` keeps the run away from your real profile, and
`window.workbenchBridge.invoke(...)` reaches the same IPC the UI uses. It is
roughly ten times faster than the e2e suite and is how most fixes here were
checked.

## Architecture in one paragraph

Electron hosts `@earendil-works/pi-coding-agent` in the main process. The
renderer is a shell; every visible surface — the conversation, the file tree,
the inspector tabs, the status bar — is contributed by a plugin at runtime over
the `wander-plugin://` protocol. `packages/pi-bridge` wraps the agent, and
`packages/plugin-host` runs plugins and validates what they register. Adding a
feature usually means adding a plugin, not touching the shell.

## Adding a plugin

`docs/plugin-development-guide.md` is the reference. The short version:

1. `plugins/builtin/<name>/plugin.json` declares the contributions.
2. `main.mjs` exports `activate(ctx)`; `ui/*.mjs` exports `mount(root, api)`.
3. Run `pnpm build:plugins` — the manifest is read once at startup, so a
   manifest change needs a restart while `main.mjs` changes only need a reload.

Plugins ship as plain ESM. UI modules run in the renderer and must not import
Node built-ins.

## Code conventions

- TypeScript for the app and packages, plain ESM for plugin modules.
- Comments explain *why*, not what. A non-obvious tradeoff, a workaround for a
  platform bug, or a measurement that drove a decision is worth a line; a
  restatement of the code is not.
- Commit messages follow Conventional Commits and are written in Chinese, with
  a body that explains the reason for the change. The subject is
  `type(scope): 中文描述`:

  ```
  feat(dsh): 让 dsh 主题的调色板进入我们的 token
  fix: 没选过语言时跟随系统
  polish(usage): 图表高度 196→148
  ```

  Scope is optional and comes from the list in `scripts/check-commit-msg.mjs`;
  add one there rather than inventing it inline, or the typo groups nothing
  while looking like it does. `pnpm lint` checks the last 20 subjects, so a
  wrong shape fails before it reaches the log.
- No new runtime dependency without a reason in the pull request. The app is
  local-only on purpose: no backend, accounts, cloud sync, containers or VMs.

## Before you open a pull request

- `pnpm typecheck`, `pnpm test` and `pnpm lint` pass.
- The change is described in terms of behaviour, not files touched.
- If it changes a screenshot-worthy surface, run
  `node scripts/capture-landing.mjs` so `docs/screenshots/` stays current.
- If you hit a trap that cost you time, add it to `docs/traps.md` under the
  matching section. That file exists so the next person does not pay for it twice.

## Licensing

Contributions are accepted under the MIT license in `LICENSE`.