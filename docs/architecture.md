# Architecture

## Process Boundary

```text
┌──────────────────────── Electron main ────────────────────────┐
│ WorkbenchCore                                                 │
│   ├─ PluginHost ── discover / validate / activate / state     │
│   │    └─ ThemeRegistry ── builtin + plugin + Pi themes       │
│   └─ PiEngine ── AgentSession + ModelRuntime + ResourceLoader │
│          └─ bridge extension: tools, providers, skill paths   │
│ IPC + wander-plugin:// protocol                               │
└──────────────────────────────┬────────────────────────────────┘
                               │ contextBridge
┌──────────────────────────────▼────────────────────────────────┐
│ Renderer                                                     │
│   App shell ── titlebar / columns / composer / overlay host   │
│   PluginRuntime ── services + event bus                       │
│   Slot host ── import entry → mount(root, api) → disposer     │
└───────────────────────────────────────────────────────────────┘
```

The app shell owns only layout, theme application, keyboard routing, toasts, overlays, transcript
rendering and the composer. Sessions, files, settings, themes, palette, plugin management and
models are plugins. Disabling those plugins removes their entries instead of leaving dead buttons.

Both side columns are shell-owned resizers (sidebar 200-420 px, inspector 280-680 px), and every
shell affordance that can be triggered from outside the shell is a plugin command: `search.find`
emits a `workbench:find-transcript` UI event that the transcript listens for, exactly like
`session.history` re-focuses the plugin-rendered session search.

The shell also owns responsive folding: below 1120 px the session sidebar folds, below 1040 px the
inspector follows, and each panel only returns after the window is comfortably wider again
(1200 / 1100 px) so dragging across a breakpoint cannot flicker. Automatic folding is kept apart
from the persisted `sidebarCollapsed` / `inspectorVisible` preferences: a manual toggle clears the
automatic flag for that panel, so user intent is never overwritten on the next resize.

## Main Process

`WorkbenchCore` is the composition root:

1. Create an app-private data directory and copy Pi configuration read-only.
2. Initialize `PluginHost` with builtin and installed plugin directories.
3. Initialize `PiEngine` with the plugin host as its contribution source.
4. Forward engine/plugin/theme/file events to the renderer.
5. Debounce snapshots for state reconciliation.

`PluginHost` validates manifests, dynamically imports `main.mjs`, records commands/tools/providers,
loads themes and persists disabled plugins and plugin data. Activation is transactional: errors set
the plugin to `error` and clear its registrations.

`PiEngine` creates a Pi `AgentSession` with `ModelRuntime`, `SettingsManager.inMemory` and
`DefaultResourceLoader`. Native extension/skill/prompt/theme paths are added alongside plugin
skills. Bridge extension factories register plugin tools and providers. Session events are mapped
to a compact UI event model (`assistant-delta`, `tool-start`, etc.) and applied to the transcript.

The bundled harness packages are injected as absolute roots into the same `SettingsManager`
snapshot, so Pi's own package loader owns their extensions and tools; the workbench only keeps
the on/off state in `<data>/agent/harness.json` and renders their tool results through
`plugins/builtin/harness`.

### Dangerous command guardrail

The bridge also registers a Pi `tool_call` hook for the built-in `bash` tool. `classifyDangerousCommand`
matches a deliberately narrow set of destructive patterns (`rm -r`, `chmod 777`, recursive
`chown`, `sudo`, `mkfs`, raw disk writes and `find -delete`). A match appends an `approval` item to
the transcript and waits for the renderer through `workbench:approval:resolve`.

The default access mode is full access: ordinary commands never prompt. A rejection returns
`{ block: true }` to Pi, so the model receives a tool error and can adapt. `allow-session` remembers
the matched rule category for the current Pi session, so later commands in the same class do not
prompt again. The renderer has no approval dialog in headless operation, so the main process denies
after 60 seconds.

### Why the session is rebuilt on contribution changes

Pi's `additionalSkillPaths` are part of resource-loader construction. Installing a plugin that
adds a skill after the session exists would otherwise leave the skill undiscovered. The engine
keeps the `SessionManager` and rebuilds the `AgentSession` from it when tools/providers/skills
change. Conversation history is restored from the manager, and the in-flight case is queued until
`agent_end`.

