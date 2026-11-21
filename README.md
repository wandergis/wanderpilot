# WanderPilot

[English](README.md) · [简体中文](README.zh-CN.md) · [Website](https://wandergis.github.io/wanderpilot/)

A desktop workbench for the Pi coding agent. Not a chat window that happens to edit
files — a workspace where the agent reads, runs, and ships, with every step visible
and every surface replaceable.

![WanderPilot](docs/screenshots/01-welcome-en.png)

## Why

Most agent UIs are a transcript with a text box. WanderPilot treats the transcript as
one surface among several: there is a file tree that the agent navigates, a terminal it
drives, a browser it inspects, a diff you review hunk by hunk, and pages that appear
while the answer is still streaming.

Three ideas hold it together:

- **Plugins all the way down.** The activity rail, session list, file inspector, settings
  and themes are all plugins. There are no privileged first-party surfaces to imitate —
  the public API is the one the builtin plugins use.
- **Generative UI.** A model can render HTML or SVG inline, streaming, sandboxed. A
  comparison, a chart, a tiny tool — it appears in the conversation instead of being
  described in prose.
- **Built on Pi, not a fork of it.** WanderPilot drives `@earendil-works/pi-coding-agent`
  through its public SDK. Your existing `~/.pi` and `~/.agents/skills` keep working
  unchanged, read-only.

## Features

- **Generative UI** — HTML/SVG cards that render while the answer streams, sized to fit what they actually draw, and exportable as standalone files
- **Plugins** — UI slots, commands, keybindings, themes, agent tools, providers, skills; install and toggle at runtime without restarting
- **Subagents** — a fleet strip above the composer with task, elapsed time, tokens and child transcripts
- **Plans and steering** — a collapsed plan card driven by todos, plus a floating dock you can steer mid-run
- **Memory** — global and project scopes, captured automatically, injected at send time
- **Change review** — inline diffs, a keyboard-driven review overlay, per-hunk revert
- **Real tools** — a browser with CDP access, multiple PTYs, Git staging and commits
- **Usage** — tokens, cost, throughput and cache hit rate read from Pi's own session files, with no instrumentation
- **Bilingual** — English and Simplified Chinese, switchable live; the reply language is independent of the interface language

Full list in [docs/features.md](docs/features.md). Builtin plugins are documented in
[docs/plugins.md](docs/plugins.md).

## Quick start

Requires **Node 24** and **pnpm 10**. Electron 43 runs Node 24, so the tests and the app
share one runtime instead of drifting apart on API availability. `.nvmrc` pins the Node
version; `package.json` → `packageManager` pins pnpm, which `corepack enable` reads.

```bash
git clone git@github.com:wandergis/wanderpilot.git
cd wanderpilot
pnpm install
pnpm rebuild:native   # node-pty against Electron's ABI — required once
pnpm dev
```

`pnpm dev` launches a copy of the Electron bundle from `.workbench/runtime` with
`CFBundleName = WanderPilot`. macOS takes the application menu title from the running
bundle rather than the menu template, so the menu bar reads **WanderPilot** in development
too and carries **Settings…** (⌘,).

To preview the shipped view without packaging a DMG:

```bash
pnpm dev:hidden   # WANDERPILOT_HIDE_INTERNALS=1 — no builtin plugins, extensions or runtime plumbing
```

### Models

The builtin Models plugin registers an OpenAI-compatible provider named `magpie`. Its
model list is fetched from the gateway's `/models` endpoint at activation, and any model
the gateway exposes can be picked from the composer.

The provider ships a literal local key and URL, so the app works when launched from the
Dock with no shell environment. To point it at a different gateway, set
`WANDERPILOT_GATEWAY_URL` / `WANDERPILOT_GATEWAY_KEY`, or use Settings → Providers.

Other endpoints live in Settings → Providers: pick a preset and the base URL, protocol
and model ids fill in, leaving only the key. Pi's `unknown/unknown` placeholder is
filtered out of the picker and never persisted; if the gateway provider is disabled the
app falls back to the first real model rather than showing `unknown`.

### Environment variables

| Variable | Meaning |
| --- | --- |
| `OPENAI_BASE_URL` | OpenAI-compatible gateway base URL |
| `OPENAI_API_KEY` | Gateway key |
| `WANDERPILOT_DATA_DIR` | App-private data directory (default: Electron `userData/workbench`) |
| `WANDERPILOT_CWD` | Workspace shown to Pi |
| `WANDERPILOT_NATIVE=off` | Skip `~/.pi` / `~/.agents` discovery, for isolated tests |
| `WANDERPILOT_HIDE_INTERNALS=1` | Force the shipped-build view outside a DMG |
| `WANDERPILOT_SHOW_INTERNALS=1` | Keep builtin plugins and extensions visible in a packaged build |
| `WANDERPILOT_GATEWAY_URL` | Override the provider URL used by the Models plugin |
| `WANDERPILOT_GATEWAY_KEY` | Override the gateway key (default `magpie`) |

If Electron's install script is blocked, fetch its binary explicitly:

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
```

`pnpm package` uses the same downloader, so the mirror prefix applies there too.

## Writing a plugin

A manifest is the whole contract:

```json
{
  "id": "example.focus",
  "name": "Focus Studio",
  "version": "0.3.0",
  "main": "main.mjs",
  "contributes": {
    "commands": [{ "id": "focus.start", "title": "Start focus", "keybinding": "Mod+Alt+F" }],
    "ui": [{ "slot": "chat.aside", "entry": "ui/hud.mjs" }]
  }
}
```

`plugins/example-focus/` exercises every contribution class at once — manifest and UI
localization, a settings schema, commands, UI slots, file-tree menus, a theme, a skill and
agent tools. Install it from Customize → Plugins → Registry, or point the Local install
form at that directory.

Plugin UI is an ES module loaded over `wander-plugin://` and mounted with
`mount(root, api)`; the returned function is called on unmount. A broken plugin renders an
inline fallback instead of taking down the workbench.

- [Plugin API reference](docs/plugin-api.md)
- [Plugin development guide](docs/plugin-development-guide.md)
- [UI conventions](docs/ui-conventions.md) — the size ladder every panel shares

## Architecture

```text
Electron main
  WorkbenchCore
    PluginHost  ── discovers plugins, validates manifests, owns state/themes
    PiEngine    ── owns AgentSession, ModelRuntime, DefaultResourceLoader
    IPC         ── bootstrap, sessions, files, themes, plugins, commands, agent

Electron renderer
  App shell     ── titlebar / columns / composer / statusbar / overlay host
  PluginRuntime ── services + event bus exposed to plugin UI
  Slot host     ── imports wander-plugin://<plugin>/<entry>, calls mount(root, api)
```

The renderer loads plugin entries as plain ESM through a privileged protocol with path
containment. Entries that import npm packages declare `build/<name>.mjs` and are bundled
by `scripts/build-plugins.mjs` (esbuild, code splitting) — that is how `@pierre/diffs`
powers change cards and `@pierre/trees` powers the workspace browser.

- [Architecture](docs/architecture.md)
- [Pi integration](docs/pi-integration.md)

## Building a distributable

```bash
pnpm dist                        # .app + DMG under release/
pnpm dist:fast                   # same, skipping obfuscation
DMG_PASSWORD='…' pnpm dist:encrypted   # AES-256 encrypted DMG
```

The pipeline bundles builtin plugins, obfuscates the main / preload / renderer bundles and
every plugin `main.mjs`, then packs with Electron fuses (no `ELECTRON_RUN_AS_NODE`, no
`NODE_OPTIONS`, no `--inspect`, ASAR integrity, asar-only loading).

**The app is unsigned.** Gatekeeper needs a manual Open on first launch. Because Squirrel
compares code signatures, in-app auto-update is not available either — the menu reports a
newer version and opens the download page instead.

- [Distribution and signing](docs/distribution.md)
- [Runtime and bundled tools](docs/runtime.md)

## Development

```bash
pnpm typecheck    # tsc --noEmit
pnpm lint         # oxlint + the panel chrome token check
pnpm test         # vitest — 114 files, 834 tests
pnpm build:plugins
```

`pnpm e2e` drives the real app against a real model and captures screenshots; it takes
about five minutes, so it is for cross-module changes and releases rather than every
edit. See [CONTRIBUTING.md](CONTRIBUTING.md) for the verification ladder and
[AGENTS.md](AGENTS.md) for the constraints an agent must respect in this repository.

## Limitations

- **Electron is pinned to 43.3.0** — 45 terminates on launch under macOS; 43 is the verified version
- **Unsigned** — Gatekeeper needs a manual confirmation on first launch
- **No sandbox for plugins** — plugin code runs in the renderer with full app privileges, so install only what you trust
- **Local only** — no backend, accounts, cloud sync, containers or VMs

## License

[MIT](LICENSE)