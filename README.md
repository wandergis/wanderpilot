# Pi Workbench

[English](README.md) · [简体中文](README.zh-CN.md)

Pi Workbench is a plugin-first desktop workbench around the Pi coding agent. Electron hosts
`@earendil-works/pi-coding-agent` in the main process; the UI is a four-column conversation
workspace (activity rail, session sidebar, transcript, inspector) whose functional surfaces are
contributed by plugins at runtime.

The first version is intentionally local-only: no backend, accounts, cloud sync, sandbox,
container or VM. It keeps one Pi profile under the app data directory, never writes the user's
`~/.pi` or `~/.agents` (the shared `~/.agents/skills` library is loaded read-only), and never
pushes code to a public host.

![Default theme](docs/evidence/01-default-theme.png)

| 中文界面 + 设置 | English interface |
| --- | --- |
| ![Chinese settings](docs/evidence/i18n-zh-settings.png) | ![English sessions](docs/evidence/i18n-en-sessions.png) |

## Features

Pi Workbench provides a comprehensive set of features for AI-assisted coding. For detailed feature descriptions, see **[docs/features.md](docs/features.md)**.

Key highlights:

- **Internationalization**: English and Simplified Chinese with live switching; reply language independent of interface language
- **Generative UI**: Models can render HTML/SVG widgets inline with streaming support
- **Parallel Sessions**: Multiple conversations running concurrently with background task support
- **Cross-Project Switching**: Fast switching between projects while preserving running engines
- **File Operations**: Inline unified diffs, syntax highlighting, and multi-file change review
- **Integrated Tools**: Built-in browser with DevTools Protocol, terminal with multiple PTYs, Git integration
- **Plugin System**: Full plugin API with UI slots, commands, themes, agent tools, and runtime installation
- **Memory System**: Project-scoped memory with automatic extraction from conversations

## Quick Start

```bash
cd ~/wanderpilot
pnpm install
pnpm rebuild:native   # node-pty against Electron 43 (pnpm package does this too)
pnpm build

export OPENAI_BASE_URL=http://127.0.0.1:3425/v1
export OPENAI_API_KEY=magpie
pnpm dev
```

`pnpm dev` launches a clonefile copy of the Electron bundle from `.workbench/runtime` with
`CFBundleName = Pi Workbench`, because macOS takes the application-menu title from the running
bundle rather than from the menu template. The menu bar therefore reads **Pi Workbench** in
development too, and the app menu carries **Settings…** (⌘,). The packaged app gets the same name
from `Info.plist`.

`pnpm dev:hidden` starts the same dev build with `PI_WORKBENCH_HIDE_INTERNALS=1`, so the shipped
view (no builtin plugins, bundled extensions or runtime plumbing) can be previewed without
packaging a DMG.

The builtin Models plugin registers an OpenAI-compatible provider named `workbench` with
`qoder/dfmodel` as the default model. Any model exposed by the gateway can be selected from the
composer model picker. The provider ships a literal local key (`magpie`) and URL, so the app also
works when launched from the Dock with no shell environment. Pi's `unknown/unknown` placeholder is
filtered out of the picker and never persisted as the preferred model; if the gateway provider is
disabled the app falls back to the first real model instead of showing `unknown`.

Additional endpoints live in Customize → Providers. They are stored in the plugin store under the
app data directory, registered at activation, and removed from the live session when disabled or
deleted.

Useful environment variables:

| Variable | Meaning |
| --- | --- |
| `OPENAI_BASE_URL` | OpenAI-compatible gateway base URL |
| `OPENAI_API_KEY` | Gateway key |
| `PI_WORKBENCH_DATA_DIR` | App-private data directory (default: Electron `userData/workbench`) |
| `PI_WORKBENCH_CWD` | Workspace shown to Pi |
| `PI_WORKBENCH_NATIVE=off` | Skip `~/.pi` / `~/.agents` native discovery for isolated tests |
| `PI_WORKBENCH_HIDE_INTERNALS=1` | Force the shipped-build view (hidden builtin plugins / extensions) outside a DMG |
| `PI_WORKBENCH_SHOW_INTERNALS=1` | Keep builtin plugins and extensions visible in a packaged build |
| `PI_WORKBENCH_GATEWAY_URL` | Override the provider URL used by the Models plugin |
| `PI_WORKBENCH_GATEWAY_KEY` | Override the gateway key used by the Models plugin (default `magpie`) |

If Electron's install script is blocked, download its binary explicitly:

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
```

`pnpm package` uses the same downloader. On a network where `github.com` release assets time
out, prefix it with the mirror too: `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ pnpm package`.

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
  Slot host     ── imports piw-plugin://<plugin>/<entry>, calls mount(root, api)
```

