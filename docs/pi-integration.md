# Pi Integration

The integration targets `@earendil-works/pi-coding-agent` 1.7.0 through its public SDK and
extension APIs. No Pi source is forked or patched. All five `@earendil-works/pi-*` packages
are pinned to the same exact version: two copies of the runtime in one tree make
`ModelRuntime`'s private members incompatible across them.

Reference material used:

- `node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`
- `docs/extensions.md`, `docs/skills.md`, `docs/themes.md`, `docs/mcp.md`, `docs/packages.md`
- `docs/codemode.md`, `docs/custom-provider.md`, `docs/rpc.md`
- `examples/sdk/01-minimal.ts` through `10-settings.ts`

## SDK Surface

```ts
// One lease per profile, shared by every live engine (runtime-pool.ts).
const { runtime: modelRuntime } = await acquireModelRuntime(profileDir);
const settingsManager = SettingsManager.inMemory(settings, { projectTrusted: true });
const loader = new DefaultResourceLoader({
  cwd,
  agentDir,
  settingsManager,
  additionalExtensionPaths,
  additionalSkillPaths,
  additionalPromptTemplatePaths,
  additionalThemePaths,
  extensionFactories: [bridge, createCodemodeExtension(), createToolSearchExtension(), createMcpExtension()],
});
await loader.reload();
const { session } = await createAgentSession({
  cwd,
  agentDir,
  modelRuntime,
  resourceLoader: loader,
  sessionManager,
  settingsManager,
});
await session.bindExtensions({ mode: "json" });
```

`ModelRuntime` is cached per profile and reference-counted: the first engine builds it from
`models.json` (or the built-in catalog), later engines reuse the same catalog, credential store and
plugin provider registry, and the last disposed engine drops the lease. Session-scoped state (the
`AgentSession`, queue, tools, transcript and resource loader) stays per engine.

When a stored session is selected, the engine projects `SessionManager.buildSessionContext()` into
the transcript and emits state immediately, then boots the loader and `AgentSession` in the
background. `prompt` waits on that boot promise, so the conversation is visible before Pi finishes
loading.

The app subscribes with `session.subscribe`, maps Pi event types into the workbench transcript, and
uses `session.prompt`, `session.steer`, `session.abort`, `session.setModel`,
`session.modelRuntime.getAvailable`, `SessionManager.create/open/list` and `session.getAllTools()`.

The bridge also uses Pi's public `tool_call` extension hook. It classifies `bash` input before
execution, emits an inline approval card, and returns `{ block: true, reason }` when the user
rejects a dangerous command. No Pi source or private API is involved.

For diffing, the same hook snapshots `write`/`edit` targets before execution and the public
`tool_result` hook attaches `details.workbenchDiff` afterwards. Pi persists tool result details,
so the change set survives session switches and agent-session rebuilds. The hook only reads and
returns details; it never mutates Pi tool output or blocks the call. Within one turn those
snapshots also become the turn checkpoint (`before` from the first edit, `after` from the last),
which is persisted beside the app profile session file and drives the per-prompt restore action.
The change cards diff against the first snapshot of the session, not the last tool call.

## 升级 Pi 的流程

一次实测走过的顺序。跳过任何一步都可能得到「构建成功、行为不对」的结果。

### 1. 先读 changelog，找 breaking changes

```bash
npm view @earendil-works/pi-coding-agent version
npm pack @earendil-works/pi-coding-agent@<新版本> --silent
tar xzf earendil-works-pi-coding-agent-*.tgz package/CHANGELOG.md
```

Pi 的 changelog 会把 **Breaking Changes** 单独列出来。1.7.0 那次的全部内容只有一条
（移除 install telemetry：`/api/report-install`、`enableInstallTelemetry`、`PI_TELEMETRY`），
一行 `grep` 就能确认我们有没有用：

```bash
grep -rn "InstallTelemetry\|PI_TELEMETRY\|showCacheMissNotices" \
  packages apps plugins
```

这一步的意义是：**先知道要改什么，再开始改。** 直接升级然后看哪里报错，
会被 typecheck 通过但运行时报错的问题漏掉。

### 2. 改 pin —— 两处，不是一处

`@earendil-works/pi-coding-agent` 和 `@earendil-works/pi-ai` 在**两个** manifest 里：

```
apps/desktop/package.json
packages/pi-bridge/package.json
```

只改一处，pnpm 会装出**第二份副本**。症状很有欺骗性：

