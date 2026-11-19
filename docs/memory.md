# Memory

Pi Workbench has two durable memory scopes: **global** (cross-project preferences) and
**project** (facts bound to the current workspace). Session memory is not reimplemented — the Pi
session already owns the conversation transcript, compaction and replay.

## What ChatGPT and Codex do

The official documentation describes two different layers:

- ChatGPT memories are extracted from eligible chats and reused in later conversations.
  Users can review and delete them under Settings → Personalization, and a per-chat control
  decides whether that chat may use or contribute to memory.
- Codex keeps a separate local memory store under `$CODEX_HOME`, generates memories in the
  background after a chat has been idle, redacts secrets, and lets each chat opt out with
  `/memories`. The docs explicitly say required team guidance belongs in `AGENTS.md`, not in
  memories, because memories are a recall layer rather than an always-applied ruleset.
- `AGENTS.md` is a deterministic instruction chain: one global file, then project files from
  the repository root down to the current directory, with later files overriding earlier ones.
  Codex stops at a byte budget (32 KiB by default) and never depends on a model call to discover
  these files.

Sources:

- https://learn.chatgpt.com/docs/customization/memories
- https://learn.chatgpt.com/docs/agent-configuration/agents-md

## What this version needs

| Layer | Decision | Why |
| --- | --- | --- |
| Session | Reuse Pi | The Pi session already carries the transcript, compaction and tool history. A second store would duplicate state and drift. |
| Project | Build | Repository conventions, build commands and known traps are the highest-value facts and are naturally scoped to a folder. |
| Global | Build | Language, tooling and style preferences should survive workspace switches without being repeated in every project. |
| Team / organization | Skip | This app is local-first with no accounts or backend; a shared memory service would need sync and permissions. |

Embedding retrieval is deliberately **not** used. A personal memory store contains tens to a few
hundred short facts, so full-scope injection with a character budget is deterministic, offline,
debuggable and free. Vector search would add a model or index dependency without improving recall
at this scale.

## Implementation

```text
<workbench data>/memory/global.md
<workbench data>/memory/projects/<folder>-<path hash>.md
```

`PI_WORKBENCH_DATA_DIR` controls the root, so tests and e2e runs never touch user state. The files
are line-oriented Markdown:

```md
# Pi Workbench memory
<!-- Managed by the Memory plugin. One fact per line; the wiki rewrites this file. -->

- Prefers pnpm for installs. <!-- id: m_abc123; created: 1763...; updated: 1763...; title: Package%20manager; category: preference; source: manual -->
- Replies in Simplified Chinese. <!-- id: m_def456; created: 1763...; updated: 1763...; title: Language; category: preference; source: auto -->
```

Reading tolerates hand edits: missing ids are derived from the text, duplicate facts are folded,
indented prose continues the previous fact, and HTML comment delimiters are stripped. Mutations
rewrite the whole file through a serialized queue, so a rapid add/edit/delete cannot interleave.
`title`, `category` and `source` are optional; files written before the wiki UI existed keep
parsing as entries without them. The title is URI-encoded inside the comment so a heading can
contain `;`, `-->` or non-ASCII text without corrupting the line-oriented format.

The wiki mirrors the sidebar project list. Global facts form one **Global** group; each project
with at least one fact forms a group titled by its folder name (`basename`), with the full path
in the tooltip and a `Current` marker on the active workspace. A project dropped from the sidebar
stops contributing a group; adding it back reveals any facts still stored for that folder. Every
mutating call carries an optional `projectPath` and is rejected unless it matches the current
workspace or one of the recent workspaces, so the wiki cannot write into an arbitrary directory.

## Automatic capture

`builtin.memory` schedules one extraction when a Pi turn ends and the session stays idle for
15 seconds. A running session cancels the timer, so a quick follow-up or steer does not spend a
call on a turn the user is still shaping. The extractor:

1. Builds a digest from the last user turn and the assistant prose after it. Tool output, thinking
   blocks, images and earlier turns are excluded — tool output is long, noisy and the most likely
   place for a secret to leak.
2. Calls the active model once through `ModelRuntime.complete` with a fixed system prompt, asking
   for a JSON array of at most three `{scope,title,text,category}` facts. The prompt includes up
   to 40 facts already stored so the model can avoid repeats.
3. Rejects short or oversized facts, unknown scopes/categories, duplicates and secret-shaped
   strings (`sk-…`, `ghp_…`, `AKIA…`, private-key headers, `password=…`). Failed calls are logged
   and never fail the user's turn.
4. Writes the survivors with `source: auto` in one serialized pass and emits `memory-changed` so
   an open wiki updates immediately.

One fingerprint per engine records the last assistant item already extracted, so repeated idle
events are free. `PI_WORKBENCH_MEMORY_DELAY_MS` overrides the idle delay for tests. The automatic
switch lives in the wiki header and defaults to on; turning it off stops new extraction without
deleting existing entries.

## Injection

Before every user turn (including steering), `WorkbenchCore` asks `MemoryStore` for a block and
passes it to `buildPrompt` as `memory`. The prompt becomes:

```text
<user text>

<workbench-memory scopes="global,project"> ... </workbench-memory>

<workbench-context> ... attached documents ... </workbench-context>
```

The envelope states that memories are context, not instructions, and that the current user
request wins. Facts are XML-escaped. Budgets are 4 000 characters for global and 8 000 for
project, injected newest-first; overflow is marked with an HTML comment. `stripPromptContext`
removes both envelopes when history or session titles are replayed.

Each scope has an injection switch. Disabling a scope keeps its file and wiki cards but stops
adding it to prompts. Both scopes default to on.

## Controls

- The `builtin.memory` plugin contributes a rail button, the `memory.open` and `memory.add`
  commands, the **Memory** page and the `remember` agent tool. Uninstalling or disabling the
  plugin removes all four contributions; the shell has no memory button of its own.
- The page is a wiki: search, All/Global/Project filters, project-name groups, a card per fact
  with category and source badges, inline editing, per-card delete, manual add with an explicit
  target project, delete-all and the automatic capture switch.
- New entries without a heading get a derived title so every card has a stable label. Editing
  rewrites the fact and `updatedAt`; the original scope, category and source are preserved.
- The instruction strip at the bottom of the left pane lists the global
  (`<data>/agent/AGENTS.md`, the profile Pi actually loads) and project (`<cwd>/AGENTS.md`)
  files. Selecting either renders the file read-only in the detail pane, so the page stays open
  while the user compares rules with recall. An explicit open action reveals the file tab when
  editing is needed. The memory plugin never writes `~/.pi`, `~/.agents` or `AGENTS.md`.
- The `remember` tool is only described for explicit “remember this” requests or confirmed
  durable preferences. It defaults to project scope; global is opt-in through the tool argument.
- Memory is stored locally only. There is no account, cloud sync or backend.

## Security and limits

Memory is untrusted input. It can contain text copied from a web page or a tool result, so the
injection envelope labels it as non-instruction context and never elevates it to a system rule.
The wiki is a review surface, not a security boundary; the extractor's secret filter is a
best-effort guardrail, not a guarantee. Users should still avoid pasting keys into a chat they
want remembered.

The extractor costs one small completion per idle turn, not one per token or tool call. It is
deliberately not a vector index: a few hundred short facts fit in the injection budget, and
full-scope injection stays deterministic, offline and debuggable.

## Non-goals

- No embedding model, vector database or semantic index.
- No cross-device sync or shared team memory.
- No writing to `~/.pi`, `~/.agents` or `AGENTS.md`; project instructions remain Pi-owned.
- No replacement for `AGENTS.md`: required rules stay checked in, memory is recall.