The main process exposes a `piw-plugin://` privileged protocol with path containment. Plugin UI
is loaded as an ES module and mounted into the named slot. Unloading calls the disposer returned
by `mount` and clears the DOM. A broken plugin renders an inline fallback instead of taking down
the workbench.

Because that protocol serves plain ESM, plugin entries that import npm packages declare
`build/<name>.mjs` and are bundled by `scripts/build-plugins.mjs` (esbuild, code splitting). The
two rendering libraries live behind that convention: `@pierre/diffs` for change cards and review,
`@pierre/trees` for the workspace browser.

See [docs/architecture.md](docs/architecture.md) and [docs/pi-integration.md](docs/pi-integration.md).
Full-workspace pages share one visual contract (header, gutters, sections, buttons) in
[docs/ui-conventions.md](docs/ui-conventions.md); new pages reuse
`plugins/builtin/shared/page.mjs` instead of copying header CSS.

## Plugin API

The contract lives in one place: `packages/plugin-api`.

```json
{
  "id": "example.focus",
  "name": "Focus Studio",
  "version": "0.3.0",
  "apiVersion": "1.0",
  "main": "main.mjs",
  "capabilities": ["fs", "agent", "ui"],
  "activationEvents": ["onStartup", "onCommand:focus.start"],
  "contributes": {
    "commands": [{ "id": "focus.start", "title": "Start a focus block", "keybinding": "Mod+Alt+F" }],
    "ui": [{ "id": "focus.hud", "slot": "chat.aside", "entry": "ui/hud.mjs", "order": 10 }],
    "chatBlocks": [{ "id": "focus.diff", "entry": "ui/diff.mjs", "tools": ["write", "edit"] }],
    "context": [{ "id": "files.workspace", "title": "Workspace files", "entry": "ui/context.mjs" }],
    "themes": ["themes/botanical.json"],
    "skills": ["skills"],
    "configuration": {
      "properties": {
        "duration": { "type": "number", "default": 25, "minimum": 1, "maximum": 180 },
        "mode": { "type": "string", "enum": ["light", "deep"], "default": "light" }
      }
    }
  }
}
```

Slots: `titlebar.right`, `sidebar.header`, `sidebar.primary`, `sidebar.bottom`, `chat.header`,
`chat.aside`, `chat.floating`, `composer.actions`, `right.panel`, `statusbar.left`,
`statusbar.right`, `overlay`.

`chatBlocks` entries claim a conversation card either by Pi tool name (`tools`) or by a custom
block name (`block`). Unmatched items fall back to the shell, so a renderer plugin can be removed
at runtime without losing the transcript.

Core capabilities available to plugin main code include commands, notifications, overlays,
plugin-scoped data, sessions, theme cycling, plugin lifecycle, agent prompt/abort, agent tool
registration, model provider registration, plugin-scoped `secrets` (0600 profile file in the main
process, never the OS keychain) and declarative `settings`. UI entries receive the same services
plus file access,
settings, command invocation, plugin store, secret writes, event subscriptions and formatting
helpers.

`activationEvents` accepts `onStartup`, `onCommand:<id>` and `workspaceContains:<path>`. A plugin
with only lazy events starts as `inactive`: its manifest UI, themes and commands stay visible, and
the main module loads on first use. `contributes.configuration` gives the host a schema to render,
validate and scope settings without a bespoke options page.

Extension points beyond the manifest basics:

- `ctx.rpc.handle/invoke/emit/on` and `api.rpc.*` give a plugin its own main↔UI channel;
  `ctx.exports.provide/consume` shares read-only values between plugins. Payloads must be
  structured-clone safe because installed plugins run in a worker.
- `engines.workbench` and `extensionDependencies` declare version ranges and activation order;
  missing, disabled or failing dependencies stop the plugin with a clear `error` status.
- `ctx.ui.pick/input/confirm` and `ctx.ui.clipboard` render host-owned dialogs and clipboard
  access, so a command plugin does not need a panel for one input. `api.ui.openPanel({ entry })`
  mounts a plugin-owned runtime panel when a full surface is needed; `ctx.notify({ actions })`
  attaches command buttons to a toast.
- `contributes.menus` + `when` clauses attach commands to host context menus (the file tree is
  wired today); `contributes.fileViewers` and `contributes.artifactRenderers` let a plugin take
  over previews and artifact rows by extension, MIME or artifact kind, with priority ordering.
