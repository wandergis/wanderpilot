# Plugin API 1.0

The public contract is `packages/plugin-api`. A plugin is a directory with `plugin.json`, a main
module for host-side contributions, and optional UI entry modules, theme files and skills.

Remaining gaps against mainstream extension models (plugin RPC, menus, registry trust) are
tracked in [plugin-api-gaps.md](plugin-api-gaps.md). For a hands-on walkthrough that starts from
an empty folder, see [plugin-development-guide.md](plugin-development-guide.md).

## Manifest

```json
{
  "id": "example.focus",
  "name": "Focus Studio",
  "version": "0.3.0",
  "apiVersion": "1.0",
  "description": "A focus timer with workbench contributions.",
  "author": "Example",
  "main": "main.mjs",
  "engines": { "workbench": "^1.0" },
  "extensionDependencies": ["example.contracts"],
  "capabilities": ["fs", "agent", "secrets"],
  "activationEvents": ["onStartup", "onCommand:focus.start"],
  "contributes": {
    "commands": [
      { "id": "focus.start", "title": "Start a focus block", "keybinding": "Mod+Alt+F" }
    ],
    "ui": [
      { "id": "focus.hud", "slot": "chat.aside", "title": "Focus HUD", "entry": "ui/hud.mjs", "order": 10 }
    ],
    "chatBlocks": [
      { "id": "focus.diff", "entry": "ui/diff.mjs", "tools": ["write", "edit"] }
    ],
    "context": [
      { "id": "files.workspace", "title": "Workspace files", "entry": "ui/context.mjs" }
    ],
    "menus": [
      {
        "id": "focus.menu.start",
        "command": "focus.start",
        "location": "files.context",
        "title": "Start a focus block here",
        "when": "resourceExt == '.md'",
        "order": 20
      }
    ],
    "mcpServers": [
      {
        "id": "docs",
        "label": "Documentation",
        "transport": "stdio",
        "command": "docs-server",
        "args": ["--stdio"],
        "exposure": "deferred"
      }
    ],
    "themes": ["themes/botanical.json"],
    "skills": ["skills"],
    "configuration": {
      "title": "Focus",
      "properties": {
        "duration": { "type": "number", "default": 25, "minimum": 1, "maximum": 180 },
        "mode": { "type": "string", "enum": ["light", "deep"], "default": "light" },
        "remember": { "type": "boolean", "default": true, "scope": "workspace" }
      }
    }
  }
}
```

Rules enforced by `validateManifest`:

- `id` is lowercase letters/digits/dots/dashes/underscores, 3-64 chars.
- `version` is semver; `apiVersion` is exactly `1.0`.
- `main`, `entry`, theme paths and skill paths are relative paths and cannot escape the plugin
  directory.
- Command, UI and chat block ids are unique inside the plugin; every chat block declares `tools`
  or `block`.
- `capabilities` is a disclosure list (`fs`, `process`, `network`, `secrets`, `clipboard`,
  `agent`, `browser`, `terminal`, `ui`). It is shown in Customize; it does **not** gate runtime
  access.
- `activationEvents` accepts `onStartup`, `onCommand:<id>` and `workspaceContains:<path>`.
  Omit it to start with `["onStartup"]`.
- `engines.workbench` is optional. The host accepts a plain version or `^`, `~`, `>=`, `<=`,
  `>`, `<`, `=` ranges and compares the numeric segments against the running app version; a
  mismatch leaves the plugin in `error` with a "Requires workbench …" message.
- `extensionDependencies` lists plugin ids that must activate first. A missing, disabled or
  failing dependency fails activation with `Missing extension dependency: <id>`; activation is
  depth-first and cycle-safe.
- `configuration.properties` keys are camelCase; `enum` cannot be used with `boolean`, defaults
  must be inside the enum and the min/max range, and `minimum`/`maximum` only apply to numbers.
- `contributes.mcpServers` accepts up to 10 servers. `stdio` needs a bare `command` (no path
  separators, resolved on `PATH`) plus optional `args` / `env`; `http` needs an http(s) `url` plus
  optional `headers`. Mixing the two shapes is a validation error.
- Command ids shared with another active plugin make the later plugin fail activation with an
  `error` status instead of breaking the workbench.

### Manifest localization

A plugin can ship `plugin.nls.json` next to `plugin.json` and use `%key%` placeholders for any
display string:

```json
{
  "name": "%plugin.name%",
  "description": "%plugin.description%",
  "contributes": {
    "commands": [{ "id": "focus.start", "title": "%command.start%" }]
  }
}
```

```json
{
  "en": {
    "plugin.name": "Focus Studio",
    "plugin.description": "A focus timer.",
    "command.start": "Start a focus block"
  },
  "zh-CN": {
    "plugin.name": "专注工作室",
    "plugin.description": "专注计时器。",
    "command.start": "开始专注"
  }
}
```

- Placeholders must occupy the whole string. Supported fields: `name`, `description`,
  `contributes.commands[].title/description`, `contributes.ui[].title`,
  `contributes.context[].title`, `contributes.menus[].title`,
  `contributes.fileViewers[].title`, `contributes.artifactRenderers[].title`, and
  `contributes.configuration` titles/descriptions (including each property).
- Resolution order is active locale → `en` → bare key. A missing key never leaks `%…%`.
- The host resolves with the same locale the renderer uses. Changing the language in Settings
  re-localizes every manifest and re-emits the plugin list; no restart is needed.
- The main module reads the same resolution through `ctx.i18n`: `ctx.i18n.locale` is the live
  locale, and `ctx.i18n.scope({ en, "zh-CN" })` returns a translator with the UI order below.
  `ctx.i18n.locale` is a getter, so it stays current after a language switch. Installed plugins
  get the same object inside their utility worker; the host pushes the new locale and localized
  manifest without reloading the plugin.
- Bundled manifests derive contribution keys from ids: commands use `%cmd.<id>%`, UI slots use
  `%ui.<id>%`, context providers use `%ctx.<id>%`, and descriptions append `.desc`
  (`%cmd.<id>.desc%`). Keep ids untranslated so keybinding records and command invocations stay
  stable across locales.
- `PluginSnapshot.name` stays localized. When the English name differs, the snapshot also carries
  `nameEnglish`, so list UIs can show the English manifest name as the primary label and the
  localized name as a subtitle.
- Ids, paths, `when` clauses and activation events are never rewritten.

### Activation

Plugins with only lazy events stay `status: "inactive"` after startup. Their manifest-declared UI,
themes and skills are still available, and commands remain in the palette; invoking the command
loads the main module first. `workspaceContains:<path>` is evaluated against the active workspace
at startup and whenever the workspace changes.

Tools and providers are registered at activation time, so a plugin that contributes them must
include `onStartup` in its activation events. There is no declarative tool manifest to fire an
`onAgentTool` event yet.

## Registry

`plugins/registry.json` ships a browsable catalog. Each entry is validated on read; invalid or
duplicate entries are dropped and reported as notes instead of failing the page.

```json
{
  "version": 1,
  "plugins": [
    {
      "id": "example.focus",
      "name": "Focus Studio",
      "description": "A focus timer with a custom theme, slots, commands and agent tools.",
      "category": "Productivity",
      "version": "0.3.0",
      "minAppVersion": ">=0.1.0",
      "apiVersion": "1.0",
      "capabilities": ["fs", "agent", "ui"],
      "checksums": { "plugin.json": "<sha256>", "main.mjs": "<sha256>" },
      "changelog": "Adds manifest/UI localization and a settings schema.",
      "nls": {
        "zh-CN": {
          "name": "专注工作室",
          "description": "专注计时器示例。",
          "category": "效率",
          "changelog": "新增专注计时器与主题。"
        }
      },
      "path": "plugins/example-focus"
    }
  ]
}
```

- `id` matches `^[a-z0-9][a-z0-9._-]*$`; duplicates keep the first entry.
- `path` is relative, cannot start with `/` and cannot contain `..`.
- `minAppVersion` uses the same range syntax as `engines.workbench`; `apiVersion` must match the
  running plugin API. Both are checked before the folder is copied.
- `checksums` maps relative file paths to lowercase sha256 hex digests. Every declared file is
  hashed before install; a mismatch or a path escaping the plugin folder aborts the copy.
- `capabilities` is disclosure only (it reuses the manifest capability names) and `changelog`,
  `signature` are metadata for the catalog surface. Signatures are recorded but not verified yet.
- `nls` holds locale overrides for `name`, `description`, `category` and `changelog`; ids, paths
  and versions are never localized. Only `en` and `zh-CN` are accepted today, and unknown locales
  or fields are dropped with catalog notes. The market keeps the registry's English name as the
  primary label and renders the override as its subtitle, matching the installed plugin list.
- `services.catalog.list()` returns `CatalogEntry[]` (`id`, `name`, `description`, `category`,
  `version`, `installed`, plus the trust fields above); `services.catalog.install(id)` copies the
  entry into the workspace plugin folder and returns the refreshed plugin list.
