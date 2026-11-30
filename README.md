# WanderPilot

[English](README.md) · [简体中文](README.zh-CN.md)

A desktop workbench for the Pi coding agent. Not a chat window that happens to edit
files — a workspace where the agent reads, runs, and ships, with every step visible
and every surface replaceable.

![WanderPilot](docs/screenshots/01-welcome-en.png)

## Why

Most agent UIs are a transcript with a text box bolted on. WanderPilot treats the
transcript as one surface among several: a file tree the agent navigates, a terminal it
drives, a browser it inspects, a diff you review hunk by hunk, and pages that appear
before the answer has finished streaming.

### The shell is almost empty

Not "supports plugins" — the interface **is** plugins. Every panel, the settings page, the
command palette, the status bar. The shell draws a window and gets out of the way.

Turn the activity rail off and its icons disappear, but the settings gear stays, because
it belongs to a different plugin. The column gets emptier, not broken — there is no line
of host code named after the rail that needs unwinding. Anything a builtin plugin claims,
a third-party plugin can claim too: a panel, a chat card, a command, a keybinding, a
theme, an agent tool, a model provider, a skill, an MCP server. Install one while the app
is running and it takes effect; remove it and its contributions are retracted cleanly.

The contract is a package rather than a wiki page: manifest schema, UI slots, i18n
catalogs and theme tokens live in `packages/plugin-api`, and the host imports that same
module to validate what a plugin declares. A plugin written in this workspace is
type-checked against the definition it will be judged by.

![Every surface is a plugin](docs/screenshots/10-plugins.png)

Each row is a plugin you can switch off — the activity rail, the command palette, the
browser, the diff cards. Nothing in the list is special-cased.

### Generative UI without a schema layer

Most "generative UI" means the model fills in a schema. This is the plainer article: the
model writes HTML, and it appears before the model has finished writing it.

- **No schema layer.** A fragment of HTML, CSS and optional JS — not a form the model
  fills in.
- **Streamed mid-argument.** The card renders while the tool call is still arriving, so a
  chart draws itself instead of appearing after a pause.
- **Patched, not re-rendered.** Each new chunk updates the frame in place, so scroll
  position, focus and chart state survive every update.

![A widget the model wrote](docs/screenshots/05-widget.png)

That card is the model's own HTML, sized to what it drew and exportable as a standalone
file.

### It stands on Pi without touching your Pi

WanderPilot drives `@earendil-works/pi-coding-agent` through its public SDK. Your existing
extensions, skills, MCP servers and themes keep working, and nothing rewrites `~/.pi` or
`~/.agents`.

Point it at a machine where you already use Pi and everything you configured is simply
there — no import step, no migration dialog, no second copy to keep in sync.

### Long turns stay legible

Long turns are where assistants usually fall apart: you lose the thread, you cannot
correct course, and you end up reading a summary and hoping.

- **Subagents** get their own context window and session file. Nested delegation is
  depth-capped from the main session, and every child's steps fold into one card.
- **Steering** — type a correction while it runs. The message waits for the current tool
  call to finish rather than aborting the turn and throwing the work away.
- **A visible plan** — the agent keeps its own checklist, collapsed inline and pinned in a
  corner dock, so you can tell how far along it is without asking.

![A turn, unrolled](docs/screenshots/04-conversation.png)

Steps fold into one card with their elapsed time and token cost; the edits show as
diffs; the sidebar keeps the session's real accounting rather than an estimate.

## Features

**Working with the agent**

- **Change review** — inline diffs, a keyboard-driven review overlay, per-hunk revert
- **Subagents** — a fleet strip above the composer with task, elapsed time, tokens and child transcripts
- **Plans and steering** — a collapsed plan card driven by todos, plus a floating dock you can steer mid-run
- **Memory** — global and project scopes, captured automatically, injected at send time

**The tools it drives**

- **Real tools** — a browser with CDP access, multiple PTYs, Git staging and commits
- **Generative UI** — HTML/SVG cards that render while the answer streams, sized to fit what they actually draw, exportable as standalone files

**The workbench itself**

- **Plugins** — UI slots, commands, keybindings, themes, agent tools, providers, skills; install and toggle at runtime without restarting
- **Usage** — tokens, cost, throughput and cache hit rate read from Pi's own session files, with no instrumentation
- **Bilingual** — English and Simplified Chinese, switchable live; the reply language is independent of the interface language

The review overlay runs on Vim keys, takes a comment on any line, and reverts one hunk
rather than the file.

![Change review](docs/screenshots/06-change-review.png)

Full list in [docs/features.md](docs/features.md). Builtin plugins are documented in
[docs/plugins.md](docs/plugins.md).

## Privacy: nothing about you is collected

**This is a hard line, not a setting.**

WanderPilot has no telemetry, no crash reporting, no usage analytics, no device
fingerprinting. The app never sends your data to any server. There are no accounts,
no sign-in, and no network connection is needed to start.

- **Not collected**: usage patterns, crash data, error logs, feature preferences,
  device information
- **Not reported**: there is no backend, no instrumentation, no reporting endpoint
  anywhere in the code
- **Not shared**: conversations, files, secrets and logs stay on this machine.
  Credentials live in the system keychain, and one plugin cannot read another's data
- **Works offline**: network requests only happen when you invoke a model, check for
  updates, or browse the web — and only to addresses you configured

### When something goes wrong

Diagnostics are **written locally only**. You read them, you export them. If you
choose to report a bug, you decide what to send:

Settings → Diagnostics → Copy diagnostics (or export the file), then paste it into
an issue.

We do not take it, and we do not upload it quietly.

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

Every model source is a provider in Settings → Providers: pick a preset and the base URL,
protocol and model ids fill in, leaving only the key. There is no built-in gateway and no
second configuration path — the same save/probe/register code runs for all of them, so
what one environment proves also holds for another.

Pi's `unknown/unknown` placeholder is filtered out of the picker and never persisted; if a
provider is disabled the app falls back to the first real model rather than showing
`unknown`.

### Environment variables

| Variable | Meaning |
| --- | --- |
| `WANDERPILOT_DATA_DIR` | App-private data directory (default: Electron `userData/workbench`) |
| `WANDERPILOT_CWD` | Workspace shown to Pi |
| `WANDERPILOT_NATIVE=off` | Skip `~/.pi` / `~/.agents` discovery, for isolated tests |
| `WANDERPILOT_HIDE_INTERNALS=1` | Force the shipped-build view outside a DMG |
| `WANDERPILOT_SHOW_INTERNALS=1` | Keep builtin plugins and extensions visible in a packaged build |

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

[MIT](LICENSE) — decided now so the terms never have to change later.

The repository is private while the feature set is still moving. MIT is the license it
will carry when it opens, not a claim that it is open today: nothing here is granted
yet. Keeping the choice settled means the day it opens there is no relicensing to
announce, no contributor to re-ask, and no plugin author wondering whether their work
is still usable.

MIT rather than Apache-2.0 because the extra clauses in Apache — the patent grant and
its retaliation term — protect a patent portfolio, and this project has none. What
Apache adds for that, it costs in friction: a `NOTICE` file to carry and changes to
mark. For a project whose whole premise is that a third party can write a plugin
without asking, the shorter license is the better fit.