### File changes and diffs

Diff data is produced in the main process, not reconstructed by the UI. The bridge registers two
public Pi hooks:

- `tool_call` records the pre-edit content for `write` and `edit` (paths are resolved and must stay
  inside the workspace, files above 400 KB are skipped).
- `tool_result` reads the post-edit content, builds a structured line diff, and returns
  `details.workbenchDiff` so Pi persists it on the tool result.

The engine keeps a per-session change map keyed by absolute path. Because the diff lives inside
the persisted tool result, switching sessions or rebuilding the agent session restores the change
list from the transcript instead of losing it. `Revert` writes the snapshot back (or deletes a
created file) through `workbench:files:revert`, and the change entry is dropped.

The diff algorithm trims common prefixes/suffixes and falls back to a replace-all hunk when the
remaining LCS table would exceed 4M cells, so a large rewrite cannot stall the main process.

Rendering is delegated to `@pierre/diffs` inside the `builtin.changes` plugin: the bridge diff is
converted with `parseDiffFromFile` and drawn by `FileDiff`. The data contract stayed unchanged, so
the plugin can be disabled without touching the bridge, and the shell's plain tool card still
works.

### Third-party render surfaces

`@pierre/diffs` and `@pierre/trees` are web components with their own shadow roots. Two rules keep
them consistent with plugin themes:

- The mount target must be the library's custom element. The base stylesheet is adopted by
  `<diffs-container>` / `<file-tree-container>`, so rendering into a plain `div` yields unstyled
  markup.
- Only documented `*-override` variables cross the shadow boundary. The libraries re-declare
  computed values such as `--diffs-bg-addition` and `--trees-bg` on `:host`, which beats values
  inherited from a wrapper.

Both surfaces are bundled by `scripts/build-plugins.mjs`, because plugin UI is served as plain ESM
and cannot resolve npm imports at runtime.

## Renderer

`PluginRuntime` adapts IPC calls into the UI service contract and owns a small typed event bus.
`Slot` finds active UI contributions for a slot, sorts by `order`, imports them through the
privileged protocol, and calls `mount`. Each mount has an isolated wrapper and disposal function.
Errors are caught and rendered as an inline fallback.

Session-owned UI keys its state by `services.sessions.activeId()`. The Explorer swaps artifact
tabs, open previews and browser tabs when the engine reports a new session, keeps the previous
set in memory for instant switching, and persists paths per session through the plugin store.
Git and terminal PTYs stay workspace-scoped: their state describes the repository and running
processes rather than one transcript.

## Plugin Bundling

`plugins/*/ui/*.mjs` is the source of truth. When a manifest declares `build/<name>.mjs`, the
build step bundles the matching `ui/<name>.mjs` with esbuild (`format: esm`, `splitting: true`,
`outExtension: .mjs`). Chunks land in `build/chunks/` and are imported relatively, so the
`wander-plugin://` handler just serves files. The `build/` directory is gitignored and regenerated by
`pnpm dev`, `pnpm build` and `pnpm package`.

The bundler resolves Shiki's `@shikijs/langs/*` and `@shikijs/themes/*` imports to one empty
module. `@pierre/diffs` imports that catalog as a lazy map even when a surface selects the
Highlights backend, so without the stub esbuild emits one chunk per grammar (about 13 MB). Every
workbench surface passes `preferredHighlighter: "highlights"`; the stub keeps the `changes` bundle
near 1.9 MB. A builtin surface that asks for Shiki would render without grammar.

### Conversation blocks

`ChatItem` is applied by `applyUiEvent` in the shell, but rendering is resolved per item.
`resolveChatBlock` walks active plugin `chatBlocks` contributions and matches either the tool name
or a custom block name. A match mounts a plugin module in place of the built-in card; no match,
`status: "error"` or a failed import falls back to the shell's `ToolCard`. That is what makes
`builtin.changes` optional: disabling it restores the plain tool cards without leaving a hole in
the transcript.

Blocks that export `update` are mounted once and patched in place; blocks without it are re-mounted
when their status or streamed output changes. `toolcall_delta` events extend `ChatItem.argsText`
while the model writes tool arguments, which is how `builtin.widgets` paints a widget before the
tool executes. A `standalone` chat block is emitted outside the compact tool-run group, so an
artifact card does not disappear when reasoning and shell steps collapse.