- The source is a local JSON file today. A remote registry can replace that file later without
  changing the shell or plugin contract.

## Slots

| Slot | Placement |
| --- | --- |
| `titlebar.right` | top bar, right side |
| `app.rail.top` | leftmost activity rail, top cluster |
| `app.rail.bottom` | leftmost activity rail, pinned to the bottom |
| `sidebar.header` | above the session list |
| `sidebar.primary` | main sidebar column |
| `sidebar.bottom` | below the session list |
| `chat.header` | conversation header, right side |
| `chat.aside` | narrow column right of the transcript |
| `chat.floating` | sections inside the floating overview dock (top-right of the transcript) |
| `chat.activity` | fixed strip above the composer for live background activity (processes, watches) |
| `composer.actions` | composer toolbar |
| `right.panel` | full inspector column |
| `statusbar.left` | left status bar |
| `statusbar.right` | right status bar |
| `overlay` | app-level surface below the titlebar; contribution id is the overlay id. Settings, Customize, Providers and Memory render as full pages; palette, search, history and review keep a compact dialog footprint. |

Contributions are ordered by `order` then discovery order. UI entries are imported from
`wander-plugin://<pluginId>/<entry>`.

## Menus

`contributes.menus` adds commands to host-owned context menus without shipping a panel:

```json
{
  "id": "focus.menu.open",
  "command": "focus.start",
  "location": "files.context",
  "title": "Start a focus block",
  "when": "resourceExt == '.md' && resourceKind == 'file'",
  "group": "z.focus",
  "order": 30
}
```

- Locations: `files.context` (file tree right-click), `chat.message`, `chat.tool`,
  `editor.title`. `command` must exist in the same plugin's `contributes.commands`;
  `title` defaults to the command title.
- `when` is a VS Code-compatible subset: bare keys, `!`, `&&`, `||`, parentheses,
  `==` / `!=` / `>=` / `<=` / `>` / `<` on strings or numbers, and `=~ /regex/flags`.
  Invalid clauses fail manifest validation.
- Context keys provided by the shell: `resourcePath`, `resourceName`, `resourceExt`,
  `resourceKind` for file menus; `chatRole`, `toolName` for chat menus. Unknown keys are
  falsy, so a missing context never throws.
- Plugin UI reads the resolved list with `api.menus.list(location, context)` and invokes
  `api.services.commands.invoke(entry.command)`. The host filters disabled/error plugins.

## File Viewers

```json
{
  "fileViewers": [
    {
      "id": "focus.viewer.geojson",
      "title": "GeoJSON",
      "extensions": [".geojson"],
      "mimeTypes": ["application/geo+json"],
      "priority": 80,
      "entry": "ui/geojson.mjs"
    }
  ]
}
```

- A viewer must declare `extensions` or `mimeTypes`; higher `priority` wins when several match.
- The file panel asks `api.fileViewers.match(path)` before its built-in preview and mounts the
  winner with `api.fileViewers.mount(root, viewer, { path, name, record })`.
- The entry must export `mount(root, api, context)` and may return a cleanup function. It gets the
  normal plugin UI API, so it can read the file through `api.services.files.read(path)`.
- Viewers are UI-only: opening a matching file imports the entry without activating the
  plugin's main module, so a viewer can ship in a lazy plugin.

### Artifact renderers

```json
{
  "artifactRenderers": [
    {
      "id": "focus.artifact.data",
      "title": "Tabular preview",
      "kinds": ["data"],
      "extensions": [".csv"],
      "priority": 90,
      "entry": "ui/artifact.mjs"
    }
  ]
}
```

- A renderer declares `kinds` (`image` / `document` / `web` / `data` / `code` / `other`) or
  `extensions`; higher `priority` wins.
- The artifact list asks `api.artifactRenderers.match(entry)` and mounts the winner with
  `api.artifactRenderers.mount(root, renderer, { entry })`. The entry exports
  `mount(root, api, context)` and may return a cleanup function, which runs whenever the list
  re-renders.
- A matching renderer replaces the whole row body; it can call `api.services.files.open(path)` /
  `reveal(path)` itself. Non-matching rows keep the built-in actions.

### Runtime panels

```js
const close = api.ui.openPanel({
  id: "focus.panel",
  title: "Focus details",
  entry: "./panel.mjs",
  width: 520,
});
close();
```

- `api.ui.openPanel({ id, entry, title?, width? })` mounts a plugin-relative module in a host
  overlay on top of the shell and returns a disposer; `api.ui.closePanel(id)` is equivalent.
- The entry exports `mount(root, api)`; it receives the same UI API as a manifest slot.
- Only the latest panel is shown; opening another replaces it. Clicking outside, pressing
  `Escape`, disabling the plugin or losing its snapshot closes the panel.
- `entry` must stay inside the plugin folder (`..` and absolute paths are rejected).

## Chat Blocks

The transcript is extensible. The shell renders user messages, assistant messages, notices and
approval cards itself. Tool cards and custom blocks can be claimed by a plugin renderer:

```json
{
  "chatBlocks": [
    { "id": "changes.tool-diff", "entry": "ui/diff.mjs", "order": 10, "tools": ["write", "edit"] },
    { "id": "plan.block", "entry": "ui/plan.mjs", "block": "plan" },
    {
      "id": "widget.card",
      "entry": "ui/widget.mjs",
      "tools": ["show_widget"],
      "standalone": true,
      "streamArgs": true
    }
  ]
}
```

- `tools` replaces the card for those Pi tool names.
- `block` renders a `ChatItem` of `kind: "block"` whose `block` name matches.
- `standalone: true` keeps the card outside the transcript's collapsed tool-run group, so artifacts
  stay visible while reasoning and shell steps collapse around them.
- `streamArgs: true` forwards raw argument deltas as `argsText`. It is opt-in because large payloads
  cross IPC twice. `write`/`edit` opt in on purpose: Pi writes atomically, so the growing path and
  line count are the only progress signal available without patching Pi.
- Lower `order` wins; plugin id breaks ties.
- Disabled, uninstalled or failed plugins stop matching, and the shell falls back to its own card.

The entry module exports `mount(root, context)` and may return a disposer. A module that also
exports `update(root, context)` is mounted once and then updated in place:

```js
export function mount(root, { item, api }) {
  const line = document.createElement("div");
  line.textContent = item.name;
  root.append(line);
  return () => root.replaceChildren();
}

export function update(root, { item }) {
  root.firstElementChild.textContent = item.output;
}
```

`context.item` is the full `ChatItem` (tool name, args, `argsText`, status, `details`, output).
`argsText` is the raw tool-argument JSON while the model is still writing it; a streaming
renderer can read the partial value instead of waiting for execution. Without an `update` export
the host re-mounts the block whenever `status` or the streamed `output` changes, which keeps older
blocks working unchanged. `context.api` is the same UI API a slot receives, so a block can read
files, open the inspector, call commands or use `services.changes`.

Tool items also carry `images: PromptImage[]` when the tool result contains image blocks (`read`
on a PNG, for example). Each entry is `{ data, mimeType, name? }` with base64 data, so a custom
card can preview the picture and still fall back to `artifactPath` for opening the file.

User items carry `text` plus an optional `images` array of `{ data, mimeType, name? }` base64
blocks, so a custom turn renderer can show attachments without reaching into Pi internals.
`steer: true` marks a message delivered into the running turn (the composer sends it with
`⌘↵`); `pending: true` marks a prompt still waiting in the queue, and the two never combine.
`files` is a `TurnFileSummary[]` (`relativePath`, `status`, `additions`, `deletions`) describing
the turn's net file changes; `filesUndone` flips once the shell restores them. Custom turn
renderers can use this to offer their own undo affordance through `agent:restoreTurn`.

## Context Providers

`contributes.context` adds sources to the composer's `@` menu. Each entry is a renderer module
that exports `createProvider(api)`; the api is the same one UI slots receive, so a provider can
read workspace files or any other service it owns.

```js
export function createProvider(api) {
  return {
    // Return up to a handful of matches; `detail` is the secondary line.
    async search(query) {
      return [{ id: "src/app.ts", label: "app.ts", detail: "src/app.ts", kind: "file" }];
    },
    // Resolve an id to the text the model should receive.
    async resolve(id) {
      const file = await api.services.files.read(id);
      return { label: file.relativePath, text: file.content ?? "" };
    },
  };
}
```

- Providers are ordered by `order`, then discovery order. A provider that throws is logged and
  skipped; the rest of the menu still works.
- `kind: "file"` tells the composer the id is a workspace path, so the menu row and the chip draw
  the same file-type icon the Explorer tree uses. Omit it for other kinds of context.
- Multi-file selection is allowed; every pick becomes a chip in the composer and can be removed
  before sending.