- `apps/desktop/node_modules/@earendil-works/` 下多出一份旧版本
- typecheck 报 `ModelRuntime` 的 `private property 'models'` 有两份声明 —— 看起来像 TS 的怪癖
- 运行时解析到旧的那份，界面右下角一直显示旧版本号，而顶层 `node_modules` 明明是新的

**`pnpm install` 时如果只说 "2 dependencies are mismatched"，那就是这个原因**，
配 `--no-frozen-lockfile` 重装。

事后检查：

```bash
node scripts/check-version-pins.mjs      # 已挂进 pnpm lint
```

### 3. 跑门禁，但别只信它

```bash
pnpm typecheck && pnpm lint && npx vitest run
```

typecheck 通过不代表运行时用对了版本 —— 上面那个 bug 就是这样漏掉的。

### 4. 真机验证版本号和一次真实对话

```bash
pnpm build
./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron apps/desktop
```

然后确认两件事：

```js
window.workbenchBridge.invoke("snapshot").then(r => r.piVersion)   // 应该是新版本
window.workbenchBridge.invoke("agent:prompt", { text: "Say exactly: OK" })
```

**版本号必须是新的。** 如果还是旧的，先跑 `check-version-pins.mjs`，
不要去清 vite 缓存 —— 那条路我走过，没用。

### 什么时候只升级插件包

`@aliou/pi-processes`、`@juicesharp/rpiv-*`、`@tintinweb/pi-subagents`、
`pi-image-guard`、`pi-mcp-adapter` 只在根 `package.json` 出现一次，改动风险低，
跑一次门禁就够。
它们通过 host API 通信，Pi 小版本升级通常不影响。

## Compatibility Matrix

| Pi capability | Integration |
| --- | --- |
| Native extensions | Discovered from the app profile `<data>/agent/extensions` (plus extra paths declared in its `settings.json`), passed as `additionalExtensionPaths`. The user's `~/.pi` is never scanned |
| Skills | Native roots plus plugin skill roots passed to `additionalSkillPaths`; bridge also returns `resources_discover.skillPaths` |
| MCP | `createMcpExtension()` plus the app profile's own `mcp.json` |
| Pi themes | Discovered JSON is converted with `piThemeToWorkbench` into workbench tokens |
| Custom providers | Native `models.json` loaded by `ModelRuntime`; plugin providers use `pi.registerProvider` |
| Codemode / tool search | Both public extension factories load alongside the bridge. `codemode` registers inactive by default, so the workbench passes `tools: ["+codemode"]` to `createAgentSession`; a bare modifier extends the default loadout instead of replacing it. Tool search keeps its own default |
| Context + reasoning | `AgentSession.getContextUsage()`, `compact()`, `setThinkingLevel()` and `getAvailableThinkingLevels()` are surfaced through the `agent` services and the composer meter. Compaction only changes the model-facing projection (`session.messages` / `buildSessionContext()`); the visible transcript is rebuilt from `SessionManager.getBranch()` message entries, so summarized turns remain on screen after a reload |
| Image intake | Two separate gates. Composer images are re-encoded in the main process (`image-transform.ts`, photon, ≤2048px JPEG) before they ever reach Pi. `pi-image-guard` covers everything that arrives afterwards: every image in a tool result is decoded — a truncated JPEG has a valid header and broken pixels, and once it is in history every later request fails — oversized ones are re-encoded, undecodable ones are replaced with text, and the request is trimmed against an image byte budget. It reads `PI_CODING_AGENT_DIR`, so its settings land in `<data>/agent/image-guard.json` and travel with the profile |
| Rewind / fork | `navigateTree()` moves the branch in place; `SessionManager.forkFrom()` creates a new session file, then the fork navigates to the chosen entry. Checkpoints are filtered to the current branch |
| Steering | `session.steer(text, images)` delivers a message between the running turn's tool calls. The app marks the transcript item `Steer` and keeps the run alive; plain Enter still queues a follow-up for after the turn |
| Turn file restore | `tool_call`/`tool_result` snapshots are grouped per prompt and persisted; restoring writes the turn-start contents back (or removes created files) and recomputes the session-baseline diff |
| Skill management | `DefaultResourceLoader.skillsOverride` filters disabled skill `baseDir`s; the list comes from the loader's own resolved skills, including plugin-contributed roots |
| MCP management | The Capabilities panel writes the app-profile `mcp.json` (never `~/.pi`). `createMcpExtension()` reads it on the next `session_start` |
| Harness packages | Seven bundled Pi ecosystem packages plus user installs are declared as absolute package roots in `SettingsManager.inMemory`, loaded by `DefaultResourceLoader`, and toggled through `<data>/agent/harness.json`. Installs go through `DefaultPackageManager` into `<data>/agent` and are recorded in `<data>/agent/packages.json`; nothing touches `~/.pi`. Toggling rebuilds the idle engine so `bindExtensions({ mode: "rpc" })` re-registers only the enabled packages |
| Processes | The `@aliou/pi-processes` event-bus protocol (`processes:request:list`, `request:combined_output`, `command:start|kill|clear`) is bridged in the engine and exposed as `services.processes`. Requests time out instead of hanging when the package is disabled |
| Unattended runs | `builtin.automations` reuses `createChildSession()`: `SessionManager.create(cwd, sessions/)`, the parent's model and thinking level, the same skills, and no plugin tools. Each run is a normal session file, disposed after its prompt settles |