- Registry entries carry `minAppVersion`, `apiVersion`, `capabilities`, sha256 `checksums`,
  `signature` and `changelog`. Installs check the version range and hash every declared file
  before copying.

Installed plugins run their main module in an Electron `utilityProcess` with full Node privileges;
builtin plugins stay in-process. A worker crash, exit or unhandled rejection marks that plugin
`error` and drops its contributions without stopping the workbench. UI failures are attributed via
the `piw-plugin://` stack; an installed plugin is disabled after three reports within a minute.

`ctx.log` (debug/info/warn/error), `ctx.output.createChannel()` and `ctx.ui.progress()` feed one
per-plugin ring buffer that Customize → Plugins renders with a Reload action and a log panel;
`ctx.watch()` watches workspace globs and `ctx.services.auth.oauth()` runs a PKCE flow through the
system browser. A failed plugin opens a dedicated error page with its message, stack, folder,
capabilities and live logs. Manifests can localize display strings through `plugin.nls.json` and
`%key%` placeholders.

Full details: [docs/plugin-api.md](docs/plugin-api.md). A step-by-step walkthrough that builds a
plugin from an empty folder lives in [docs/plugin-development-guide.md](docs/plugin-development-guide.md).
The comparison with dsh's Cordis plugins, what the importer covers and where the two systems stop
being compatible are recorded in [docs/plugin-systems.md](docs/plugin-systems.md).

### Builtin plugins

| Plugin | Contribution |
| --- | --- |
| `builtin.rail` | Leftmost activity rail: conversations, search, plus plugins/skills/MCP that each open their settings section |
| `builtin.sessions` | New-session row, project-first conversation tree (click a project to switch, chevron to disclose, cross-project open), create/rename/delete, remove a project from the list without touching disk or transcripts, a cross-project switcher with running/attention markers and fuzzy search, history overlay with rewind/fork, `Mod+N`, `Mod+Shift+H`, `Mod+Shift+O` |
| `builtin.workspace` | `Projects` header: project count and a single add-folder button; project switching lives in the session tree, `workspace.switch` / `workspace.open` / `workspace.worktree` |
| `builtin.files` | Artifact trail, workspace browser (`@` context provider), file preview with wrap, quick open (`Mod+P`), right panel |
| `builtin.git` | Branch tracking, staging, per-file diffs, commits, and recent commits that expand into author, file stats and the patch |
| `builtin.browser` | Sandboxed webview tabs, per-tab CDP tools, DevTools, screenshots |
| `builtin.terminal` | Multiple persistent PTY tabs (xterm.js), new/switch/close, Restart/Clear, font settings |
| `builtin.settings` | Rail footer entry plus an author avatar shortcut + six settings sections: general, appearance, providers (the single provider surface: add/import/adopt native entries/edit/test/enable/remove plus grouped, searchable model catalogs and model rows that jump to their limits), tools, shortcuts, about (credits the author); `Mod+,` |
| `builtin.customize` | Full-window Customize page: plugins, skills, extensions and MCP with counts, search, enable/remove, a Form/JSON MCP editor and install forms, a plugin list whose primary label is the English manifest name with the localized name as a subtitle, a categorized Registry with one-click install and the same enable switch on installed entries, and a plugin error page whose Fix with agent action opens a repair session; `customize.plugins` / `customize.skills` / `customize.extensions` / `customize.mcp` |
| `builtin.themes` | 23 themes (GitHub Light/Dark, Carbon Ember, Paper Ink, Tidepool plus 18 curated Ghostty palettes) and a searchable status-bar theme switcher spanning built-in, plugin and Ghostty catalogs |
| `builtin.palette` | Command palette overlay, `Mod+K` |
| `builtin.search` | Session + workspace full-text search overlay (`Mod+Shift+F`) with project labels and cross-project open, plus in-conversation find (`Mod+F`) |
| `builtin.plugins` | `Manage plugins` command that opens Customize → Plugins; no separate visible surface |
| `builtin.models` | Context meter, reasoning levels and `Compact conversation`; the `workbench` dev gateway provider is registered only from source or when `OPENAI_BASE_URL` / `PI_WORKBENCH_GATEWAY_URL` is set, so packaged installs start provider-free and hand over to onboarding |
| `builtin.providers` | Provider engine behind Settings → Providers (and the first-run guide): four supported protocols, imports grouped by Pi / opencode with per-source switches, copy-on-import with provenance (native entries adopt into an editable copy, and an explicit "Sync from source" refreshes it), auto-fetched model chips with vision/reasoning flags, searchable provider glyphs, `128k`/`1m` token limits with preset chips and per-model overrides, and live re-registration; there is no separate provider page to keep in sync |
| `builtin.onboarding` | First-run three-step provider guide in packaged builds; the primary action opens the provider editor and the first saved provider becomes the default model |
| `builtin.changes` | Inline diffs, status-bar change chip, keyboard-driven review overlay, `Mod+Shift+G` |
| `builtin.plan` | Todo-driven collapsed plan card and the top-right floating plan dock |
| `builtin.delegate` | `Agent` conversation card for the bundled subagents package |
| `builtin.agents` | Subagent fleet strip above the composer (task, elapsed, tokens, tools, child transcript drawer) |
| `builtin.harness` | Bundled Pi packages (Subagents / Ask / Todo / MCP / Processes / Fast search) and compact Ask / Process / Search / MCP cards |
| `builtin.processes` | Always-visible activity strip above the composer for the `process` tool: live list, combined output, start/stop/clear, bound to the active session; same width as the composer, with stdout and stderr sharing one colour so ordinary access logs do not read as errors |
| `builtin.scripts` | Scripts card above the composer: scans `package.json` in the workspace root plus `workspaces` / `pnpm-workspace.yaml` packages, infers pnpm / npm / yarn / bun, and runs a script through the processes strip in that package's folder |
| `builtin.widgets` | `show_widget` agent tool: streamed HTML/SVG cards in a sandboxed iframe, painted-bounds sizing, 760×440 inline preview, maximize, clipboard screenshot and standalone-HTML export |
| `builtin.overview` | Overview environment rail: Session, Changes, Repository, Artifacts, Local servers, Usage |
| `builtin.plugin-dev` | Skill-only plugin that ships the `plugin-development` skill, so the agent can extend the workbench with new plugins (bootstrap development) |