- At send time the main process appends one `<workbench-context>` envelope with `<document
  label="…">` blocks (40k chars per document, 120k total). The renderer only sees the typed text:
  replayed transcripts and session titles strip the envelope, so history stays readable.
- `builtin.files` contributes the default `files.workspace` provider. Disable that plugin and the
  `@` menu simply has no workspace source, which keeps the capability replaceable.

## Main Module

```js
export function activate(ctx) {
  ctx.commands.handle("focus.start", async () => {
    await ctx.setData({ startedAt: Date.now() });
    ctx.notify("Focus block started", "success");
    return { refresh: true };
  });

  ctx.agent.registerTool({ name, label, description, parameters, execute });
  ctx.agent.registerProvider({ id, baseUrl, api, models });

  return () => {
    // optional cleanup
  };
}

export function deactivate() {}
```

`ctx` exposes:

- `plugin`, `dir`, `cwd`, `data`, `setData`, `log`, `notify`.
- `i18n.locale` and `i18n.scope(messages)` for plugin-owned strings in commands, notifications
  and other main-process output. The order matches the UI translator: active locale → plugin
  English → core catalog → key.
- `log` is a four-level logger: `ctx.log(msg, detail?)` is `info`, and `ctx.log.debug/warn/error`
  take the same arguments. Entries land in a 500-line per-plugin ring buffer that Customize can
  show without the plugin implementing a console page.
- `output.createChannel(name)` returns a channel with `append(text)`, `appendLine(text)`,
  `clear()`, `show()` (opens Customize → Plugins) and `dispose()`. Channel entries are stored in
  the same ring buffer, prefixed with `[name]`; `output.log(level, message, detail?)`,
  `output.entries()` and `output.clear()` operate on the whole plugin buffer.
- `ui.progress({ title, message?, cancellable? }, task)` shows a host progress card and gives the
  task a `{ report(message, percent?), signal }` context. `signal` aborts when the user clicks
  Cancel in the card; the card closes automatically when the task settles. Installed plugins get
  the same primitive from their worker.
- `watch(patterns, listener)` subscribes to the current workspace with `fs.watch` and simple glob
  patterns (`**`, `*`, `?`; a bare path matches any depth). `listener` receives
  `{ event: "change" | "rename", path }` with a workspace-relative path. The returned disposer is
  called automatically on deactivate and when the workspace switches.
- `store.get()` / `store.set(value)` awaitable access to the persisted plugin store. Unlike the
  activation-time `data` snapshot, `get()` sees writes made later by the plugin UI.
- `secrets.get(key)` / `set(key, value)` / `delete(key)` / `keys()` for plugin-scoped credentials.
  Values stay in the main process in a `0600` profile file; the app never touches the OS keychain.
  A renderer UI can only call `has`, `set`, `delete` and `keys`; plaintext never returns to the
  renderer.
- `settings.get()` / `settings.set(patch)` for values declared in `contributes.configuration`.
  The host merges schema defaults, global values and per-workspace overrides, and rejects unknown
  keys, wrong types, enum misses and out-of-range numbers.
- `commands.handle(id, handler)`; handler receives `{ args }`.
- A command may return `{ data }` besides the overlay/refresh flags. `commands.invoke` passes that
  payload back to the caller, which lets a UI panel ask its main module for a result (a probe,
  a computed list) without a second IPC channel.
- `agent.registerTool(tool)` with JSON-schema parameters and an async `execute`. The runtime
  context carries `cwd`, `signal`, `pluginId` and an optional `onUpdate(text)`, which streams a
  progress line into the tool card while the call is still running.
- `agent.registerProvider(provider)` registering a Pi OpenAI-compatible provider. Re-registering
  the same id replaces that provider instead of appending a duplicate.
- `agent.unregisterProvider(id)` removing a provider this plugin registered earlier.
- `agent.refreshProviders()` re-syncing the plugin's provider contributions into the live Pi
  session. Call it after a batch of register/unregister calls; the host rebuilds the Pi session
  when idle and queues the rebuild while a turn is streaming.
- `tools.intercept(middleware)` for the composable tool chain described below. It returns a
  disposer and covers built-in, plugin, MCP and codemode calls.
- `ui.showOverlay(id)`, `ui.closeOverlay()`, `ui.emit(name, payload)` for app-level events.
- `services.workspace` (`state()` → `{ cwd, home, recent }`, `snapshot()` →
  `{ cwd, projects, sessions }` from one generation for tree views that must not mix
  folders, `switch(path)`, `pick()`,
  `projects()` → recent folders with `{ path, name, sessions, latest, active }`,
  `sessions(path)` → that folder's `SessionSummary[]`, `openSession(path, id)` switching first
  when needed, `newSession(path)` switching first and returning the new session id,
  `worktree(name?)` → `{ path, branch }` creating a linked git worktree under the app profile
  and switching into it, `worktrees()` → `{ path, branch, detached, main, head, locked, prunable,
  dirty, current }[]` for every checkout of the current repository, with `removeWorktree(path,
  force?)` removing a linked checkout and returning the remaining list),
  `services.files` (read/list/tree, open, recent, artifacts/thumbnail, revert, rename, remove, reveal),
  `services.search` (`query(text)` → `{ sessions, files }` hits with title, snippet and line),
  `services.memory` (`list()` → the current workspace snapshot
  `{ global, project, projectPath, injection, autoCapture }`, `projects()` → every sidebar
  project grouped as `{ path, name, entries, current }`, `instructions()` → the global and
  project `AGENTS.md` paths with an `exists` flag, `createInstruction(scope)` → creates a missing
  `AGENTS.md` for `global` or `project` and returns the refreshed list, `add(input, projectPath?)`,
  `update(scope, id, { text?, title?, category? }, projectPath?)`, `remove(scope, id, projectPath?)`,
  `clear(scope, projectPath?)`, `setEnabled(scope, enabled)`, `setAutoCapture(enabled)`; all
  mutations return the refreshed current-workspace snapshot, and `projectPath` is rejected unless
  it is the current or a recent sidebar workspace. Entries may carry `title`, `category` and
  `source` (`manual` / `auto` / `tool`). Facts live in `<data>/memory/global.md` and
  `<data>/memory/projects/<folder>-<hash>.md` and are injected into every turn as a
  `<workbench-memory>` envelope — see `docs/memory.md`),
  `services.git`, `services.terminal`, `services.browser`, `services.sessions`
  (`activeId()` resolves the current Pi session even before it is flushed to disk, so
  session-owned panels can key their state without guessing),
  `services.agent`, `services.automations`, `services.themes`, `services.plugins`,
  `services.catalog`, `services.harness`, `services.processes`, `services.scripts`.

`services.git` covers the repository of the current workspace: `status()`, `diff(path, staged)`,
`stage(paths)`, `unstage(paths)`, `commit(message)`, `log(limit)`, `commitDetail(ref)`, `init()`,
plus `branches()` for local branch names, `worktrees()` → `{ path, branch, detached, main, head,
locked, prunable, dirty, current }[]` where `dirty` also counts untracked files, `addWorktree({
name?, branch? })` creating either a fresh `worktree/<slug>` branch or checking out an existing
local branch in a new folder, `removeWorktree(path, force?)` and `pruneWorktrees()`. Submodules use
`submodules()` → `{ path, url, branch, sha, shortSha, depth, parent, nested, initialized, modified,
conflict, dirty }[]`; `depth`/`parent`/`nested` describe the recursive tree flattened by
`submodule status --recursive`. `updateSubmodules(paths?)` runs `update --init --recursive` for the
given paths or all of them, while `updateSubmodulesRemote(paths?)` runs
`update --remote --init --recursive`: it checks out each submodule's remote branch tip, moves the
recorded gitlink in the working tree and leaves that move as a superproject change to review.
`addSubmodule({ url, path?, branch? })` and `syncSubmodules()` round out the set. Adding,
initializing or moving a submodule can hit the network and therefore runs with a longer timeout.

`services.harness` exposes the bundled Pi ecosystem packages and user installs:
`list()` returns `{ packages, liveTools }`, where each package carries `id`, `name`, `title`,
`description`, `version`, `tools`, `skills`, `path`, `available`, `enabled`, `kind`
(`bundled` / `npm` / `local`), `source` and `removable`; `setEnabled(id, enabled)` persists the
choice in `<data>/agent/harness.json`, rebuilds every idle engine so the package's extensions are
re-loaded, and returns the refreshed snapshot. `install(source)` accepts `npm:`, `git:`, an
absolute/relative folder or a bare npm name, installs through `DefaultPackageManager` into the app
profile, and records it in `<data>/agent/packages.json`; `remove(id)` uninstalls npm packages and
drops the record. Disabling a package removes its tools and skills without touching `~/.pi`.
`liveTools` is the subset of package tool names currently active in the session.