Authentication, model and MCP files live in `<appData>/agent` and are written only by this app.
The profile `settings.json` is read for extra resource paths; package entries are owned by the
Extensions page and never written back to Pi's own config.

Skills can also be installed from skills.sh into `<appData>/agent/skills` or the active
workspace's `.pi/skills`; see [skills-market.md](skills-market.md) for the resolution and
safety rules.

## Harness Packages

`packages/pi-bridge/src/harness.ts` lists the seven bundled ecosystem packages, resolves their
absolute roots, and records user installs. `PiEngine` adds the enabled roots to
`SettingsManager.inMemory({ packages })`, so `DefaultResourceLoader` loads them exactly like any
other Pi package. User installs use `DefaultPackageManager.install()` with the app profile as
`agentDir`; the resolved root is persisted in `packages.json` so the list survives restarts.
`process.env.XDG_CONFIG_HOME` points at `<appData>/config` so packages such as `rpiv-todo` and
`rpiv-ask-user-question` keep their state inside the workbench profile instead of `~/.config`.

Sessions bind extensions with `mode: "rpc"` and a workbench `ExtensionUIContext`. `select`,
`confirm`, `input` and `editor` open an inline card above the composer; TUI-only widgets stay
no-ops and `custom()` resolves `undefined`, which routes `ask_user_question` to its documented
RPC fallback. The dialog event crosses Electron IPC without its `AbortSignal` (signals are not
structured-cloneable); the main process keeps the signal locally for cancellation.

That RPC fallback walks one primitive per question. The engine recognises the walker's
`select`/`input` calls against the running `ask_user_question` transcript item, attaches the
whole normalized questionnaire (`questions`, `index`, `answers`) to the dialog payload, and the
renderer paints every question as one tabbed card. Answers still go back through the walker's
documented encoding: an option label or free text for a single select, `1,3; note` for a
multi-select input. No Pi source or private extension API is involved; this is the same
`ExtensionUIContext` surface a terminal host exposes.

## Model providers

There is no built-in gateway. Every model source is a provider record managed by
`builtin.providers`, registered through the same path:

- the record carries id, name, base URL, protocol and model list
- `apiKey` is either stored on the record or a `$ENV_VAR` reference the SDK resolves
- the plugin registers it with `ctx.agent.registerProvider(...)` when enabled

`builtin.models` used to also register a `workbench` provider against a local gateway on
`127.0.0.1:3425`, with its own credential store and probe. That was a second
implementation of the same thing, and the two could disagree about which model list was
current. It is gone; magpie is a preset like any other.

The headless verification in `scripts/headless-pi.ts` proves the same SDK stack can create a file
with `write` and read it back with `read`. The Electron e2e repeats that flow through the UI.

## Isolation Switch

`WANDERPILOT_NATIVE=off` skips app-profile extension/skill/theme discovery. It is used only for
deterministic tests. Normal app launches use profile discovery by default.

## Compaction Boundaries

`session.messages` and `buildSessionContext()` are the model-facing projection: after a
compaction they start at the summary and drop the turns that were summarized. Rebuilding the UI
from that projection erased history the user had already read, so restore reads raw
`SessionManager.getBranch()` entries instead.

- `transcriptFromBranch()` walks branch order and inserts a `kind: "compaction"` item before the
  message at the boundary (`afterIndex` = number of preceding message entries). A compaction in
  the middle of a tool batch therefore lands between tool groups, not at the end of the turn.
- Pi compaction entries do not record why they ran. On `compaction_end` the engine appends a
  `workbench-compaction` custom entry (public `appendCustomEntry`) with `reason` and
  `tokensBefore`; restore pairs it with its compaction entry through `parentId`. Sessions
  compacted outside the workbench still get the marker, just with the generic label.
- Live `compaction_start` / `compaction_end` map to `compaction-start` / `compaction-end`; a
  cancelled compaction removes its live row and a failed one becomes an error notice.