## Example Plugins

`plugins/example-focus` is a third-party-style plugin covering the full current contract:
manifest/UI localization, a settings schema, commands, UI, file-tree menus, themes, skills and
agent contributions:

```text
plugins/example-focus/
├── plugin.json                 # manifest: engines, capabilities, activation, config, contributions
├── plugin.nls.json             # English + zh-CN manifest strings
├── main.mjs                    # commands (ctx.settings + ctx.i18n), focus_note tool, focus-lab provider
├── themes/botanical.json       # custom light theme
├── skills/focus-coach/SKILL.md # Pi skill
└── ui/
    ├── hud.mjs                 # chat.aside slot
    ├── chip.mjs                # statusbar.left slot
    ├── composer.mjs            # composer.actions slot
    ├── locales.mjs             # shared EN / zh-CN dictionaries
    └── shared.mjs
```

Install it from Customize → Plugins → Registry (`Focus Studio`) or point the Local
install form at `plugins/example-focus`. It contributes:

- UI: a focus HUD in `chat.aside`, a status chip and a composer action.
- Commands: `focus.start` (`Mod+Alt+F`) and `focus.reset`.
- Menus: `Start a focus block with this file` (Markdown only) and `Reset focus block` in the
  file tree context menu.
- Theme: Botanical Study.
- Agent: `focus_note` tool, `focus-lab` provider and `focus-coach` skill.
- Settings: `duration` (1–180 minutes), `label` and `notify`, rendered by Customize.
- Localization: manifest placeholders, UI dictionaries, main-module notifications and the
  registry `nls` override all follow the active locale.

## Verification

All functionality has been verified through comprehensive testing. For detailed verification results, test outputs, and screenshots, see **[docs/evidence.md](docs/evidence.md)**.

Summary of test results:

- ✅ `pnpm typecheck` - passed
- ✅ `pnpm lint` - passed (warnings only)
- ✅ `pnpm test` - 104 files, 701 tests passed
- ✅ `pnpm build` - main/preload/renderer built successfully
- ✅ `pnpm package` - unpacked app at `release/mac-arm64/Pi Workbench.app`
- ✅ `pnpm e2e` - `E2E PASS` with 106 verification points
- ✅ `node scripts/smoke-packaged.mjs` - `PACKAGED E2E PASS`, 27/27 builtin plugins verified
- ✅ i18n - zh-CN ↔ en live switching verified
- ✅ Performance - Session switching 16–33 ms (warm), ~80 ms (cold cross-project)

## Distribution

```bash
pnpm dist                                   # .app + DMG under release/
pnpm dist:fast                              # same, skipping obfuscation (local testing)
DMG_PASSWORD='…' pnpm dist:encrypted        # AES-256 encrypted DMG
```