`services.agent.providerImports(sources?)` is the explicit import surface for
provider configs that live in other local tools. Pass `["pi"]`, `["opencode"]`
or omit the argument to scan every source; the result is
`{ candidates, files, errors, sources }`, where `sources` reports each known
importer as `{ id, files, found, candidates, scanned }` so a UI can offer
per-source switches. Each candidate carries `source`, `path`, `id`, `name`,
`api`, `baseUrl`, `apiKey`, `enabled` and `models`.

The `pi` source reads the app profile and `~/.pi/agent/models.json` plus the
sibling `auth.json`. The `opencode` source reads every `opencode.json(c)` from
`~/.config/opencode`, the project tree (farthest ancestor to the closest
directory, then every `.opencode` directory) and the system directory, in
opencode's own precedence order; a project file overrides the global file and
`.opencode` overrides direct configs. Both the current plural `providers`
schema (`env`, `package`, `canonical`, `settings.baseURL`, `capabilities`,
`limit`) and the legacy singular `provider` / `npm` / `options` form are
accepted. `{env:NAME}` and `{file:path}` placeholders are resolved, API keys
fall back from `apiKey` to the first non-empty `env` entry and then to
`auth.json`, and providers listed in `disabled_providers` or marked
`disabled: true` are skipped.

Scanning never writes to the source files and never registers anything: the
caller decides which sources and candidates to copy into its own provider
store. Reading happens only when a plugin calls this method, so app startup
does not touch other tools' configs.

`services.processes` bridges the `@aliou/pi-processes` in-process event bus to the active session:
`list()` returns live/finished process summaries, `output(id, tailLines?)` returns combined
stdout/stderr lines, `start(name, command, cwd?)` and `kill(id)` return `{ ok, error?, id? }`, and
`clear()` drops finished entries. Calls resolve with an "unavailable" error (or empty list) when
the Processes package is disabled, so panels never hang.

`services.scripts.list()` returns the runnable `package.json` scripts for the active workspace:
the root package plus packages matched by `workspaces` (package.json) or the `dir/*` patterns in
`pnpm-workspace.yaml`, skipping `node_modules`, `dist`, `out`, `build` and hidden folders. Each
entry is `{ dir, relativeDir, name, manager, scripts: [{ name, command }] }`, where `dir` is the
absolute package folder to pass as the `cwd` of `services.processes.start`, and `manager`
(`pnpm` / `npm` / `yarn` / `bun`) comes from `packageManager` or the lockfile. The contract only
describes the package; starting a script is still an ordinary `processes.start` call, so the
Processes strip keeps owning output, stop and cleanup (see `builtin.scripts`).

`services.agent.delegate({ task, context, signal? }, onUpdate?)` starts a child Pi session with
its own conversation and context window. It shares the workspace, the active model provider and
the resolved skills, returns `{ text, sessionId, steps }`, and deliberately receives no plugin
tools — a delegated task cannot re-delegate. Tool steps are reported through `onUpdate` so a
plugin can render a compact delegated-task card (see `builtin.delegate`).

`services.agent.subagents()` returns the live `SubagentRun[]` fleet assembled from the public
`subagents:*` event-bus channels: `id`, `type`, `description`, `status`, `startedAt`,
`durationMs`, `tokens`, `toolUses`, `model`, `thinking`, `depth` and the final `result`/`error`.
The same array rides on every `agent`/`status` engine snapshot, so a `chat.activity` strip can
repaint without polling (see `builtin.agents`). Rows are reduced field by field; unknown payload
fields are ignored, and terminal rows are pruned after five minutes.

`services.agent.subagentChat(id)` reads the JSONL transcript pi-subagents streams for that agent
and rebuilds it as `ChatItem[]`: user prompts, assistant messages (thinking attached), tool calls
paired with their results. `builtin.agents` hands that array to `ui.openTranscript`, a host drawer
that renders the child with the exact message/markdown/thinking/tool-run UI of the main
conversation. The path is taken from the `Agent` tool's own `Output file:` line and must name
`<agent-id>.output` inside the OS temp directory — a stale or foreign path yields an empty array.

`services.agent.complete({ model?, system?, messages, maxTokens?, temperature? })` is a
one-shot completion against a model the user already configured: it returns
`{ text, model: { provider, id }, usage: { input, output }, stopReason, truncated }` and nothing
else. It is not a turn — no tools, no transcript, no thinking, no streaming, and the exchange never
enters the session. `model` defaults to the session's active model; `maxTokens` defaults to 512 and
clamps to 4096; `temperature` clamps to 0–2.

The host bounds it because it spends the user's provider quota: 16 messages, 8 000 characters each,
24 000 characters in total, 8 000 for `system`, a 60-second timeout and **8 calls per plugin per
minute**. Exceeding the call budget throws instead of queuing, so a panel that summarises on every
keystroke has to debounce. It also throws `the Pi engine is still booting` when the engine has not
finished starting, which a plugin activating with `onStartup` hits on its first call: retry rather
than fail the panel. Use it for the small things a whole turn is too heavy for — a title, a
one-paragraph summary, a yes/no classification — and `services.agent.delegate` when the job needs
tools or the workspace.

`services.automations` is the unattended counterpart:
`list()`, `create({ name, prompt, schedule, enabled? })`,
`update(id, patch)`, `remove(id)` and `runNow(id)` all return the refreshed
`Automation[]`. A schedule is `{ kind: "minutes", every }`,
`{ kind: "daily", time: "HH:mm" }` or `{ kind: "weekdays", time: "HH:mm" }`; times use the
local clock. Each record also carries `workspace`, `nextRunAt`, `runs`, `lastRunAt`,
`lastStatus` and `lastText`. Runs execute through the same child-session path as
`delegate`, so an automation produces a normal conversation in the sidebar without touching
the open transcript. Tasks are scoped to the workspace that created them and only fire while
that folder is open; a foreground turn defers the queue rather than interleaving. The
`builtin.automations` plugin is the reference UI (interval/daily/weekdays, pause, run-now,
inline last result).

### RPC, exports and host dialogs

Plugins can grow their own main↔UI channels without waiting for a core API:

```js
// main.mjs
export function activate(ctx) {
  ctx.rpc.handle("probe.run", async (payload) => ({ ok: true, payload }));
  ctx.rpc.on("probe.changed", (next) => ctx.log("changed", next));
  ctx.exports.provide("probe.value", { version: 2 });
}

// ui/panel.mjs
export function mount(api) {
  const result = await api.rpc.invoke("probe.run", { input: 1 });
  const other = await api.rpc.invokePlugin("other.plugin", "help", null);
  const value = api.services.exports.consume("other.plugin", "shared.value");
  const off = api.rpc.on("probe.changed", (next) => render(next));
  return off;
}
```

- `ctx.rpc.handle(channel, handler)` / `ctx.rpc.invoke(pluginId, channel, payload)` /
  `ctx.rpc.emit(event, payload)` / `ctx.rpc.on(event, listener)`. `api.rpc.invoke` targets the
  calling plugin; `api.rpc.invokePlugin` targets another plugin and activates it lazily.
- Payloads and results must be structured-clone safe: installed plugins run in a
  `utilityProcess`, so functions and class instances cannot cross the boundary.
- `ctx.exports.provide(id, value)` and `ctx.exports.consume(pluginId, id)` (UI:
  `api.services.exports.consume(pluginId, id)`). Values are withheld for disabled plugins and
  cleared on deactivate/crash. Exports are plain values, not live proxies.
- `ctx.ui.pick(items, { title, placeholder })`, `ctx.ui.input({ title, message, placeholder,
  value, password })`, `ctx.ui.confirm({ title, message, confirmLabel, cancelLabel })` and
  `ctx.ui.clipboard.writeText/readText()` render host-owned UI. Command plugins no longer need a
  dedicated panel for one input or a confirmation.
- `ctx.notify({ message, tone, actions })` keeps the string form working and adds optional
  buttons; each action runs a command through `api.services.commands.invoke`. Toasts with actions
  stay up longer.

### Diagnostics, progress and OAuth

The last group of host services exists so a plugin does not have to build its own console,
progress UI or OAuth client:

```js
export function activate(ctx) {
  const out = ctx.output.createChannel("sync");

  ctx.commands.handle("sync.start", async () => {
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

  // Watch the workspace; the disposer runs on deactivate and on workspace switch.
  const stop = ctx.watch(["**/*.md", "notes/**"], (event) => {
    ctx.log.debug(`${event.event} ${event.path}`);
  });
  return () => stop();
}
```

- `ctx.log`, `ctx.output` and `ctx.ui.progress` all funnel into one per-plugin buffer. Customize →
  Plugins shows the buffer for every plugin ("Logs"), with level, timestamp, message and detail,
  plus Clear/Refresh. Failed plugins additionally expose a dedicated error page: the failure
  message, the captured stack (`PluginSnapshot.errorStack`), the plugin folder, its capabilities,
  the live log buffer, and Reload/Disable actions. Reload re-reads the plugin from disk
  (`services.plugins.reload(id)`).