Grouping is turn-aware. Only the last written assistant text of a settled turn is the reply;
the commentary the model writes between tool batches, thinking and tool steps fold into one
execution group, so a finished turn ends as a single collapsed `Ran N steps` row plus the answer.
While the turn is running its text stays outside the group and the footer (duration, token usage)
is withheld, because more calls and another answer may still arrive.

Themes are applied by writing CSS custom properties to `document.documentElement`. The transcript
uses the same tokens for markdown, tool cards, code, borders, status colors and overlays.

### Context attachments

The composer's `@` menu is provider-based, not a hardcoded file picker. `PluginRuntime` imports
every active `contributes.context` entry, asks each provider for matches, and renders them in one
list. A provider returns `{ id, label, detail }` for display and `{ label, text }` when resolved.

The renderer sends only the typed text plus resolved documents. `buildPrompt` in `pi-bridge`
appends one `<workbench-context>` envelope (40k chars per document, 120k total), and
`stripPromptContext` removes it when replaying history and when deriving session titles. That
keeps a single stored user message for both the model and the UI.

The same prompt boundary carries durable memory. `WorkbenchCore` prepends a
`<workbench-memory>` envelope for the enabled global/project scopes, so every turn sees the
latest facts without the renderer reading user files. Its budget and storage format are
documented in `docs/memory.md`.

### Turn queue and interrupt

`PiEngine.prompt` never rejects because a turn is streaming. It appends to a `PromptQueue` and
emits `user-queued`, so the transcript shows a pending card. When `session.prompt` resolves, the
engine drains the queue in order, re-emitting `user` with the same id; the reducer replaces the
pending item instead of appending a duplicate.

`abort()` clears the queue, stops the session, emits `queue-cleared` and a notice with the dropped
count. Queued prompts stay with the conversation that accepted them; switching away leaves the
engine and its queue untouched. The renderer maps `Esc` to `agent:abort` whenever a turn is
running and no overlay is open. A stopped turn usually leaves no assistant text (replay drops
empty messages entirely), so the transcript derives the unfinished turn from its prompt and
renders one compact `Turn interrupted · Retry` row instead of a blank stretch. Retry posts the
same prompt through `agent:prompt`; no separate resume API exists. Provider failures keep their
assistant item, so the inline error card owns their retry and the gap row stays reserved for
silent stops.

### Parallel conversations

`SessionRuntime` keeps one `PiEngine` per conversation, keyed by Pi session id, and only moves the
active pointer on `sessions:select`. Creating a session boots a second engine; switching back
re-uses the existing one, so a streaming turn is never disposed. Background engines keep applying
their own Pi events to their own transcript, but the workbench only forwards `ui` events for the
active engine (`ui` carries a `sessionId` so late events cannot land in the wrong thread). Their
state arrives as `{ type: "engine", background: true }` with an empty transcript, which the
renderer uses to update the sidebar's running dot. Switching sends the full engine state and the
renderer replaces the transcript from it. Stored tool images travel as `{sessionPath, callId,
index}` references instead of base64; the renderer resolves them through
`files:transcript-images` when a card is opened, so a 32 MB conversation does not copy 29 MB of
images on every activation.

Engine boot is split into shared and per-session work. `runtime-pool.ts` hands every engine the same
profile-scoped `ModelRuntime` lease (model catalog, credentials, provider registry) and drops it when
the last engine is disposed; provider unregistration is tracked on the lease so one engine closing
does not hide a plugin provider from the rest. The resource loader, `AgentSession`, queue, tools and
transcript remain per engine, because skills can be disabled per session and Pi swaps the session
inside an engine on `/new` or fork.

Selecting a stored conversation paints before it boots. `PiEngine.initialize` opens the
`SessionManager`, projects its branch through `buildSessionContext()` and
`transcriptFromMessages`, and emits a state with the stored transcript, session id and model.
Packages and extension files are the expensive part of a boot, and Pi clears its extension cache
whenever the cwd changes, so a restored engine loads only a preview resource loader (skills,
prompts, themes) and defers `createSession` until the first prompt. Model choices and thinking
levels come from the stored model plus the shared `ModelRuntime`, while checkpoints are derived
from the opened branch, so the composer remains usable before boot. `prompt` starts and awaits the
boot promise; concurrent prompts queue behind it. The same `disposed` guard drops a session that
finishes booting after its engine was released.