The pipeline bundles the builtin plugins, obfuscates the main / preload / renderer bundles and every
plugin `main.mjs`, then packs with Electron fuses (no `ELECTRON_RUN_AS_NODE`, no `NODE_OPTIONS`, no
`--inspect`, ASAR integrity, asar-only loading). The app is currently unsigned; Gatekeeper needs a
manual Open. The full layer-by-layer explanation, the verified reason V8 bytecode is not viable
here, and the signing / notarization environment variables are in `docs/distribution.md`.
Obfuscation caches by content hash under `.workbench/cache/obfuscate`, so rebuilds only pay for the
files that actually changed; `dist:fast` skips the pass entirely.
How bundled `rg`/`fd`, the login-shell `PATH` merge and the Settings → Runtime probe fit together
is in `docs/runtime.md`.

## Risks And Open Items

- Electron is pinned to `43.3.0`. Electron 45 was downloaded and verified by checksum but was
  terminated by this macOS host at launch (`SIGKILL`); Electron 43 runs correctly. The packaging
  path uses the same pinned version.
- The distributed macOS app is unsigned and not notarized. Gatekeeper may require a manual
  confirmation. This is a local first version, not a public release.
- Plugin code runs in the same renderer with full app privileges by design (no sandbox). Only
  install plugins you trust. Manifest validation protects against path escapes and bad identity,
  not against hostile code.
- The dangerous-command guard is a UX guardrail, not a security boundary. It matches obvious
  command patterns and can be bypassed by obfuscated shell, scripts or tools other than `bash`.
  Unattended sessions deny after a timeout; this is not a replacement for OS isolation.
- Diff snapshots cover `write` and `edit` only, skip files above 400 KB, and are line-based with
  no intra-line highlighting. A rewrite that exceeds the LCS budget renders as a full replacement,
  and reverting a truncated binary/large file is refused rather than guessed.
- Native Pi extensions and MCP servers load by default. The e2e run uses
  `PI_WORKBENCH_NATIVE=off` for deterministic evidence. Settings → Capabilities lists tools,
  skills, MCP servers (name/transport/description only, never commands or env) and native loader
  diagnostics.
- The transcript is not virtualized yet. A scripted 200-turn replay painted in roughly 0.1 s on
  this host, so it is not the present bottleneck, but multi-thousand-turn files are untested.
  Global search uses ordered substring matching (not a ranked/FTS index) over recent session files
  and the workspace. Workspace, session, window bounds, sidebar width, inspector width and the
  active inspector tab are remembered across launches. Reading position is remembered per session
  for the running app (anchored to the message at the viewport top, so it survives rows that grew
  while streaming) but not across a relaunch, and there is no automatic update channel.
  In-conversation find re-walks the rendered transcript on
  every turn update (linear in transcript text) and releases its ranges when the bar closes. The
  change review mounts one `FileDiff` per expanded file rather than a virtualized multi-file
  `CodeView`.
- Image attachments are capped at four files / 8 MB each and rely on the model declaring image
  input; a text-only model will reject the turn. Attachments are not written to the workspace,
  so there is no reusable attachment library yet.
- Approval is intentionally narrow: the app runs with full access and only interrupts obvious
  destructive shell patterns. There is no per-tool policy editor or editable allow-list yet.
- Review comments persist per Pi session and absolute file path in plugin data. Reopening `⌘⇧G`
  restores the threads, but line anchors are not re-based if the agent rewrites the file, so a
  stale thread can point at a shifted range; the captured snippet is still shown to the model.
- The build stubs Shiki's lazy language/theme catalog because every workbench surface pins the
  bundled Highlights backend; `plugins/builtin/changes/build` is about 1.9 MB instead of 13 MB.
  A plugin that explicitly requests the Shiki backend from a builtin bundle would have no
  grammars, so new surfaces must keep `preferredHighlighter: "highlights"`.
- Pi native compatibility is implemented through public SDK APIs only. No Pi source was modified
  or forked, and no `~/.pi` or `~/.agents` file is written.

## Repository Layout

```text
apps/desktop          Electron main, preload and React renderer
build                 App icon source (SVG) plus the generated icns/png used by packaging
packages/plugin-api   Public contracts, manifest validation, theme tokens
packages/plugin-host  Plugin lifecycle, theme registry, contribution registries
packages/pi-bridge    Pi SDK engine, event mapping, native resource discovery
plugins/builtin       Workbench's own feature plugins
plugins/example-focus Third-party example with all contribution classes
scripts               headless Pi, plugin bundling, e2e, packaged smoke, packaging
docs                  architecture, Pi integration, plugin API, evidence
```