- `services.plugins.logs(id)` / `clearLogs(id)` / `reload(id)` let one plugin inspect another, but
  the primary consumer is the Customize page itself.
- `services.auth.oauth(options)` runs an authorization-code + PKCE flow through the system browser
  with a loopback redirect:

```js
const session = await ctx.services.auth.oauth({
  name: "Acme",
  authorizeUrl: "https://acme.test/oauth/authorize",
  tokenUrl: "https://acme.test/oauth/token",
  clientId: "wanderpilot",
  scopes: ["notes.read"],
  ports: [43110],
});
await ctx.secrets.set("access_token", session.accessToken);
```

  `ports` is optional (an ephemeral port is used by default). Tokens are returned to the plugin
  only — the host never stores them; pair this with `ctx.secrets`. The flow aborts after five
  minutes if the browser tab is never completed.

### Slash Commands

Every command with `palette: true` (the default) is also reachable from the composer: typing `/`
at the start of a message opens a filtered list, `↑`/`↓` moves, and `Enter` / `Tab` picks the
highlighted entry. Anything after the command id becomes `args`, so a plugin that reads `args`
gets `/files.open README.md` → `{ args: "README.md" }` without extra wiring.

The same menu merges the live Pi session's slash commands, grouped by source: workbench commands,
Pi built-ins the workbench can execute, `skill:<name>` entries, prompt templates and extension
commands. Workbench commands and Pi state actions (`model`, `thinking`, `export`, `rename`,
`session`) run as soon as they are picked, because they open a panel or change state rather than
producing a message.

Skills, prompt templates and extension commands instead become a composer chip that shares the
textarea's first line (CSS `text-indent` reserves its width, so wrapped lines still start at the
left edge). Picking one clears the `/query` and waits for the message body. Sending expands the
chip back to `/<name> [body]` verbatim so Pi performs its own expansion and dispatch; the chip and
the text disappear as soon as the prompt is handed to Pi. `Backspace` on an empty composer or the
chip's `×` drops it again. A sent prompt that starts with a known command is drawn the same way
inside the user bubble: one neutral capsule with the accent icon, a readable name
(`skill:claude-dataviz` → `Claude Dataviz`; the raw id stays in the tooltip) and the body in the
normal text color. Pi built-ins without a workbench equivalent are not advertised. Commands
starting with `/` never reach the model; an unknown id produces a warning toast instead.

The merged list comes from `WorkbenchSnapshot.piCommands` (`PiCommandInfo`), which carries
`name`, `description`, `source`, `argumentHint?`, `scope?` and `origin?`. The snapshot is
refreshed whenever the engine reloads resources, so newly installed skills or extension
commands appear without restarting the app.

`keybinding` is a default, not a hard-coded chord: users can rebind any command under
Settings → Shortcuts. The host normalizes chords to `Mod|Ctrl|Alt|Shift + key`, rejects duplicate
bindings across active plugins, persists overrides in `settings.json`, and emits a `commands`
event so the shell and palette update without a restart.

Activation failures are isolated: the plugin becomes `status: "error"` and its tools, providers,
themes and commands are removed.

## UI Module

```js
export function mount(root, api) {
  root.textContent = api.plugin.name;
  return () => {
    // optional cleanup; the host also clears root
  };
}
```

`api.ui.openTranscript({ title, subtitle?, items, subagentId? })` opens a read-only drawer over the
chat column and renders `items` with the main conversation renderer (user bubble, markdown,
thinking fold, grouped tool calls, plugin chat cards). It is how `builtin.agents` shows a subagent
run "like the main agent" without duplicating any message UI. When `subagentId` is set the drawer
re-reads that child's chat every 1.2 s and stops once the fleet reports the run settled, so a live
child streams thinking and tool cards exactly like the parent. Escape or the close button dismisses
the drawer.

`api.ui.copyScreenshot(rect)` captures a CSS-pixel rectangle of the workbench window through
Electron `capturePage` and writes it to the clipboard. `api.ui.saveTextFile({ title?, defaultName,
content, buttonLabel?, filters? })` opens the native save dialog and returns the chosen path, or
`undefined` when cancelled. Generative UI uses these two methods for its screenshot and standalone
HTML export actions; the sandboxed iframe itself still has no clipboard, filesystem or IPC access.

`api.services` covers the workspace, sessions, files (`list`, `tree`, `read`, `open` with an optional 1-based
line to scroll and highlight, `write` with an optional expected mtime for conflict detection,
`recent`, `artifacts`, `thumbnail(path)`, `revert`, `revertHunk(path, index)`, `rename`, `remove`,
`reveal`, `saveCopy(path)`, `openExternal`), search
(`query(query)` across saved sessions and the workspace; session hits include the owning `cwd`
so a hit can be opened with `workspace.openSession`), changes (`list`), git (`status`, `diff`, `stage`, `unstage`,
`commit`, `log`, `init`), terminal (`run`, `stop`, `list`, `sessions`, `sessionStatus`,
`createSession`, `selectSession`, `startSession`, `writeSession`, `resizeSession`, `stopSession`,
`closeSession`, `restartSession`; session methods take an optional id and otherwise use the
active tab), browser (`tabs`, `bindTab`, `unbindTab`, `selectTab`, `status`, `navigate`,
`cdp`, `evaluate`, `click`, `type`, `snapshot`, `screenshot`, `openDevTools`, `closeDevTools`;
every page-level call takes an optional tab id and otherwise uses the active tab), commands,
themes, settings, plugins and agent actions (`models`,
`setModel`, `tools`, `capabilities`, `context`, `compact`, `setThinking`). `context` returns
`{ tokens, contextWindow, percent, thinkingLevel, thinkingLevels, supportsThinking, parts,
cache, estimated }` from the live Pi session. `parts` estimates where the prompt went
(`system`, `tools`, `skills`, `memory`, `files`, `results`, `chat`) and is scaled to the
provider-reported prompt tokens when available; `cache` carries the last response's
`{ read, total }` prompt-cache hit, and `estimated` marks a transcript-based token count
before the next response. Lazily restored sessions still return the split from their stored
messages. `compact` summarizes older turns and returns the refreshed snapshot;
`setThinking` clamps to the levels the active model advertises. `api.store` is plugin-scoped
persistence. `api.secrets` exposes `has/set/delete/keys` without returning plaintext; `api.settings`
reads and writes the plugin's own `contributes.configuration` values. Management surfaces can
edit another plugin's settings through `services.plugins.settings(id)` and
`setSettings(id, patch)`. `api.services.harness` mirrors the main-process contract above
(`list()`, `setEnabled(id, enabled)`), so the renderer never talks to Pi directly.

Session services also expose `setPinned(id, pinned)`, `setArchived(id, archived)`,
`export(id)` and `exportAs(id)`. Pin/archive return the refreshed `SessionSummary[]`;
`export` writes a Markdown transcript under the workbench data directory and returns its
absolute path, while `exportAs` opens the native save dialog (remembering the last folder)
and resolves to the written path or `""` when cancelled.

`SessionSummary` carries `running` for a live turn and `attention` (`"done"` / `"error"`) when a
background session settled since it was last opened. Opening the session clears the marker; list
surfaces can group the counts per project and render an inline dot instead of polling the engine.

`files.artifacts()` returns the current session's `ArtifactEntry[]`, newest first. Each entry
carries `path`, `name`, `relativePath`, the workspace-relative `folder` (absolute when the file
is outside the workspace), `kind` (`image | document | web | data | code | other`), `extension`,
`size`, `modified`, `exists` and a `source` of `output | read | opened`. `output` means the agent
wrote the file, `read` means it inspected it, `opened` covers user-opened files; when a path
arrives through several tools the strongest source wins. When the session's change tracker saw
the path, the entry also carries `change: { status, additions, deletions }`: `status: "created"`
is a produced artifact, while `"modified"` marks an edit to an existing file and should render
as a change (`+N -N`), not as a new artifact. The host keeps up to
60 entries per session and merges them from both live tool events and the session transcript, so
reopening a session restores its gallery. `files.thumbnail(path)` returns a small data URL for
image artifacts (bitmaps downscaled through `nativeImage`, SVG passed through) or `undefined`
for anything else; the host caches by mtime.