`SessionManager.list` fingerprints the session directory and reuses parsed manifests until a file
is appended or removed, with concurrent requests merged. A switch asks for the same workspace
list several times (active list, project counts, expanded groups), so this removes repeated
parsing of the whole store.

Concurrent writes are compared per turn, not per session lifetime. `WorkbenchCore.runningSince`
records when each engine started its current turn; every `changes` callback filters that engine's
change map to paths touched after that moment and feeds `findConflicts` with all running engines.
Same-folder pairs that share a path emit one `conflict` event, throttled per file/session pair for
five minutes. The sessions plugin turns that into a toast and a project marker; the actual isolation
tool stays the existing worktree command, so the warning never blocks a turn.

Engines are re-keyed when Pi swaps a session inside them (`/new`, fork, delete of the active
session). Background engines are disposed after thirty idle minutes; their transcript is already
on disk, so the next switch re-opens the session file through the same lazy restore path instead
of paying the extension scan on the switch itself. Approvals can only render in a visible
transcript, so a background turn that trips the risky-command guard is denied with a toast instead
of blocking.

Workspace switching is separate from engine lifetime. `adoptWorkspace` repoints the things that
are genuinely shell-scoped (cwd, file tree, Git, terminal, settings, recent list) and emits the
`workspace` event; it never detaches, aborts or disposes an engine. A project switch then reuses
the engine remembered for that folder (or a warm engine in the same cwd) and only boots a new one
when nothing is alive, so jumping between projects with live turns costs a pointer swap instead of
a rebuild. `listSessions` and `listProjectSessions` filter live rows by cwd and report `running`
from `SessionRuntime.runningIds()`, which keeps each project's sidebar honest while turns continue
in the background.

### Plans as one todo card plus a dock

The bundled `@juicesharp/rpiv-todo` package owns the `todo` tool; `builtin.plan` renders it and
does not register a second planner. The todo response carries the full task list under
`details.tasks`, so one collapsed card can report `1/3` even after older calls collapse. The
floating dock subscribes to the `chat` plugin event, which the shell emits with
`{ sessionId, items }`, and reads the newest `todo` call instead of duplicating state in a store.
Delegation follows the same rule: `@tintinweb/pi-subagents` owns `Agent`, and `builtin.delegate`
only contributes its card.

## Data And State

```text
<appData>/
├── agent/           copied Pi models/mcp/auth (read-only source, app-private copy)
├── sessions/        Pi session JSONL files
├── plugins/         installed third-party plugins
├── plugin-state.json disabled ids, plugin data, active theme
└── settings.json    model, terminal, notifications, shortcuts, layout, recent/last workspace, last session
```

`~/.pi` and `~/.agents` are only read. No package install, config mutation or session write targets
those directories.

Startup resolves two pointers before the window renders: the workspace (`WANDERPILOT_CWD`, then
the saved folder, then the packaged default) and the conversation to reopen. The saved session id
is captured *before* the first engine boots because Pi creates a fresh session on boot; when the id
is still listed for the current workspace the workbench boots that engine directly through
`initialSessionId` and disposes the throwaway one. Otherwise it keeps the fresh thread, so a
deleted session or a folder switch degrades quietly.

## Protocol

`wander-plugin://<pluginId>/<relative-path>` is registered as standard, secure, CORS-enabled and
streaming. The handler resolves the plugin root and rejects any path outside it. Responses are
served with correct MIME types and `no-cache`. This avoids exposing arbitrary `file://` paths to
the renderer while keeping plugin UI as ordinary ES modules.

## Failure Behavior

- Plugin manifest error: visible as an `error` plugin, app continues.
- Plugin main error: registrations rolled back, app continues.
- Plugin UI mount error: inline fallback in that slot, app continues.
- Approval prompt unavailable: request times out and the tool call is blocked.
- Missing API key/model: boot still completes with a warning notice.
- Theme error: fallback to the emergency theme or the next valid theme.