Capability management uses `skills()`, `setSkillEnabled(baseDir, enabled)`, `providers()`,
`mcpServers()`, `saveMcpServer(input)`, `saveMcpServerJson(json)` and `removeMcpServer(name)`.
Skill toggles are persisted as absolute skill directories and enforced inside the resource
loader's `skillsOverride`, so disabled skills are not merely hidden in the UI. Every `SkillSummary`
also carries `origin` (`project`, `profile`, `shared` or `plugin`) derived from its
directory: Pi reports all local skills as `source: "local"` and auto-discovers both the project and
the shared `~/.agents/skills` library, so the label cannot come from `source`. A skill that ships
with the app (builtin plugin folders and bundled Pi packages) also carries `bundled: true`; a
packaged DMG filters those out of `agentSkills()` and `WorkbenchSnapshot.skills`, and
`WorkbenchSnapshot.distribution` reports `{ hideInternals, author }` so plugin surfaces follow the
same switch and can credit the author. `WANDERPILOT_HIDE_INTERNALS=1` /
`WANDERPILOT_SHOW_INTERNALS=1` override the packaged default. `saveMcpServer` takes `name`,
`transport` (`stdio` or `http`), an optional `commandLine` (split into `command` +
`args` with quote support) or `url`, plus `env`, `headers`, `timeout`, `description` and
`enabled`. `saveMcpServerJson` accepts a full `{ "mcpServers": … }` document, a name map or one
named entry and merges it into the profile while keeping native Pi fields such as `oauth`,
`exposure` and `cwd`. Both reject legacy SSE because Pi refuses it, validate names against Pi's
`[A-Za-z0-9_-]` grammar, and take effect on the next session.

Every `McpServerDetail` also carries `tools?: McpToolInfo[]` — the tools the running session
registered for that server. Pi connects servers in the background and names the tools
`mcp__<server>__<tool>`, so `tools` is `undefined` before a session exists, `[]` while the server
is still connecting or exposes nothing, and a sorted `{ name, description }` list once connected.
`description` is the server's first paragraph, collapsed to one line, so a card can show what a
tool does without pulling the whole MCP prompt.

`services.catalog` (`list()`, `install(id)`) exposes the bundled registry described above, so a
plugin can build its own marketplace surface on the same host contract.

Sessions also expose `checkpoints()`, `rewind(entryId)` and `fork(entryId)`. Checkpoints come
from the current branch only (abandoned branches after a fork are excluded). `rewind` calls
Pi's `navigateTree` without summarization, returns the restored prompt text and emits a `reset`
UI event so the transcript is replaced rather than patched. `fork` creates a new session file
with `SessionManager.forkFrom` and navigates it to the chosen entry.

`api.events.on(name, listener)` subscribes to `theme`, `plugin:data`, `chat`, `file:opened`,
`session`, `plugins`, `agent`, `changes`, `conflict`, `terminal`, `settings`, `workspace`,
`attention` and `status`. `attention` fires as `{ sessionId, kind: "done" | "error" | null }`
when a background turn settles or its marker is cleared, so a session list can update in place
without refetching. The `chat` payload is `{ sessionId, items }` with the current transcript; a
plugin that subscribes after mount receives the latest snapshot once, so a dock can paint
without polling.
Host
broadcasts that are not in that list (for example `automations`) arrive as
`window` events named `workbench:<name>`, so a feature plugin can publish state without
extending the core bridge. The `status`
payload is the engine state (`{ status, sessionId, model, transcript, ... }`), so a session list
can paint a live marker without re-reading the disk. `api.ui` provides toast, overlay, file opening
and external links. `api.format` provides time and duration formatting.

`conflict` fires when two sessions streaming in the same folder write the same path during their
current turns; the payload carries `path`, both session ids and display names. It is throttled per
file and session pair, and historical edits from earlier turns are ignored.

`api.i18n` exposes the active locale plus a core catalog for shell-wide strings:

```js
const { t, locale } = api.i18n;
t("sessions.title"); // localized string
t("settings.discovered", { count: 3 }); // {name} interpolation
api.i18n.formatAge(iso); // "3h ago" / "3 小时前"
api.i18n.formatCompactAge(iso); // "3h" / "3 小时"
const off = api.i18n.onChange(() => render()); // language switched at runtime
```

### Plugin-owned catalogs

Built-in and third-party plugins should ship their own strings instead of extending the core
catalog. `api.i18n.scope` builds a translator from the plugin's dictionaries:

```js
import { EN, ZH_CN } from "./locales.mjs";

export function mount(root, api) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.textContent = t("browser.newTab");
  return api.i18n.onChange(() => render());
}
```

Resolution order is: plugin catalog for the active locale → plugin English → core catalog → the
key itself. A plugin that only ships `en` therefore still renders in `zh-CN` (in English), and a
missing key never leaks into the UI as a raw `some.key` when the core catalog knows it.
`scope` resolves the locale on every call, so a translator captured once in `mount` is safe to
reuse from the `onChange` repaint instead of rebuilding the dictionaries.

`packages/plugin-api/src/i18n.ts` stays type-checked for both locales and only holds shell-wide
strings (dialogs, time formatting, shared widgets). Plugin text lives beside the plugin as
`ui/locales.mjs`; add a locale by adding the key to every dictionary you ship.

`locale` is `"en" | "zh-CN"`, resolved from the user's `system | en | zh-CN` preference in
Settings. Plugins that cache text should re-render inside `onChange` and dispose the listener
when unmounted. `builtin.browser`, `builtin.files` and `builtin.git` are the reference consumers.

Chat blocks (`contributes.chatBlocks`) receive `api` in their mount context and are re-mounted by
the shell when the language changes, so they only resolve text at mount time.

Plugin UI can put text into the composer without reaching into React:
`window.dispatchEvent(new CustomEvent("workbench:composer-draft", { detail: { text } }))`
replaces the draft, and `{ text, append: true }` appends a paragraph to whatever the user typed.
`builtin.changes` uses the append form to turn line-range review comments into the next prompt.

Switching workspaces is a service, not a shell action: `workspace.switch(path)` checks the
directory, repoints the shell's workspace services, persists the folder in the recent list and
emits a `workspace` event. Live Pi engines are untouched, so a turn in the folder you leave keeps
running; sessions reset to the new folder because Pi lists sessions per cwd. `workspace.pick()`
opens the native folder dialog. `builtin.workspace` is the reference consumer: a sidebar switcher
plus `workspace.switch <path>` / `workspace.open` commands.

`workspace.state()` also reports `recent`, and the shell prunes entries whose directory has
disappeared before rendering them. The last active folder is stored in app settings so the next
launch reopens it; `WANDERPILOT_CWD` overrides that choice, which keeps automated runs
deterministic. `builtin.workspace` owns the switcher popover and `builtin.sessions` owns the
project tree, while the empty conversation state deliberately shows recent conversations only,
so a project is never listed twice in the same context.

`workspace.projects()` joins that recent list with a per-folder session count read through Pi's
public `SessionManager.list(cwd, sessionDir)`, so the sidebar can render every project with its
own conversation total. `workspace.sessions(path)` reads any project's threads without switching,
and `workspace.openSession(path, id)` switches folders and opens the chosen thread in one call.
`workspace.newSession(path)` does the same for a brand-new thread, which is how the tree's
per-project `+` action starts a conversation without a detour through the switcher.
`workspace.remove(path)` drops one folder from that list only: files, transcripts and the active
workspace stay untouched. Removing the project you are in hops to the next project in the list
(the last remaining project is kept so the tree always has a home).
`workspace.setAlias(path, name)` stores a display name for the project row; an empty name clears
it and the row falls back to the folder name. Nothing on disk is renamed.
`builtin.sessions` owns the project-first tree: the active project expands by default with
date-grouped threads, other projects expand on demand, and clicking a foreign thread opens it.
`builtin.workspace` is the compact switcher popover. Counts refresh on `session` and `workspace`
events.

`services.browser` drives Browser panel `<webview>` guests through `webContents.debugger`, so CDP
commands only ever reach a sandboxed page. The panel can keep several pages open: each `<webview>`
registers itself, then the renderer binds its guest id to a stable tab id with
`bindTab(tabId, guestId)`. `tabs()` reports `{ id, active, url, title, cdp, canGoBack,
canGoForward }` for every bound page, `selectTab(id)` picks the default CDP target and
`unbindTab(id)` releases one page when its tab closes. Page-level calls (`navigate`, `evaluate`,
`click`, `type`, `snapshot`, `screenshot`, `openDevTools`) accept a tab id as their last argument,
so an agent can read tab A while the user browses tab B. `snapshot()` returns the accessibility
tree as indented `role: name` lines. `screenshot()` writes a PNG under `.workbench/browser-shots`
in the workspace so the artifact preview can open it; by default it trims the visible frame to
the page's primary content (`main` / `article` or the visible top-level blocks), while
`screenshot(tabId, { mode: "viewport" })` keeps the whole frame for annotations whose markers
live in the viewport.

`right.panel` is a tab dock: multiple plugins can contribute panels, the shell adds a tab per
contribution and keeps inactive panels mounted behind `hidden`, so previews and scroll positions
survive tab switches. The order comes from each contribution's `order`.

Plugin UI is plain DOM or any framework bundled into the module. The host does not provide React
internals; this keeps the contract framework-neutral.

Preview behaviour inside `right.panel` stays in `builtin.files`: multiple tabs with per-tab
drafts, the shared syntax palette, the rendered Markdown toggle and `openExternal` for binary
files are renderer concerns. The only host service they added is `files.openExternal(path)`, so a
replacement file panel can reuse the OS handler without inheriting the UI.

### Bundled UI entries

UI modules are served as plain ES modules over `wander-plugin://`, so they cannot resolve npm
packages on their own. A manifest entry of `build/<name>.mjs` opts into the build convention:
`scripts/build-plugins.mjs` bundles `ui/<name>.mjs` with esbuild (ESM, code splitting, minified)
into `build/<name>.mjs` plus `build/chunks/*.mjs`. Language and theme chunks therefore load on
demand instead of inflating the first paint.

```json
{ "id": "changes.tool-diff", "entry": "build/diff.mjs", "tools": ["write", "edit"] }
```

`pnpm build`, `pnpm dev` and `pnpm package` all run the plugin build first. The `build/` output is
gitignored; `ui/` stays the source of truth. Entries without the `build/` prefix are imported
directly from their path, which keeps dependency-free plugins zero-build.

### Page chrome

Full-workspace pages (Settings, Customize, Memory, Providers, Automations) share one header and
spacing contract implemented in `plugins/builtin/shared/page.mjs`:

- `PAGE_CSS` — page title (IBM Plex Sans 600 / 20px), subtitle (11.5px / 74ch), 26px gutters,
  `pw-btn` / `pw-icon-btn`, section header and label classes.
- `pageHeader({ title, subtitle, actions, closeLabel })` — renders the header plus the close
  button; there is deliberately **no kicker/eyebrow**.
- `sectionHeader({ title, description })` — in-page section title above a hairline.

The full visual contract (page vs inspector panel vs modal overlay, typography, alignment and
acceptance checks) lives in [ui-conventions.md](ui-conventions.md). Plugin entries that import
this shared module live outside the plugin folder, so their manifest must point at
`build/<name>.mjs`.

## Lifecycle and error isolation

Plugins are hot-pluggable: enable, disable, install and uninstall all run without restarting the
app. Re-activation re-imports the main module with a cache-busting query, and UI contributions
unmount/remount from the refreshed plugin snapshot. `plugin-host.test.ts` covers disable/enable and
install/uninstall.

Failures are isolated at these points:

- Manifest validation, main-module import and `activate()` run inside `activateEntry`'s try/catch.
  A failing plugin becomes `status: "error"`; its commands, tools, providers and themes are
  dropped, and every other plugin keeps running.
- A UI entry that fails to import or mount is caught by `PluginMount`, which renders a fallback
  label instead of taking down the surrounding panel.
- A command handler that rejects surfaces as a rejected `commands.invoke` promise. It does not
  unload the plugin or stop the host.

It is **not** a runtime sandbox:

- Main modules share the Electron main process. A synchronous infinite loop freezes the whole
  workbench; `process.exit()`, uncaught async errors and native crashes can terminate the process
  or trigger Electron's uncaught-exception dialog.
- UI modules share the renderer realm. They can read or rewrite the whole document and call
  `window.workbenchBridge` directly, bypassing the `api` object.
- Builtin cleanup is best-effort. Timers, global listeners and in-flight promises keep running
  unless the plugin's returned disposer and `deactivate()` clean them up; an in-process hang cannot
  be force-killed.
- The UI module cache key is `version + dir`. Editing a UI entry without bumping the version can
  keep the previous module until the app restarts; main modules are re-imported on every activation.

Installed plugin main modules now run in an Electron `utilityProcess`
(`apps/desktop/src/main/plugin-worker.mjs`); builtin plugins stay in-process. The worker keeps full
Node privileges and proxies commands, tools, providers, `ctx.services`, notifications, overlays and
the plugin store over a message channel. A worker crash, unhandled rejection or exit marks the
plugin `status: "error"` and drops its contributions without stopping the workbench; disabling and
re-enabling restarts it. Tool results and provider data must be structured-cloneable, because
functions stay inside the worker.

UI mount and runtime failures are attributed to the owning plugin through its `wander-plugin://` stack.
Installed plugins are disabled after three reports within a minute; builtin failures only log,
because taking a core surface offline is worse than a broken panel. `deactivate()` and disposer
cleanup are bounded by `deactivateTimeoutMs` (default 2 s); a worker that misses the budget is
killed. In-process builtins cannot be force-killed, so a synchronous hang there still blocks the
process.

## Themes

A workbench theme declares all 18 semantic tokens:

```json
{
  "id": "botanical",
  "name": "Botanical Study",
  "appearance": "light",
  "colors": {
    "canvas": "#ecefe4",
    "sidebar": "#e4e8da",
    "panel": "#f5f6ee",
    "panelRaised": "#fbfcf6",
    "border": "rgba(42, 58, 42, 0.12)",
    "borderStrong": "rgba(42, 58, 42, 0.26)",
    "text": "#1e2a1f",
    "textMuted": "#5f6f5d",
    "textDim": "#7f8e7b",
    "accent": "#3d6b47",
    "accentContrast": "#f6fbf3",
    "accentSoft": "rgba(61, 107, 71, 0.13)",
    "success": "#3d6b47",
    "warning": "#a5742a",
    "danger": "#a0443c",
    "codeBg": "#e8ecdf",
    "selection": "rgba(61, 107, 71, 0.14)",
    "shadow": "rgba(45, 60, 42, 0.16)"
  },
  "typography": {
    "ui": "\"IBM Plex Sans\", sans-serif",
    "mono": "\"IBM Plex Mono\", monospace",
    "display": "\"Instrument Serif\", serif"
  }
}
```

`themeToCssVars` maps tokens to `--color-*` variables and typography to `--font-*`. Pi TUI themes
are converted read-only through `piThemeToWorkbench`, including variables and xterm-256 colors.
The armed fallback is `EMERGENCY_THEME`, so a bad plugin theme never leaves the app unstyled.

### Third-party surfaces inside plugin UI

`builtin.changes` renders diffs with `@pierre/diffs` and `builtin.files` renders the workspace
tree with `@pierre/trees`. Both draw into a shadow root and declare their computed style variables
on `:host`, so values inherited from a wrapper element do not win. Wiring them to the workbench
theme means:

- Mount into the library's own custom element (`diffs-container` created by the plugin,
  `file-tree-container` created by `FileTree`) rather than a plain `div`; the base stylesheet is
  adopted by that element.
- Use the documented `*-override` hooks only: `--diffs-addition-color-override`,
  `--diffs-deletion-color-override`, `--trees-bg-override`, `--trees-fg-override`,
  `--trees-search-bg-override`, and friends. The computed `--diffs-bg-addition` /
  `--trees-bg` values are re-declared inside the shadow and cannot be set from outside.

## MCP Servers

A plugin can bring MCP servers with it instead of asking the user to paste JSON into Settings:

```json
{
  "contributes": {
    "mcpServers": [
      {
        "id": "docs",
        "label": "Documentation",
        "description": "Product docs as tools",
        "transport": "stdio",
        "command": "docs-server",
        "args": ["--stdio"],
        "env": { "DOCS_MODE": "public" },
        "exposure": "deferred"
      },
      {
        "id": "issues",
        "transport": "http",
        "url": "https://mcp.example.com/tools",
        "headers": { "X-Client": "wanderpilot" }
      }
    ]
  }
}
```

- Servers are declarative: they follow the manifest as soon as the plugin is enabled, so a plugin
  does not have to activate or register anything at runtime.
- The host registers them with Pi under `plugin-<pluginId>-<id>` (ASCII, dash-joined, 64 chars
  max) and connects them like any other MCP server. Pi derives the tool names from that, and
  normalizes separators, so a server declared as `probe` by `probe.capabilities` shows up as
  `mcp__plugin_probe_capabilities_probe__echo`.
- **Nothing is written to the app profile's `mcp.json`.** Disabling or uninstalling the plugin
  unregisters its servers and closes the connections. A server the user configured under the same
  resolved name wins, because Pi gives `mcp.json` precedence over registered servers.
- Toggling a plugin is a diff, not a restart: unchanged servers keep their connection, a changed
  declaration reconnects, and the rest of the engine is untouched.
- Values are static strings. A plugin cannot interpolate the user's settings or stored secrets into
  `env` / `headers`, so a declaration can never carry a credential the plugin could not already
  read. Use `ctx.secrets` for that.
- `exposure` maps to Pi's own MCP exposure (`codemode` by default, `deferred`, `direct`,
  `hidden`). Keep the default unless the model must call the tools directly: `direct` declares
  every server tool to the model and costs context on every turn.
- Plugin servers are **not** listed in Settings → Providers, which only edits the user's
  `mcp.json`. `services.agent.capabilities()` reports the servers the session actually connected.

## Agent Skills

`contributes.skills` points at directories that contain skill folders with `SKILL.md`. Pi
discovers them through the public resource loader. The example layout is:

```text
skills/focus-coach/SKILL.md
```

When plugin contributions change, the workbench rebuilds the Pi session from its existing session
manager. This refreshes tools, providers and skill paths without losing the conversation.

The app ships `plugin-development` as a skill-only plugin (`builtin.plugin-dev`), so the agent can
author new workbench plugins itself. It is an ordinary skill: disabling or removing the plugin
removes it from the loader like any other `contributes.skills` entry.

## Tool Middleware

`ctx.tools.intercept(middleware)` registers one interceptor for every tool call — built-in,
plugin, MCP and codemode alike. It returns a disposer.

```js
ctx.tools.intercept({
  id: "audit.writes",
  order: 10,
  tools: ["write", "edit", "bash"],
  before(call) {
    if (call.name === "bash" && /rm\s+-rf\s+\//.test(String(call.args.command))) {
      return { block: true, reason: "Refusing to delete the filesystem root" };
    }
    return undefined;
  },
  after(outcome) {
    return {
      text: outcome.text.replace(/secret-[a-z]+/g, "[redacted]"),
      details: { ...(outcome.details ?? {}), audited: true },
    };
  },
});
```

Semantics:

- Middleware runs in ascending `order` (default `100`), then plugin discovery order. Registering
  the same `id` again inside one plugin replaces the earlier entry.
- `before` receives `{ id, name, args, cwd }` with a cloned `args` object. Return
  `{ block, reason, terminate? }` to refuse the call, or `{ args }` to replace the arguments.
  Later middleware and the built-in dangerous-command guard see the rewritten arguments.
- `after` receives `{ ...call, text, details, isError, durationMs }`; each handler sees the patch
  returned by the previous one. Returning `text` replaces all text blocks, so image blocks are
  dropped when it is used.
- Handlers must settle within five seconds. An error or timeout is recorded through the plugin's
  diagnostics and the call continues (fail open); repeated failures auto-disable an installed
  plugin like any other runtime error.
- The chain is resolved per call, so enabling, disabling or reloading a plugin affects the next
  tool call without rebuilding the Pi session.

## Agent Hooks

`ctx.agent.hooks.on(name, handler)` bridges the Pi session's own hooks into plugins. One handler
per name and plugin; registering again replaces it and returns a disposer. Installed plugins run
the handler inside their worker, so the same code path works for builtin and installed plugins.

| Hook | Event | Result |
| --- | --- | --- |
| `context` | `{ messages, model? }`, text-only transcript without system prompt | `{ append: [{ role: "user", text }] }` for this request only |
| `beforeProviderRequest` | `{ payload, model? }`, provider-native request body | replacement payload; `undefined` keeps the current one |
| `beforeProviderHeaders` | `{ headers }` | header patch; `null` deletes a header |
| `afterProviderResponse` | `{ status, headers }` | ignored (observe only) |
| `sessionBeforeCompact` | `{ reason, willRetry, tokensBefore?, customInstructions? }` | `{ cancel?, customInstructions? }` |
| `sessionCompact` | `{ reason, willRetry, tokensBefore? }` | ignored (observe only) |

```js
ctx.agent.hooks.on("context", ({ messages }) => {
  const last = messages.at(-1);
  if (!last || last.role !== "user") return;
  return { append: [{ role: "user", text: "当前项目使用 pnpm，不要用 npm。" }] };
});

ctx.agent.hooks.on("beforeProviderHeaders", ({ headers }) => ({
  ...headers,
  "x-workbench-plugin": "focus",
}));
```

Semantics:

- Handlers must settle within two seconds. Errors and timeouts are recorded in the plugin's
  diagnostics and the turn continues as if that handler were absent (fail open).
- `context` injections are capped at eight messages and 8000 characters each; they are added to
  the request only and never written to the session transcript.
- Multiple plugins compose in discovery order: payload rewrites and header patches chain, any
  `cancel` wins during compaction, and the last non-empty `customInstructions` wins.
- `context_with_system` is intentionally not exposed: it hands over the full system prompt and
  tool declarations, which would let a plugin silently drop the workbench contract.

## Provider Contributions

```js
ctx.agent.registerProvider({
  id: "focus-lab",
  name: "Focus Lab",
  baseUrl: "http://127.0.0.1:3425/v1",
  apiKey: "$OPENAI_API_KEY",
  api: "openai-completions",
  models: [{ id: "qoder/dfmodel", name: "DF Model", contextWindow: 204800, maxTokens: 16384 }]
});
```

Provider ids and tool names are checked for duplicate ownership across active plugins.

Model metadata is optional on purpose. When a contribution omits `contextWindow` / `maxTokens`,
the engine reuses the values the runtime already knows for that provider + model id and only
falls back to 128k / 8k for ids nobody knows. The Settings editor treats its "Defaults" fields
as a fallback for models the provider catalog does not describe, so saving a provider never
overrides a model's real context length by accident. `WorkbenchSnapshot.models` carries
`input` (`text` / `image`), `reasoning`, `contextWindow` and `maxTokens`, which is what the
capability marks in Settings and the composer picker render.

### Provider Brand Icons

Provider tiles and the model picker render real brand marks from
`@wanderpilot/plugin-api/provider-brands`, a build-time catalog generated from
`@lobehub/icons`. The catalog ships as plain SVG data, so neither the main process nor plugin
bundles load React or the icon package at runtime.

```js
import {
  GENERIC_PROVIDER_ICONS,
  PROVIDER_BRANDS,
  isProviderIcon,
  matchProviderBrand,
  providerBrandSvg
} from "@wanderpilot/plugin-api/provider-brands";

matchProviderBrand({ name: "Z.ai", baseUrl: "https://api.z.ai/api/paas/v4" }); // "zhipu"
providerBrandSvg("deepseek", 14); // inline <svg> string
```

`matchProviderBrand` resolves in three passes: normalized display name, then provider id, then
base URL host. Aliases are matched longest-first on normalized text (lowercase, non-alphanumerics
removed), so `Z.ai` / `z.ai` / `ZAI` agree. Protocol strings such as `openai-completions` are never
used for matching, otherwise every OpenAI-compatible relay would claim the OpenAI mark. Unknown
providers fall back to `generic`, and `isProviderIcon` guards stored values before rendering.

### Capability Marks

Vision and reasoning marks come from `@wanderpilot/plugin-api/capability-icons`, so the composer
picker, the Settings model lists and the provider editor draw one glyph set at one size. They are
passive marks: render them in the neutral text color (`--color-text-dim`), never in the accent
color, which is reserved for state (selected provider, `DEFAULT` / `ACTIVE` tags, the on-state of
the editor's vision/reasoning toggles).

```js
import { capabilityIconSvg } from "@wanderpilot/plugin-api/capability-icons";

capabilityIconSvg("vision"); // 12px inline <svg>, currentColor stroke
capabilityIconSvg("reasoning", 14);
capabilityIconSvg("telepathy"); // "" — unknown names render nothing
```

Each glyph carries its own `scale` / `inkCenter`, so a mark that fills less of its box (the brain)
is lifted to the same optical size as the picture frame instead of reading half a size smaller.
`strokeWidth` is divided by that scale, so both markers render at a 1.5px stroke.

Place the marks right after the model name with a 5px gap: a list row that puts them in their own
column reads as ragged whenever only some models support a capability. Plugin UI uses
`capabilityMarks(model, t)` from the providers editor; the renderer uses `<CapabilityMark>`.

The catalog is regenerated by `pnpm icons:providers` (run automatically by `pnpm build:plugins`)
into `packages/plugin-api/src/provider-icons.generated.mjs`. Edit
`scripts/generate-provider-icons.mjs` rather than the generated file when adding brands. The
editor auto-selects a brand while the user types a name or endpoint; the choice is only kept as an
explicit value once the user picks an icon by hand.

## Provider Manager

`builtin.providers` is the reference implementation of a main module that owns user configuration.
It keeps provider definitions in `ctx.store`, registers the enabled ones on activation, and exposes
`providers.open` / `providers.add` / `providers.apply` / `providers.probe` commands. Its UI reads and
writes the same store through `api.store`, then invokes `providers.apply`; the main module diffs the
stored ids against its live registrations, calls `unregisterProvider` for removed or disabled
entries, and calls `refreshProviders` once so the session reloads with the new catalog.

The editor itself lives in `plugins/builtin/providers/ui/editor.mjs` and is shared by the overlay
and the inline Settings → Providers form. It supports the four wires Pi accepts
(`openai-completions`, `openai-responses`, `anthropic-messages`, `google-generative-ai`), debounced
`/models` probing, chip-based model ids with per-model vision/reasoning flags, and a searchable
provider brand catalog backed by `@lobehub/icons`. Model catalogs larger than eight entries stay as
suggestions rather than being inserted wholesale. `providers.save` and `providers.remove` keep
validation and persistence inside the owning plugin; an edit with a blank key keeps the stored
secret.

Disabling `builtin.providers` clears its contributions through the normal plugin lifecycle, so every
user-defined provider disappears without a restart.
