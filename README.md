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

## What Works

- The core shell, conversation stream, composer, sessions and settings ship in English and
  Simplified Chinese with live switching. English is the default; Settings → General → Language
  offers Follow system / 简体中文 / English, and the choice persists and applies immediately
  without restarting the app or the running Pi session. React components use `useT()`; plugins
  keep their own `ui/locales.mjs` and read it through `api.i18n.scope`, with a missing locale
  falling back to English and then to the core catalog (`packages/plugin-api/src/i18n.ts`, which
  is type-checked for both locales and only holds shell-wide strings). Tool names, command ids,
  model ids and file paths stay untranslated on purpose.
- Reply language is its own setting (Settings → General → Reply language: Follow interface
  language / 简体中文 / English). It is appended to the system prompt as a
  `<workbench-reply-language>` note, so the interface can stay English while the model answers
  in Chinese, switching takes effect on the next turn, and the user message is never rewritten.
- A real Pi session runs inside the app with streaming text and tool cards (verified with
  `write` + `read`).
- The model can render generative UI inline: `show_widget` takes an HTML/SVG fragment and streams
  it into a sandboxed card while the tool arguments are still arriving. A `toolcall_delta` event
  feeds `ChatItem.argsText`, a tolerant JSON scanner extracts the partial `widget_code`, and
  `morphdom` patches the iframe so charts keep their DOM and scroll state across chunks. Scripts
  run once at completion. Inline scripts are compiled before the tool returns; a syntax error goes
  back to the agent for an in-turn retry instead of surfacing an error card. While streaming the
  card starts from a 180 px skeleton stage and only grows, with a damped height transition; it
  settles on the painted height (120 px floor) once finished, grows with its painted content (not a
  model-declared blank `min-height`), is capped at 760×440 px inside the transcript with internal
  scrolling, and centers content that is narrower than the preview.
  Maximize fills the window. The screenshot action replays the final markup in a hidden window at
  the inline card width, waits for its scripts and full height, then copies the complete page to
  the clipboard — scrolled content and canvas output included, with no scrollbar gutter. Source
  export writes a standalone HTML file with the active theme tokens through a native save dialog.
  The card stays outside the
  collapsed tool group, follows theme changes, and survives session reload from tool details. See
  [docs/generative-ui.md](docs/generative-ui.md).
- The leftmost 54 px activity rail is a plugin surface (`app.rail.top` / `app.rail.bottom`):
  conversations plus search and go-to-file, then a separated capability group for
  plugins, skills and MCP, each opening its own section of the Customize page. A settings gear is pinned to
  `app.rail.bottom`. Disable `builtin.rail` and its navigation buttons disappear while the settings
  entry stays, without touching the shell.
- Customize is a dedicated full-window page (`builtin.customize`) instead of settings tabs: a
  search field per section, and rows for plugins, skills and MCP servers with enable switches,
  removal and install/add forms. The activity rail is the only navigator — Plugins, Skills,
  Extensions and MCP servers each open their own page, so the page never draws a second vertical
  tab strip of its own. The Plugins section also has a
  Registry source: `plugins/registry.json` ships categorized entries with versions and a one-click
  Install that copies the local folder into the workspace. Registry is a scope chip next to
  All / Built-in / Installed, so switching to it keeps the search field and Add plugin in place
  instead of collapsing the toolbar. A plugin that fails to load opens a
  dedicated error page whose **Fix with agent** action starts a new conversation carrying the
  plugin folder, error, stack and recent logs. Settings keeps General, Appearance,
  Models, Tools, Shortcuts and About, so capability management has room to grow into a registry.
- The sidebar is one project-first conversation tree, and each control owns one job: `New session`
  starts a conversation in the active project, the `Projects` row carries the count and a single
  add-folder button, and a project row switches projects when clicked while
  its chevron only discloses conversations. Every project row also carries its own `+`, which
  starts a conversation in that folder without switching away from the current one first. There is
  no second project list and no project name in
  the chrome. The active project opens by default with date-grouped threads; expanding another
  project peeks at its threads without switching, and clicking one opens that project and session.
  Expanding or collapsing a group is sticky — switching a conversation in another project never
  folds the rest of the tree back up, and a group you deliberately collapsed stays collapsed until
  you return to it. Project order is stable: opening a conversation somewhere in the tree moves
  nothing, and the only row that lands on top is a folder you just added. Counts come from Pi's
  public `SessionManager.list(cwd, sessionDir)`, so each folder keeps its own history.
- `write` and `edit` tool calls render an inline unified diff through `@pierre/diffs` (syntax
  highlighting, addition/deletion tints, +/− counts) with a revert action; the status bar tracks
  changed files and `Mod+Shift+G` opens a two-pane change review: a selectable file list on the
  left, the highlighted diff for the selected file on the right, and Open/Revert scoped to it.
  Pi writes atomically, so the card streams the *arguments* instead: while the model is still
  emitting the call, the path appears character by character, the header counts lines (or edits)
  as they arrive, and the preview grows inside a 220px window that follows the newest lines.
  `J`/`K` or the arrow keys move between files, `Enter` opens the selected one and `Esc` closes.
  When one file has separated hunks, the review lists each hunk with its starting line and a
  `Revert hunk` action; the service verifies the file still matches the diff's `after` snapshot
  before writing, so a stale review can never overwrite newer edits.
  Dragging across the gutter selects a line range; the review pins a comment inline and
  `Send to Pi` appends the file, line range and selected lines to the composer, so review
  feedback becomes the next prompt without retyping context.
- Tool results that contain image blocks render inline instead of dumping `[image]` plus JSON:
  expanding a `read` call on a PNG/JPEG shows the picture at up to 420 px tall, with its type and
  size, and `Open in panel` sends it to the right-hand preview. Text tools keep the argument and
  output inspector.
- A running execution group keeps recent steps visible instead of hiding them behind one summary:
  finished thinking and tool calls stack as compact rows while the active step stays at the
  bottom with a spinner and elapsed time. Manually collapsing the run still reports live state:
  the header switches from `Ran N steps` to `Running <tool>` or `Thinking`, keeps the spinner and
  elapsed time, and shows the last output line of the active tool beneath the row. Finished
  groups label themselves by phase (`Gathering project context`, `Editing files`) instead of
  listing raw tool names, and fold automatically as soon as the next assistant paragraph starts.
- The right inspector browses the workspace with `@pierre/trees` in a VS Code-like layout:
  24 px rows, 9 px indent per level, faint indent guides, left-aligned labels and a full-width
  search field (the library's `unsafeCSS` hook carries the overrides its shadow root hides).
  It previews text or images. Text runs through the same syntax theme as the diff cards
  (`@pierre/diffs` tokens with a light-mode palette), Markdown files get a rendered view with
  typographic headings, highlighted fences, tables and lazily hydrated relative images, and the
  eye/code toggle returns to source. Files without a previewable type offer
  `Open in default app`, so PDFs and binaries are one click from the OS handler.
  Every opened file becomes a tab above the preview, so a second file
  never replaces the first: each tab keeps its own draft, dirty dot and scroll position, closes
  with its `×` or a middle click, and returns to the neighbouring tab. Text files open in a
  syntax-highlighted `@pierre/diffs` editor (`File` + `Editor`) with line numbers, undo/redo,
  bracket matching, a dirty marker, `⌘S` save and an mtime conflict check when the file changed
  on disk. Renaming happens inline in the preview header (`Enter` commits,
  `Esc` cancels) and follows into the tab label, the recent list and the tree. A wrap toggle in
  the preview toolbar (or `Alt+Z`) soft-wraps long lines and is remembered per app. The open
  tab set, active file and whether the preview was showing are restored on relaunch; paths that
  no longer exist are skipped.
  Right-clicking a row in the tree offers Open (files), Reveal in Finder, Copy relative path,
  Rename and Delete. Rename is the library's inline input; folder renames remap every open tab
  below it and folder deletes close those tabs before the tree reloads.
  Files the agent writes show up as soon as the turn records them: the panel diffs the new path
  list into the mounted tree as a batch, so expanded folders and scroll position stay put.
  Tabs also answer `⌘W` (close) and `⌘⇧[` / `⌘⇧]` (cycle) while focus is inside the inspector,
  so typing in the composer never closes a file behind your back.
  `⌘P` opens a quick file list that groups the session's recent files above the workspace tree,
  scores subsequence matches, and opens the selected file in the inspector.
  The walk skips scratch directories such as `.workbench` (Playwright scripts, screenshots and
  per-check session jsonl) so generated artifacts cannot crowd real source out of the tree.
- The Overview tab is the session's environment rail: collapsible Session, Changes, Repository,
  Artifacts, Local servers and Usage sections, each with the numbers that matter (`N files · +x −y`,
  branch, ahead/behind, remaining context) and actions that jump to the matching panel. Session adds
  turns, tool calls, billed tokens and cost tiles. Usage splits the window into system, tools,
  skills, memory, files, tool results and conversation, fills the bar against the whole window so
  the used share and headroom read at a glance, shows the remaining tokens and the last
  prompt-cache hit, and falls back to a transcript estimate until the next response. Sections
  remember their open/closed state per app.
- `⌘F` (or `search.find` in the palette) opens an in-conversation finder: matches are painted with
  the CSS Custom Highlight API, so React never sees injected nodes, and the bar steps through hits
  with Enter / Shift+Enter, scrolls the active hit into view, and clears the registry on close.
- The inspector splitter drags between 280 px and 62% of the window; double-click resets it to
  the 330 px default. Width and the active panel tab are stored in app settings, so both come back
  after a restart.
- The sidebar splitter drags between 200 px and the smaller of 420 px / 34% of the window, and
  double-click restores the 268 px default. Its width is written to the same `layout` block in app
  settings, so the whole three-column frame returns unchanged after a restart.
  The titlebar toggle (`⌘⇧S`) collapses the sidebar to zero width while the activity rail stays,
  is centered on the same 46 px axis as the macOS traffic lights, and the collapsed state is
  persisted with the rest of the layout. The rail's Conversations item follows the activity-bar
  convention: a click toggles the sidebar, the icon dims while it is hidden, and a double-click
  toggles twice so the layout ends where it started.
- Narrow windows fold instead of squeezing: the session sidebar folds at 1120 px and the inspector
  follows at 1040 px, while the conversation column keeps its width. Both return at 1200 / 1100 px,
  so dragging around a breakpoint cannot flicker, and a manual toggle always wins until the window
  next crosses that panel's restore width. The window itself bottoms out at 900 × 680 px. The
  conversation column keeps a 380 px floor: when wide panels would cross it, the inspector shrinks
  first and then the sidebar, stopping at their 280 / 200 px minimums instead of crushing the chat.
  The titlebar inspector toggle gives the right column the same close affordance as the left. Hiding
  only clips the dock; panels stay mounted, so a browser guest keeps its page and JavaScript state
  through a hide/show cycle. Manual open/close and width reset glide over 240 ms with an ease-out
  curve; pointer dragging and live window resizing stay immediate, and `prefers-reduced-motion`
  snaps instead of animating.
- Typing `@` in the composer opens a provider-based context menu (workspace files by default),
  attaches chips, and sends the resolved content with the prompt. Session titles and replayed
  transcripts hide the metadata envelope. An empty `@` browses shallow project files instead of
  dumping the whole tree, and dotfiles only show up for an explicit query.
- Images can be pasted, dropped or attached from the composer. Up to four PNG/JPEG/GIF/WebP files
  (8 MB each) are sent as Pi image blocks, rendered as thumbnails in the user turn, and restored
  from the session transcript on reload.
- Prompts typed while a turn is running wait in a stack attached to the top of the composer: the
  transcript stays clean, and a bubble only appears at the tail when the prompt is actually sent.
  Each row shows an attachment thumbnail when the prompt carried images, plus `Steer`, delete and
  a `…` menu (edit in composer / remove). The row icon turns into a drag handle on hover, so the
  queue can be reordered and both the tray and Pi's FIFO follow the new order. `⌘↵` (or `Steer`)
  delivers a prompt into the running turn instead: Pi hands it to the model after the current tool
  calls finish and the bubble lands inline with a small `Steer` eyebrow, so the run keeps going
  without looking like a separate reply. `Esc` stops the turn and discards anything still queued.
- The composer keeps a separate draft per session: typing in one thread and switching to another
  shows that thread's own text, and drafts are written to app settings on a short debounce, so a
  quit/relaunch restores unsent text. Drafts are bounded (50 sessions, 20k characters each).
- Typing `/` in the composer lists plugin commands with fuzzy filtering and arrow-key navigation;
  `/files.open README.md` forwards the trailing text as command args. Picking a workbench command
  or Pi state action runs it immediately, while skills, prompt templates and extension commands
  become a neutral chip with a readable name (`Review`) that shares the input's first line;
  wrapped lines still start at the left edge because the textarea reserves the chip width with
  `text-indent`.
  `Enter`/`Tab` completes the pick without sending, the chip is expanded to `/<name> [body]` on
  send, and the composer clears immediately instead of waiting for the turn. Sent prompts keep the
  command as one neutral capsule inside the user bubble: accent icon and name plus the body in the
  normal text color. `Backspace` on an empty composer or the chip's `×` drops it. A newly installed
  extension also outranks package-bundled commands in the menu, so it can never be pushed out of
  the group cap.
- `builtin.plan` renders the bundled `todo` tool instead of registering a second planner. The
  transcript keeps one collapsed `Plan · active step · done/total` row that expands into the
  checklist, while the top-right `chat.floating` dock pins the full plan for the current session,
  so the two never duplicate.
- `builtin.delegate` owns the conversation card for the bundled `Agent` tool. `@tintinweb/pi-subagents`
  runs the child session with its own context window and conversation file, shares the workspace,
  model provider and skills, and cannot delegate again. Its tool calls stream into a compact card
  with the final report one click away, so a broad investigation does not bloat the parent transcript.
- `builtin.agents` mirrors the subagents fleet from the public `subagents:*` event bus into an
  activity strip above the composer. Running agents show their task, elapsed time, live token
  count and tool count, with model, thinking level and depth on the second line. Clicking a row
  opens the child's own conversation in a read-only drawer that reuses the main
  message/markdown/thinking/tool-run renderer, fed by the transcript file the `Agent` tool points
  at; a running child keeps polling so thinking and tool cards appear as they land. The strip is
  a plugin contribution (`chat.activity`), not shell code.
- `builtin.harness` loads six ordinary Pi ecosystem packages inside the app profile — Subagents,
  Ask user question, Todo, MCP adapter, Processes and Fast search — and renders the Ask, Process,
  Fast search and MCP cards. Customize → Extensions toggles them at runtime and installs more
  packages from npm, git or a local folder through Pi's public package manager; disabling a
  package rebuilds the idle session without that package's tools or skills. The same page owns the
  read-only Pi profile inventory: resolved package roots plus local extension, skill, prompt and
  theme roots, so Settings → General and Tools stay app/session scoped and never duplicate it.
  `ask_user_question` opens one tabbed card above the composer instead of a dialog per question:
  every question, option description and multi-select row is visible at once, answered tabs keep
  their result, and the sequential `select`/`input` walker underneath still receives the answers it
  expects. The `todo` state is collapsed to the latest revision per turn so repeated updates never
  repeat the checklist.
- `builtin.automations` schedules prompts without touching the open conversation: every run gets
  a fresh child session under `sessions/`, so its transcript, tool calls and files are a normal
  thread in the sidebar. Tasks support an interval, a daily clock or weekdays, pause/resume,
  run-now, and keep the last result (or error) inline. They are workspace-scoped and only fire
  while that folder is open; a foreground turn defers the queue instead of interleaving.
- Conversation cards are a plugin surface, not a closed union: `builtin.changes` claims the diff
  card through `chatBlocks`, and disabling it falls back to the shell's plain tool card.
- Consecutive tool calls and thinking merge into one `Ran N steps` group: a phase label derived
  from the tool mix, with a compact list of icon + tool + target (+ `+1 -0` for edits) where only
  genuine sub-steps indent, thinking rows
  carry their own live timer, and a single expanded group shows the raw output on demand.
  A running bash command streams its last lines under the row, and finished output can be copied
  from the expanded card.
  File artifacts can be opened in the right inspector. The inspector is a tab dock: every
  `right.panel` contribution gets its own tab and stays mounted; the expand/collapse action sits
  outside the horizontally scrolling tab strip, so a narrow panel never covers a label with it.
  Explorer artifacts, preview
  tabs and browser tabs belong to the active conversation: switching sessions swaps them, and
  switching back restores the files and pages each session had open. Git and terminal PTYs stay
  workspace-scoped because they describe the repository and its processes, not one transcript.
- The Explorer's Artifacts tab separates new outputs from edits: a file the agent created is a
  produced artifact, while editing an existing file moves it under `Changed` with `+N -N` diff
  counts. Rows carry a file-type icon, age and owning folder (size for new files), the newest
  image is promoted to a thumbnail card, and `Outputs`, `Changed` and `All` filter the gallery;
  `All` also adds reads and files the user opened.
  paths deleted on disk are pruned on the next refresh instead of lingering as ghosts. Thumbnails are generated in the main
  process (`nativeImage` for bitmaps, raw SVG data URLs) and cached by mtime, so a reopened
  panel does not re-encode the same image. The preview header adds `Save a copy` (native save
  dialog plus `fs.copyFile`, so the session file stays untouched), and image previews toggle
  between fit and actual size on click for charts and screenshots. HTML files expose
  `Open in editor` and `Open in browser` in the tree context menu, and the same browser action
  sits on artifact rows and the preview header. Local previews keep a `file://` URL so relative
  CSS, scripts and images resolve; the webview only attaches to http(s) pages or HTML files.
- Messages expose hover actions: copy any user message or the final reply of a turn, edit a
  previous prompt, or retry a turn. Intermediate assistant narration between tool calls stays
  chrome-free, so it adds no footer gap and no copy button. Editing loads the composer with a
  rewind banner; sending calls Pi's
  `navigateTree` to drop every later turn and posts the edited prompt in its place, so the
  transcript stays a single branch. Each completed turn reports one aggregate token/cost line
  (input/output summed across its model calls), a live `Working · Ns` row tracks the current turn,
  and the status bar keeps the last turn's tokens.
- A turn stopped before the model wrote anything keeps its prompt and gets one compact
  `Turn interrupted · Retry` row, so the empty tail of an aborted turn is also the place to
  resume it. Provider failures keep their inline error card, which carries its own retry button;
  user stops are not reported as errors.
- The session list groups conversations by project, with two-line rows (title, message count and
  age) instead of date headers. Pinned sessions stay first inside their project. Hovering a row
  reveals pin, archive and a `More actions` menu; rename, Markdown export and delete live in that
  menu, so the row height never jumps. A running session shows a pulsing dot before its title,
  so a long title never collides with a status label. New sessions appear as soon as their first
  prompt is recorded, before Pi flushes the session file at turn end.
- Conversations run in parallel: every live session owns its own Pi engine, so starting or
  switching a conversation never disposes the engine that is streaming. Background turns keep
  producing tool calls and land in their own transcript, the sidebar keeps a pulsing dot on the
  running row, and switching back replays that engine's state without a reload. Idle background
  engines are disposed after thirty minutes and re-created from the session file on demand.
- Switching projects leaves every live engine alone: the shell only repoints workspace-scoped
  services (cwd, file tree, Git, shell, settings) while each engine keeps the cwd and turn it
  booted with. Opening a session in another project is a direct engine switch (single-digit
  milliseconds when warm), the sidebar keeps the running dot on that project's row, and each
  project remembers the conversation you last viewed so a plain folder switch lands on it.
- Reopening a stored conversation paints its transcript from the session file first (measured
  5–9 ms to visible text) while the resource loader and `AgentSession` boot in the background. The
  first prompt waits for that boot, so sending immediately after a switch never errors.
- Parallel sessions in one folder are only flagged when they actually collide: if two running
  sessions write the same path during their current turns, the sidebar marks the project and one
  warning toast names the file, pointing at worktrees for true isolation. Edits from earlier turns
  never trigger it, and each file/session pair is throttled.
- Switching conversations keeps your reading position: the message at the top of the viewport is
  stored with its offset per session, so coming back lands on the same paragraph instead of the
  live tail. Sessions still follow the tail while a turn is streaming.
- The sidebar tree is plugin-owned: `builtin.sessions` renders the new-session row, the search
  field and every recent folder with its conversations, while `builtin.workspace` adds the
  `Projects` header (count, add folder). Switching reloads the file tree and Git
  panel through the `workspace`
  event and persists the recent list; live Pi engines are left running, so a turn in the folder
  you left keeps streaming. `/workspace.switch <path>` does the same from the composer.
  The next launch reopens the last workspace (`PI_WORKBENCH_CWD` still wins), and folders that no
  longer exist are pruned from the recent list before it is shown.
- `Mod+Shift+O` opens a session switcher that lists every recent project's conversations in one
  fuzzy-searchable list: running turns sit on top with a pulse, background finishes keep their
  green/red marker, rows show the project and age, and Enter switches workspace and conversation
  in one step.
- `/workspace.worktree feat/login` creates a linked
  `git worktree` on a fresh branch under `<appData>/worktrees`, then switches the whole workbench
  into it. Branch names containing `/` are kept (`feat/login`), other names become
  `worktree/<slug>`, path segments are sanitized, and a detached HEAD or an existing branch is
  refused with a toast instead of leaving a half-created folder. A worktree belongs to a checkout,
  not to the global `Projects` header, so the sidebar carries no permanent worktree entry; the
  service still lists and removes linked worktrees when a caller asks for it.
- Launching the app reopens the conversation you quit on: the active session id is stored in app
  settings, restored only if Pi still lists it for that workspace, and the transcript replays from
  the session file. Starting a new thread or switching workspace updates the pointer immediately.
- Window size, position and the maximized flag survive a restart (`window-state.json` beside the
  app data). Saved bounds are clamped to the minimum size and dropped if no current display still
  overlaps them, so unplugging an external monitor cannot leave the window off-screen.
  While the window is being dragged, the shell flattens its decorative gradients and pauses
  ambient animations, and the browser keeps its zoom until the width actually changes.
- The empty conversation state is actionable rather than decorative: it lists recent
  conversations, so a returning user resumes with one click instead of hunting the sidebar.
  Workspaces live in the sidebar project tree rather than being repeated on the home screen.
- A Git panel shows branch tracking, staged/worktree files with per-file diffs, stage/unstage,
  commit (with `Cmd+Enter`) and recent commits, all through plugin services.
- The embedded Browser panel loads pages sandboxed inside `<webview>` guests and exposes a Chrome
  DevTools Protocol session per page: `browser_eval`, `browser_snapshot` (accessibility tree),
  `browser_click`, `browser_type`, `browser_screenshot` and raw `browser_cdp` are agent tools.
  Tabs open, switch and close independently; each keeps its own history and CDP target, and
  `browser_tabs` lists them with the active marker. `browser.open` opens a new tab instead of
  replacing the page being read, and `browser_navigate` focuses the panel and opens the first
  page itself when the agent asks for a URL before the user has touched the browser. Set
  `PI_WORKBENCH_CDP_PORT` to expose a local remote-debugging endpoint for external tools.
  Tabs are scoped to a workspace + conversation pair: switching projects clears the previous
  project's pages before the next conversation restores its own, and browser tools running in a
  background project refuse to drive the panel that belongs to the project on screen. Screenshots
  land in the current project's `.workbench/browser-shots`.
  The panel width is the page viewport: tabs start at 100% and keep it across loads, resizes and
  tab switches, so a fixed-width dashboard is simply wider than the panel and scrolls. Zoom is a
  per-tab control that only changes the guest (`setZoomFactor`), never the workbench UI. `Fit to
  panel width` is an opt-in check for pages that should be fully visible: it measures once and
  scales down only the layouts that overflow (Chromium stops at 25%). The `⋯` page menu follows
  the same shape as the rest of the app: find in page, print, a zoom stepper with reset, a
  `Fit to panel width` check, capture screenshot and DevTools.
  The speech-bubble button in the toolbar arms an element picker inside the page: hovering
  outlines the element with its tag, size, color and font, a click opens an inline comment
  capsule, and Enter drops a numbered marker. The floating bar counts the markers and can clear
  them or send them; sending captures the page, closes the picker, and posts a structured
  message (selector, element text quoted as page data, every comment, screenshot path) to the
  agent. Esc leaves the mode, a navigation resets it, and each tab keeps its own annotations.
  When a page is scaled, the picker compensates the fit-to-width zoom inside the page:
  the capsule, its input and the numbered markers keep the same on-screen size whether the
  inspector is wide or at its narrowest (where the page bottoms out at Chromium's 25% floor).
  The panel's expand button turns the inspector into a full-window surface without unmounting any
  panel state. While expanded, the conversation becomes a bottom sheet: collapsed it is only the
  composer, and its handle expands the transcript over the page without leaving what you are
  reading.
  A screenshot card folds from its header; when the agent follows `browser_screenshot` with
  `read` on the same file the capture row disappears entirely and the read card becomes the only
  viewer, so the same image is never listed twice.
  `browser_screenshot` asks CDP for a clipped capture of the page's primary content (`main` /
  `article`, a single wrapper shell, or the visible top-level blocks) plus a 24 px margin, so a
  fixed-width card on a tall canvas no longer arrives as a mostly empty image. Annotation sends
  explicitly request `mode: "viewport"` because their in-page markers belong to the visible frame.
  The agent tool brings the Browser panel forward before capturing, so a hidden guest never
  stalls the CDP call.
  Links in assistant Markdown open in this panel (modifier-click sends them to the system
  browser), bare `localhost`/loopback addresses default to `http` so local dev servers work,
  and free text becomes a Bing search instead of a dead address.
- The Terminal panel runs multiple persistent login shells (not a chat surface), each with its
  own xterm.js instance and PTY (`node-pty`), so prompts, colors, full-screen TUI programs and
  independent working directories work side by side. Tabs can be added, switched, restarted and
  closed independently; closing the panel keeps every shell alive. Each PTY is resized with the
  panel, and font family/size live in Settings. Right-clicking the terminal opens the same kind of
  menu a native terminal has: copy, paste, select all, clear scrollback, restart the shell, a
  per-tab read-only mode (marked on the tab) and new/close terminal; `⌘C`, `⌘V` and `⌘A` work
  without the menu. Splits are intentionally out of scope — separate PTY tabs cover that need.
- The composer footer shows the active model and its reasoning level side by side, next to the
  context meter: used/window tokens, percentage, reasoning levels and manual compaction. The
  level chip opens a compact level menu instead of reusing the model picker. The meter popover
  and `Compact conversation` command share the same `agent` services, and compaction refuses
  cleanly when the session is too small to summarize.
- After a compaction the conversation keeps every turn already on screen and inserts a hairline
  **Context compacted** marker at the exact boundary, with the reason (manual, automatic or
  overflow) and how many tokens were summarized. Restoring reads raw session branches, so the
  model's summarized view and the visible history no longer disagree.
- Session history (`⌘⇧H` or the sidebar clock) lists every user checkpoint. Rewind moves the
  conversation pointer, drops later turns and restores the prompt into the composer; Fork copies
  the branch into a new session. Files already written on disk are intentionally left untouched.
- Every turn keeps a file checkpoint and ends with a compact result card: changed files with
  `+x −y` plus a turn total, and web pages as artifact rows (`Open` in the embedded browser, open
  with the default app). Markdown images in the reply (`![caption](./card.png)`) render inline in
  the message and open the framed viewer only on click (arrow keys page, `Esc` closes; file-backed
  images also offer save copy and reveal in Finder), so the card never repeats them.
  Artifacts are the files the turn created plus local files its final
  reply cites, so a PNG rendered by a shell script still gets a row; edits to existing files stay
  in the changed-file list with `+x −y`, and browser captures and other working frames never
  appear. The Overview artifacts rail follows the same rule. `Review changes` and a two-step
  `Undo` sit in the header. Code stays in the tool cards, so the card only answers what changed
  and where to look.
  Restoring returns each path to its content at the moment the prompt was sent (files the turn
  created are removed). Checkpoints persist beside the session in the app profile, survive a
  relaunch, and are capped at the last ten turns. The changes panel keeps showing the diff
  against the session baseline, so undoing one turn never erases earlier work.
- Settings → Shortcuts is editable: capture a new key combination for any plugin command, reject
  duplicate bindings before they are written, reset to the manifest default, and the palette and
  global key handling pick the change up without a restart.
- Global search (`⌘⇧F`) queries saved session transcripts and workspace files in one overlay,
  groups results by source, shows file line numbers, and jumps the inspector to the matched line.
  Session hits carry their project name; opening one switches projects when needed. Sessions are
  scanned on disk and workspace walks skip build output, dot directories and binaries.
- Settings → Capabilities is a manager, not a readout: enable/disable individual skills through
  Pi's `skillsOverride`, add/toggle/remove MCP servers in the app-profile `mcp.json`, and inspect
  Pi and plugin providers. Skills sit behind source tabs with live counts: project (`.pi` and
  project `.agents`), app profile, shared `~/.agents` and plugins; a skills.sh tab searches the
  community index and installs a GitHub skill into the app profile or the active project's
  `.pi/skills`, with ETag-based update checks and two-step uninstall for tracked installs.
  The MCP editor has
  a Form tab (terminal-style command line plus
  `env` rows, or URL plus `headers`, with an optional timeout) and a JSON tab that accepts a full
  `mcpServers` document, a name map or one named entry while preserving native Pi fields such as
  `oauth`, `exposure` and `cwd`. Pi rejects legacy SSE, so the editor offers Command and HTTP only
  and reports an inline error instead of writing a server that cannot connect. MCP changes apply
  to the next session so servers start cleanly.
  A connected server shows `N tools` under its entry; expanding it lists the
  `mcp__<server>__<tool>` names Pi registered with their one-line descriptions. Because Pi
  connects in the background, the page polls briefly to fill in tools that arrive late.
- New app profiles preload the HTTP `exa` server (`https://mcp.exa.ai/mcp`) in `mcp.json`. It is an
  ordinary entry: disable or delete it like any other server, and a deletion is not undone on the
  next launch.
- Providers manages model endpoints without a restart: add OpenAI-compatible, OpenAI Responses,
  Anthropic Messages or Google Gemini endpoints. Once the URL and key are valid the catalog is
  fetched from `/models` and offered as chips, with a manual fallback; every chip can be marked
  vision/reasoning, and endpoints get a searchable brand mark auto-matched from the name or URL
  (`@lobehub/icons`, 144 brands). The same editor opens as a side panel
  (Customize → Providers) or inline in Settings → Providers. The builtin `workbench` gateway and
  Pi-native providers stay visible as read-only system rows. Every model row repeats the
  vision/reasoning marks and shows its context window; picking one switches the current session
  immediately and becomes the default for new sessions. The editor's context-window default is a
  fallback only: models that declare their own window keep it, and the engine refuses to
  overwrite known model metadata with 128k.
- Packaged builds with no provider other than the local gateway open a one-time three-step
  guide that hands off to this editor; saving the first provider also selects that provider's
  first model. Source launches skip it so focused test scripts are not blocked
  (`PI_WORKBENCH_ONBOARDING=force` opts in).
- Desktop notifications fire when a Pi turn ends while the window is unfocused or minimized;
  clicking one restores the window and opens that session, switching projects when needed. A
  session that settled in the background carries a green (done) or red (error) dot until it is
  opened, a collapsed project group shows the count, and the macOS Dock badge totals them. Both
  the global switch and the "only when unfocused" rule live in Settings → General.
- Settings → Appearance → Layout toggles whole regions like the VS Code layout menu: activity
  rail, session sidebar, inspector and status bar. An optional island layout floats each region
  with a gap and rounded corners; hiding every panel leaves a focused full-width conversation.
- The Explorer preview can reveal in Finder, rename and delete files and folders; the artifact
  trail follows renames and drops deleted entries so stale paths never linger.
- Memory is a builtin plugin that opens from the activity rail as a wiki, not a log viewer. Global
  preferences sit under a single **Global** group; project facts are grouped under the project
  folder name exactly as the sidebar lists it, so a memory never loses track of which workspace it
  belongs to. Removing a project from the sidebar hides its group; re-adding the project brings it
  back. The right pane shows the whole fact with its category, source and timestamp, and edits the
  heading, body and category with `⌘↵` to save. The same pane renders the global and project
  `AGENTS.md` read-only, so instructions are inspected in place instead of jumping to the file
  tree. Both memory scopes are injected into every turn as a
  budgeted `<workbench-memory>` envelope and can be switched off independently. After a turn ends
  and the session stays idle, the active
  model extracts up to three durable facts from user/assistant prose (never tool output), filters
  secret-shaped strings and writes `source: auto` entries. There is no embedding model, SQLite
  index or cloud sync. See `docs/memory.md`.
- Sessions, files/artifacts, settings, themes, command palette, plugin manager and models are
  builtin plugins. The shell itself has no hardcoded feature buttons.
- The composer `/` menu merges workbench commands with the live Pi session: Pi built-ins that
  have a workbench equivalent, `skill:<name>` skills, prompt templates and extension commands.
  Skills and templates are submitted verbatim and expanded by Pi, so native resources need no
  adapter layer.
- Plugins can contribute UI slots, commands and keybindings, themes, agent tools, providers and
  skills. Install, enable/disable and uninstall happen at runtime without restarting.
- Pi's `codemode` tool ships enabled by default: the model can batch tool calls inside one QuickJS
  script and only the script's output reaches the conversation. It extends the default tool
  loadout (`+codemode`) rather than replacing it, so read/bash/edit/write and bundled extension
  tools stay active.
- Pi native extensions, skills, MCP, Pi themes and custom providers keep loading through the
  public SDK resource loader. Native configuration is copied read-only into the app profile.
- The agent runs with full access by default. A narrow guardrail interrupts obvious destructive
  commands such as `rm -rf`, recursive `chmod`/`chown`, `sudo`, `mkfs` and raw disk writes, and
  asks for an inline decision in the conversation.
- The renderer uses plugin-contributed theme tokens. GitHub Light is the default: a white canvas,
  GitHub's blue accent and diff green/red, matching the Codex app. Carbon Ember stays available as
  the near-black neutral palette with warm ivory text and a soft crimson ember bloom. Plugin
  themes apply live, and GitHub Dark mirrors the Codex app's `#0d1117` palette. The appearance page
  also scans the Ghostty and herdr theme folders on demand (857 palettes on a stock Ghostty install),
  filters them by light/dark tone, and converts ANSI palettes into workbench tokens (ANSI black is
  treated as ink, so light palettes keep light code and card surfaces). Eighteen popular Ghostty
  palettes are bundled as built-ins, so machines without Ghostty still get Catppuccin, TokyoNight,
  Gruvbox, Nord, Dracula, Kanagawa, Rose Pine, Solarized, Everforest, Ayu and Vesper; the interface
  font family is user-configurable with CJK fallbacks, and a searchable picker lists the families
  installed on this machine via `queryLocalFonts`. The terminal accepts any installed monospace family, detected
  with a Canvas equal-advance probe, and keeps the Nerd Font fallbacks for a bare family name;
  file previews and the editor reuse that family too (only the terminal size is separate). The
  status-bar switcher searches the same
  catalog — built-in, plugin and Ghostty palettes grouped together — and the appearance page paints a
  live miniature of the workbench, so a pick is visible without closing settings.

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
| `builtin.providers` | Provider engine behind Settings → Providers (and the first-run guide): four supported protocols, imports grouped by Pi / opencode with per-source switches, copy-on-import with provenance (native entries adopt into an editable copy, and an explicit “Sync from source” refreshes it), auto-fetched model chips with vision/reasoning flags, searchable provider glyphs, `128k`/`1m` token limits with preset chips and per-model overrides, and live re-registration; there is no separate provider page to keep in sync |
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

All commands below were run from the repository root.

Session switching stays on the fast path: session manifests are cached by file
fingerprint, restored transcripts reference historical tool images instead of
re-sending their base64 on every switch, and a restored conversation defers Pi
extension/package discovery until the first prompt. An already booted session
paints back in 16–33 ms; a cold cross-project restore paints in about 80 ms.

| Check | Result |
| --- | --- |
| `pnpm typecheck` | passed |
| `pnpm lint` | passed (warnings only) |
| `pnpm test` | 104 files, 701 tests passed |
| `pnpm build` | main/preload/renderer built into `apps/desktop/out` |
| `pnpm package` | unpacked app at `release/mac-arm64/Pi Workbench.app` |
| `pnpm e2e` | `E2E PASS` |
| `node scripts/smoke-packaged.mjs` | `PACKAGED E2E PASS`, 27/27 builtin plugins, packaged diff card + revert verified |
| `node scripts/check-packaged-plugin-i18n.mjs` | packaged app under zh-CN lists 26 plugins with no `%key%` placeholders and localized names/descriptions |
| `node .workbench/i18n-check.mjs` | `i18n check passed`, zh-CN ↔ en live switching verified |
| `node scripts/check-composer-menu.mjs` | thinking menu opens independently; model picker stays closed |
| `node scripts/check-browser.mjs` | webview page + CDP + multi-tab + terminal checks passed |
| `node scripts/check-browser-shot-crop.mjs` | screenshot trims a tall page to its centered card; viewport mode keeps the full frame |
| `node scripts/check-providers.mjs` | Settings → Providers: auto-fetched chips, vision flag, icon picker, save/disable/enable/remove and per-model limit overrides passed against the local gateway |
| `node scripts/check-provider-import.mjs` | Pi + opencode configs stay unregistered until the user imports them; candidates are grouped by source, a source can be switched off; native Pi entries adopt into an editable copy with explicit source refresh, and both opencode schemas are recognized |
| `node scripts/check-resource-ia.mjs` | General is app-scoped, Tools has no resource duplicate, Extensions shows 6 package roots + 0 local extension files |
| `node scripts/check-github-theme.mjs` | GitHub Light/Dark applied with expected canvas colors and screenshots |
| `node scripts/check-theme-switcher.mjs` | status-bar switcher groups built-in/plugin/Ghostty palettes, searches the scanned catalog, and keeps the appearance card + live preview in sync |
| `node scripts/check-plugin-catalog.mjs` | English manifest names with localized subtitles, and the market switch disables/re-enables an installed entry |
| `node scripts/check-example-focus.mjs` | installed Focus Studio shows English + zh-CN names, Chinese config labels, and switches `ctx.i18n` notifications from 25 分钟 to 25 minutes |
| `node scripts/check-overview-context.mjs` | Overview Session shows turn/tool/token/cost tiles, and Usage splits the prompt into system/tools/skills/memory/files/results/conversation with a whole-window bar, remaining tokens and a 91% cache hit, screenshot `docs/evidence/233-overview-context-usage.png` |
| `node scripts/check-sessions-sidebar.mjs` | project grouping, two-line rows, hover actions and the more menu (rename/export/archive) verified |
| `node scripts/check-responsive-layout.mjs` | 1440/1100/1000/1250 px folding, manual inspector hide/restore, 900 px window minimum |
| `node scripts/check-chat-min-width.mjs` | breakpoint matrix both directions, wide-panel drag floors and island-mode chrome keep the chat ≥380 px |
| `node scripts/check-panel-motion.mjs` | 240 ms open/close glide, 1:1 drag, reduced-motion snap and an animated hide/show that keeps the webview guest |
| `node scripts/check-cross-project.mjs` | cross-project switch keeps the running turn alive; warm switches 7–117 ms |
| `node scripts/check-session-restore.mjs` | stored transcript paints in 3–9 ms; the first prompt boots the deferred Pi session and completes a real model turn |
| `node scripts/check-switch-perf.mjs` | 32 MB transcript fixture: same-project back 16 ms, cross-project cold restore 60 ms, painted 78 ms |
| `node scripts/check-conflict.mjs` | two same-folder sessions writing one file raise one toast and a project marker |
| `node scripts/check-layout-settings.mjs` | layout switches, island mode, panel hide/restore and the softened GitHub border verified |
| `node scripts/check-runtime-deps.mjs` | `rg`/`fd`/`git`/`node`/`npx`/`duckdb` resolve from the bundled payload, `bash` from the system, Settings → Runtime lists all seven, screenshot `docs/evidence/71-runtime-deps.png` |
| `node scripts/check-browser-annotate.mjs` | element picker, comment, send and picker teardown verified |
| `node scripts/check-browser-annotate-scale.mjs` | picker keeps its on-screen size from 25% to 43% page zoom |
| `node scripts/check-image-preview.mjs` | composer attachment and sent-message images open the shared 1278 px lightbox; long screenshots default to fit-width with scrolling and zoom, and Escape closes without dropping the attachment |
| `node scripts/check-turn-result.mjs` | turn card rows, page artifact, review and undo verified on a real session |
| `node scripts/check-icon-labels.mjs` | every icon-only control has a hover tip across all surfaces |
| `node scripts/check-tooltips.mjs` | one themed bubble serves every `title`, dark in light themes and raised-surface in dark themes, and labelled controls stay bubble-free |
| `node scripts/check-terminal-menu.mjs` | right-click terminal menu: copy, paste, ⌘V, read-only toggle and typing restored |
| `node scripts/check-web-preview.mjs` | local HTML preview, explorer menu, artifact action and tab reuse verified |
| `node scripts/check-sidebar.mjs` | rail toggle, dimming, double-click and persistence verified |
| `node scripts/check-memory.mjs` | project-name grouping, detail-pane rename/rewrite, injected turn, automatic extraction, `remember` tool and plugin disable/enable verified |
| `node scripts/check-memory-polish.mjs` | cancel uses the shared secondary style, the instruction footer keeps 18px bottom padding, and a missing global AGENTS.md is created from the empty state |
| `node scripts/check-locale-copy.mjs` | Chinese right-panel tabs read 概览/资源管理器/Git/浏览器/终端, the composer context menu shows 附加上下文, Overview shows 关闭, and find shows 无匹配 |
| `node scripts/check-context-popover.mjs` | the context-window popover paints above the "jump to latest" pill, while a full-page plugin surface still covers the composer |
| `node scripts/check-mcp-tools.mjs` | a connected MCP server shows its tool count, expands to the registered `mcp__<server>__<tool>` names with one-line descriptions, and `agent:mcp` returns the same list |
| `node scripts/check-manifest-locale.mjs` | every command palette row and settings shortcut shows Chinese titles/descriptions resolved from `%cmd.*%` manifest placeholders |
| `node scripts/check-memory-layout.mjs` | sidebar-project groups, project-targeted new entries and inline global/project `AGENTS.md` verified |
| `node scripts/check-memory-density.mjs` | one-line snippets and sticky group headers; facts beyond the 4k/8k injection budget are dimmed, counted per group and explained in the detail pane |
| `node scripts/check-reply-language.mjs` | reply language persists apart from the interface language; `auto` re-resolves and the open settings page relabels it when the UI language changes |
| `node scripts/check-focus-rings.mjs` | plugin inputs show an accent focus state without the clipped shell outline |
| `node scripts/check-code-font.mjs` | preview typography equals chat markdown (family/size/leading), file code follows the terminal font at the panel's 13 px, including live changes |
| `node scripts/check-app-pages.mjs` | Settings, Customize and Memory fill the app below the titlebar; sidebar/inspector resize rails hide while a page is open; no blur/border/shadow; `AGENTS.md` renders inline and only the explicit open action reveals the file panel |
| `node scripts/check-file-type-icons.mjs` | quick open, the `@` menu and global search draw the Explorer tree's file-type icons for the same paths |
| `node scripts/check-editor-caret.mjs` | clicking rows 1/4/8/11 in the file editor keeps the caret's `y` and height on the highlighted row instead of drifting up 8 px |
| `node scripts/check-mention-menu.mjs` | an empty `@` lists shallow project files with no `.workbench` paths, and typing narrows the same list |
| `node scripts/check-panel-headers.mjs` | right-panel headers share one baseline: 24px icon actions, single-line terminal state, aligned tabs and hidden zero counts |
| `node scripts/check-process-panel.mjs` | the Processes strip above the composer matches the composer's left and right edges, and its stderr access log is not painted with the danger colour in either theme |
| `node scripts/check-project-scripts.mjs` | the Scripts card lists the root and pnpm-workspace `package.json` scripts, runs one in its own folder, and the finished process (with output) appears in the Processes strip |
| `node scripts/check-browser-panel.mjs` | browser chrome and multi-tab strip captured with focused local pages instead of the full suite |
| `node scripts/check-git-panel.mjs` | the changes list keeps a fixed height with its own scroll, and a commit row expands into stats and diff |
| `node scripts/check-onboarding.mjs` | a fresh forced first run shows the three-step provider guide, and its primary action opens the provider editor on the new-provider form |
| `node scripts/check-distribution.mjs` | the shipped view hides builtin plugins, bundled extensions/skills, the Pi version and runtime paths while About keeps the author row; the dev view keeps them all |
| `node scripts/check-explorer-tree.mjs` | an umbrella folder with 41 project directories keeps every top-level sibling, caps files per folder, and the tree scrolls down to the last one |
| `node scripts/check-project-remove.mjs` | removing a project only drops its sidebar group; the transcript, the folder on disk and its README survive, and the active project refuses removal |
| `node scripts/check-overview-align.mjs` | every Overview section header keeps its chevron, glyph and label on one optical centre (≤0.5 px) under zh-CN |

The e2e run verifies:

1. Boot with GitHub Light, 27/27 builtin plugins and `workbench/qoder/dfmodel`.
2. Real Pi prompt creates `e2e-workbench-proof.txt` via `write`, reads it via `read`, and opens the
   artifact preview in the inspector.
3. `@e2e-workbench` opens the workspace context provider, attaches the file as a chip, and the
   model answers with the attached content. The user bubble, session title and replayed history
   contain no `<workbench-context>` envelope.
4. The `write` call renders a plugin diff card (`+1 -0`, hunk, line numbers). The run also asserts
   that the `@pierre/diffs` base stylesheet is adopted and that added lines carry a tint, so an
   unstyled shadow root fails the check. `Mod+Shift+G` opens the change review, `Revert` deletes
   the created file and clears the change list, and disabling `builtin.changes` falls back to the
   shell's plain tool card before re-enabling it.
5. A `rm -rf` tool call shows the inline guardrail card. Rejecting it keeps the target directory.
   The allow path is unit-tested in `packages/pi-bridge`; the e2e only asserts it when the model
   is willing to repeat the command, because a refusal is legitimate model behavior.
6. The Registry lists `example.focus` under Productivity with its version; Install adds the plugin
   and the row flips to `installed`. The installed `example-focus` exposes three UI slots, two
   commands, a theme, `focus_note`, `focus-lab` and `focus-coach`.
7. The custom Botanical Study theme applies; `Mod+Alt+F` starts the focus command; the
   `focus_note` tool writes `.workbench/focus-notes.md`.
8. Uninstall removes UI, commands, theme and provider/skill/tool contributions from the running app.
9. Disabling `builtin.files` and `builtin.sessions` removes their UI, then re-enabling restores it.
10. The `@pierre/trees` file tree mounts inside the inspector and its search field picks up the
   workbench palette instead of the library's white default.
11. A prompt entered while the agent is running waits in the composer stack, slides into the
   transcript tail when the previous turn ends, and is never duplicated. `Esc` interrupts a
   long-running `sleep` turn.
12. The agent calls `todo`; the transcript keeps one collapsed row with the active step
   and `1/3`, expanding to the 3-step checklist with one completed and one in-progress step,
   and the top-right floating dock pins the same plan without duplicating it inline.
13. A hover action bar shows when the prompt was sent and copies/edits it into the composer;
   the assistant footer reports the turn's total duration and token usage, and the session list
   renders its date group.
14. Settings exposes six sections, Customize lists `20 active of 20`, and the Tools page reports only
   live agent tools; Customize → Extensions owns native package/profile discovery. The appearance
   section sets a terminal font size that the Terminal panel picks up.
15. The Git panel loads the branch and changed files through plugin services; the Files service
   renames and deletes an artifact and prunes it from the recent list.
16. The Browser panel attaches a CDP debugger to its sandboxed guest: `browser:evaluate` reads
   23k characters from the local gateway, `browser:snapshot` returns an accessibility tree and
   `browser:status.cdp` is `true`. A second tab loads `?tab=two`, `browser:evaluate` targets the
   active page while the first tab keeps its own URL, and closing the second tab leaves one page
   and returns the CDP target to it.
17. The Terminal panel starts a persistent PTY login shell, streams `printf e2e-terminal`,
   renders it at the compact default `11px` with the Nerd Font chain as the default family
   (`JetBrainsMono Nerd Font` down to `Symbols Nerd Font Mono`), and reports a running session.
   A second tab runs its own PTY and shell output, then closes without touching the first.
   The packaged build repeats the single-session check (`packaged-pty-ok`).
18. Switching to a second workspace turns the sidebar into a two-project tree; expanding the
   inactive project reveals its four conversations without switching, and the active project
   still reports zero.
19. An attached PNG renders as a 96 px thumbnail, is sent as a Pi image block, and the model
   answers the image question; the user turn keeps the thumbnail after the turn settles.
20. The context meter reports live tokens (e.g. `9.0k/205k`) on a fixed 24px single line with the
   window total dimmed, the popover lists reasoning
   levels, selecting `high` persists to the Pi session, and `models.compact` returns either a
   compaction result or the explicit `Nothing to compact` notice.
21. Session history lists nine checkpoints; Fork switches to a truncated session, and Rewind
   drops the selected turn and seeds the composer with that prompt again.
22. Capabilities lists 46 skills, toggling one persists in settings and restores cleanly, and an
   MCP server added through the panel can be disabled and removed; providers list the gateway.
23. General settings toggles desktop notifications off and back on; the policy is covered by
   unit tests for focused, unfocused, minimized and disabled states.
24. Global search returns both session and file groups, finds a workspace fixture by content with
   its line number, and opening the hit switches the inspector to the files preview with the
   matched line highlighted.
25. The inspector opens the text preview in a syntax-highlighted `@pierre/diffs` editor, replaces
   the document from the keyboard, saves with `⌘S`, writes the new lines to disk, clears the dirty
   marker and reports a `Saved` toast; oversized/binary files and stale mtimes are refused by the
   main process.
26. Pinning the active session moves it into a `Pinned` group; exporting writes a Markdown
   transcript with `## You` / `## Pi` turns and tool calls; archiving hides the session behind a
   `Show archived (1)` toggle and restores it.
27. Rebinding `palette.open` to `Mod+Shift+P` in Settings immediately opens the palette from the
   new chord (the palette shows the new key), and Reset clears the override; duplicates and
   unsupported tokens are rejected by the main process.
28. The composer `+` button opens one attachment menu for images, text/code files and `@` context;
   a Markdown file renders as a removable chip and is inlined into the next prompt, while a
   clipboard PNG pastes directly into the image tray without touching the file picker.
29. The model picker follows the two-pane Codex pattern: provider rail, searchable model list with
   secondary provider names, a Thinking column with the active level checked, and a footer that
   shows the current model plus `Full access`. The composer footer reports the same reasoning
   level beside the model button, and the model picker's checked level matches it.
30. The Overview rail renders its six collapsible sections (Session, Changes, Repository,
   Artifacts, Local servers, Usage) with live counts; while a turn runs the session list marks the
   active row with a pulsing `running` label; `⌘P` groups the session's recent files above the
   workspace tree.
31. When the composer narrows, its action row wraps instead of overlapping: the context meter,
   reasoning-level chip, `Full access` chip and Send button keep separate boxes and the footer
   reports no horizontal overflow. Below 620 px `Full access` keeps only its shield, while the
   reasoning level swaps the full label for a short form (`Medium` → `Med`) instead of hiding.
32. The Appearance panel starts at `11px`, persists the Nerd Font family, and the live Terminal
   panel picks up both settings immediately.
33. Settings is an activity-rail footer plugin contribution with six sections, while
   `builtin.customize` owns a full-window page where `plugins.manage`, `customize.skills`,
   `customize.extensions` and `customize.mcp` each open a standalone section without an inner
   navigator.
34. The activity rail mounts six navigation buttons from `builtin.rail` — two conversation
   destinations, then plugins, skills, extensions and MCP — plus the settings gear pinned to
   `app.rail.bottom`; disabling `builtin.rail` removes the nav buttons while the rail surface and
   settings entry stay mounted.
35. Fenced code blocks gain a language label and Copy control; scrolling up during a turn shows a
   floating `Working` / `New messages` pill that returns to the live tail.
36. Live thinking renders in an 84 px fixed-height panel that auto-scrolls to the newest
   reasoning, so streaming never reflows the transcript; once it finishes it collapses to
   `Thought for 256ms`. Completed diff cards collapse to their summary row; with more than one
   turn the transcript shows a timeline rail that jumps to each user message and highlights the
   active turn. Each rail dot has a 22×12 hit area and reveals the prompt preview on hover/focus,
   so the rail stays quiet until you reach for it.
37. A running execution group stays expanded and accumulates one-line rows for finished
   thinking and tool steps (target, `+1 -0`, duration); the newest step sits at the bottom with
   its spinner and live timer, and older steps fold behind `N earlier steps`. When the turn
   settles the group collapses to `Ran N steps` and expands back into full tool cards on demand.
   The workspace tree renders 24 px rows with left-aligned labels and a full-width search field.
38. A running bash loop streams `tick-1…3` into the tool row while the brand-new session is
   already listed and titled in the sidebar; `Esc` stops it and the live block disappears.
39. A prompt queued behind that loop shows a `×`; clicking it removes the card immediately and the
   cancelled text never appears as a user turn after the run stops.
40. `/workspace.switch <temp-dir>` moves the project header and chat subtitle to that folder,
   adds it to the project tree as the active row (two projects, the fresh one reporting zero
   conversations), expands the inactive project to show its threads without switching, shows the
   folder's file in Explorer, then switching back re-marks the original project and restores its
   sessions. A search hit from the inactive project is labeled with that project and opens it
   across workspaces.
41. Editing the last user message loads it into the composer, shows the rewind banner, and sending
   removes the original turn while the replacement and its reply remain.
42. Restarting the app with a saved workspace reopens that folder and keeps the old one in the
   project tree; a workspace directory deleted on disk is dropped instead of being restored.
   `Mod+N` on the empty state lists recent conversations, and the sidebar tree keeps both
   workspaces switchable without repeating the list in the transcript.
43. Quitting on a conversation and relaunching reopens that same session with its transcript
   replayed, so the app resumes where it stopped instead of always starting a blank thread. A
   deleted or foreign session id falls back to a fresh session (unit-tested).
44. The relaunched window comes back at the resized bounds from the previous run, and off-screen
   or undersized saved bounds are sanitized before the window is created (unit-tested).
45. The file preview wrap toggle (and `Alt+Z`) soft-wraps long lines, flips the toolbar button to
   its active state and restores the unwrapped view; the flag is stored in plugin data. Every
   preview action shares one 24 px button box, 13 px icon and optical center (asserted by the e2e).
46. `Mod+P` lists workspace files, filters them by subsequence match, and `Enter` opens the
   selected path in the inspector — verified by jumping to the search fixture by name.
47. `Mod+Shift+G` opens the two-pane review with one selectable file row, the selected file's
   header (`Added` + Open/Revert) and a `@pierre/diffs` surface rendered into the detail pane.
48. Dragging the inspector splitter widens the panel by more than 100 px, and double-clicking the
   splitter restores the default width.
49. The active inspector tab (Git) and a widened inspector survive a relaunch: both are restored
   from `settings.json` along with the window bounds and conversation.
50. Opening a second file keeps the first in its own tab; switching tabs preserves an unsaved
   draft and its dirty dot, renaming updates the tab label, and closing each tab returns to the
   file browser after the last one. Relaunching restores both tabs and the active file.
   Covered by `file-tabs.test.ts` and a focused Playwright run, plus the tab assertion in
   `pnpm e2e`.
51. Each session keeps its own composer draft: typing in A, creating B (empty composer) and
   switching back restores A's text; after a relaunch both persisted drafts come back. The
   settings sanitizer is unit-tested for junk keys, oversized text and the 50-draft cap.
52. Right-clicking a folder row opens the file menu (Reveal, Copy relative path, Rename, Delete);
   renaming it rewrites the open tab's absolute path and relative label, and deleting it closes
   those tabs and removes the folder from disk. Path remapping/deletion helpers are unit-tested.
53. A focused Playwright run opens `drafts.ts`, waits for the syntax pass, and asserts 100+ token
   spans with at least three distinct computed colors; clicking a tab then `⌘⇧[` cycles to the
   previous tab and `⌘W` closes it. `markdown.test.ts` covers table/task-list rendering, raw HTML
   neutralization, `javascript:` links and relative image deferral.
54. The same harness opens `README.md`, flips to the rendered Markdown view, finds the `h1`,
   13 tables, highlighted fences and a base64 screenshot loaded through `files.read`, then flips
   back to source. The packaged app repeats the heading/table check, so the bundled Markdown
   renderer is verified outside the dev server too.
55. A real turn runs `sleep 8`; while it streams, `⌘↵` delivers a second instruction, the
   transcript shows `Steer · delivered mid-turn` without aborting, and the agent writes
   `steer-proof.txt` before the turn settles.
56. The main e2e and a focused run both assert that a file written by the agent appears in the
   mounted `@pierre/trees` list without pressing Refresh; the sync is a `batch(add/remove)` on the
   live tree, so expanded folders and scroll position survive.
57. A focused Playwright run edits an existing file and creates a new one in two turns. The
   prompt's hover action shows `Restore 1`, the confirmation puts the first file back to
   `before-turn`, removes the created file, and clears both checkpoints. The same run asserts the
   transcript notice, so the restore path is proven end to end rather than only in unit tests.
58. A real turn calls `Agent`; the child session reads `package.json` with its own `read` tool,
   the card streams the subagent steps, and the final report (`pi-bot-buddy`) reaches the parent
   model. The child runs without plugin tools, so a delegated task cannot re-delegate.
59. A focused Playwright run makes two separated edits to one file, opens `⌘⇧G`, sees two hunk
   rows, reverts them one at a time, and asserts the file matches the original afterwards. The
   pure inverse-patch logic is also unit-tested for multi-hunk, deletion and trailing-newline
   cases.
60. A focused Playwright run creates a weekday automation from the overlay, presses `Run now`,
   and asserts the row reports `1 run` with its result, the run wrote a real session under
   `sessions/`, and that session id is returned by `sessions:list`. `automations.test.ts` covers
   interval/daily/weekday math across midnight and weekends, manifest-shaped sanitizing, and the
   service lifecycle (create, run, failure, workspace gating, pause/remove).
61. A focused Playwright run edits one line, drags three gutter rows in `⌘⇧G`, adds a comment,
   and asserts the annotation is pinned to the diff and listed. Closing and reopening the review
   restores the thread from plugin data, so it survives the overlay being unmounted. `Send to Pi`
   closes the review and the composer contains the path, line range, comment and the selected
   source lines.
62. A focused Playwright run asserts the `Projects` header owns exactly one action: an add-folder
   button drawn as an open folder (never a `+`), no worktree entry and no popover, while the
   session tree still lists both projects. Worktree creation stays on `/workspace.worktree`, and
   `git.test.ts` covers the branch slug (`Feat/Login Flow` → `feat/login-flow`, `../../etc/passwd`
   → `etc-passwd`).
63. An icon-label audit walks the home state, all settings and customize sections, every right
    panel, overlays, the composer, a real turn, the model/thinking menus, the file context menu
    and a hovered session row. Every icon-only control exposes a `title`, rendered by one shared
    bubble; an aria-label alone does not count, and controls that already print their label (model
    and theme chips, overview headers and metric tiles) carry none. A second focused run checks the shared
    bubble itself: one dark bubble in light themes, a raised-surface bubble in dark themes, both
    clamped inside the window and restored after the pointer leaves.
64. A focused Playwright run sends a `sleep 30` turn in conversation A, creates conversation B
    and finishes a full turn there while A still streams, then switches back: A's turn is still
    running, its bash tool card and final answer arrive, and B's transcript is intact after
    switching again. A relaunch then boots A cold from its session file. `SessionRuntime` is
    unit-tested for activation, re-keying and disposal.
65. A seeded transcript with two narrated tool calls asserts that only the final assistant
    reply renders a footer and copy action; the intermediate replies carry no chrome, so the
    tall blank band is gone. `isFinalAssistantText` is unit-tested.
66. A real turn writes three SVG deliverables. The result card lists them as three image tiles
    in one compact row (204px), excludes browser captures from the artifact count, and clicking a
    tile opens a framed viewer with paging arrows, `Esc` to close and the file title.
67. A focused Playwright run opens the Memory wiki from the rail, asserts the injected phrase
    reaches a real model turn, waits for the idle extractor to add a `source: auto` card under the
    current project's folder-name group, renames an entry in the detail pane and rewrites its
    body/category through the same form, writes a second fact through the `remember` tool, then
    disables `builtin.memory`: the rail button, command and prompt envelope disappear, a new
    session replies `NO-MEMORY`, and re-enabling restores the cards. Unit tests cover wiki
    metadata round-trips, legacy files, candidate parsing, secret filtering, digest scoping and
    candidate dedupe.
68. A focused Playwright run opens Settings, Customize and Memory from the rail and asserts each
    is an in-app page: it starts at the left edge below the 46px titlebar, fills the remaining
    width/height, and has no backdrop blur, dialog border, radius or shadow. From Memory, the
    project `AGENTS.md` renders inside the page; only its explicit open action closes the page and
    reveals the file tab.
69. A focused Playwright run starts a `sleep 15` turn in project A, switches to project B,
    finishes a separate turn there while A still runs, then opens A's session directly: the
    switch takes 7–117 ms, A's sidebar row keeps its running dot from B, the transcript lands on
    A with `slow done` and no `Turn interrupted` row, and reopening B is equally direct. The
    Overview panel follows the active project instead of the engine it left behind.
70. A focused Playwright run writes two conversations with real turns, reselects the first and
    asserts the IPC selection returns in ~5 ms and its transcript is visible in ~9 ms, with the
    stored model label instead of "unknown". It then sends a third prompt inside that paint window:
    the engine waits for its background boot, answers, and leaves no interrupted row.
71. A focused Playwright run has session A write `concurrency-check.txt` and sleep, then starts
    session B writing the same file: one warning toast names the file, the project header shows a
    warning marker whose tip points at worktrees, both turns finish, and no interrupted row appears.
72. Harness packages run through Pi's own loader with the real `qoder/dfmodel` gateway. The live
    tool list contains `Agent`, `ask_user_question`, `todo`, `mcp`, `process`, `ffgrep`, `fffind`
    and their siblings; a real turn calls `todo` three times and renders one compact card with
    the active step and `1/3`; `ask_user_question` opens the inline dialog, the Blue option is
    clicked, the tool returns `answer: "Blue"` and the card shows the Q&A; `ffgrep`/`process`
    produce their cards from the native Rust binary and a real `echo` run; disabling Todo removes
    the `todo` tool on the rebuilt session and re-enabling restores it.
73. Settings → General is app-scoped: the current project path, session file and active model were
    removed, and the duplicate Pi-resources summary is gone. Settings → Tools lists only the live
    agent tools. Customize → Extensions now owns the read-only profile inventory: six package
    roots plus local extension/skill/prompt/theme roots, with a note explaining that installing a
    package does not create files in the profile `extensions/` folder. A focused run asserts
    package roots = 6 and local extension files = 0 in an isolated profile.
74. An app-profile `mcp.json` (mode 600, never `~/.pi`) declares the Exa stdio server. The live
    session exposes `mcp__exa__web_search_exa`, `web_fetch_exa`, `agent_run` and the resource
    helpers; a real turn calls `web_search_exa` and returns the official Model Context Protocol
    specification page. The same session also lists every Harness tool (`Agent`, `todo`,
    `ask_user_question`, `process`, `ffgrep`, `fffind`) next to the native MCP tools.
75. A focused Playwright run seeds two projects, expands the inactive one and collapses the active
    one. Opening a conversation in the other project keeps both groups expanded, returning through
    the tree keeps them expanded, and the collapsed active group stays collapsed across refreshes.
    The `Projects` header lists no projects and owns a single add-folder button; a project row is
    the only switch surface. Evidence: `docs/evidence/185-project-expansion-persists.png`.
76. A focused Playwright run resizes a real window to 1440, 1100, 1000 and 1250 px: the sidebar
    folds first (1120 px), the inspector follows (1040 px), the chat column stays usable, both
    return past 1200 / 1100 px, the titlebar inspector toggle hides and restores without remounting
    the panel, and `setSize(600, 500)` is clamped to the 900 × 680 px minimum. Evidence:
    `docs/evidence/186-responsive-folded.png`, `docs/evidence/187-responsive-restored.png`.

77. Chat markdown renders through `@pierre/words` (WASM, CommonMark + GFM + footnotes) with
    incremental DOM patching, CJK-aware emphasis and one shared `@pierre/highlights` palette; the
    `highlight.js` dependency and its `.hljs-*` rules are gone. Mermaid fences render to SVG through
    Pele, colored by `--pele-*` theme variables, and an invalid diagram falls back to a code block.
    Inline and display math render as SVG while `$100` amounts stay text, and streaming text fades
    in over 180 ms instead of snapping.
    Focused Playwright runs assert the fenced block, localized copy button, table, hard breaks,
    multiple computed token colors, math SVG, dollar amounts as text, and both a flowchart and a
    quadrant chart with real widths.
    Evidence: `docs/evidence/280-words-markdown.png`, `282-words-mermaid.png`,
    `283-words-mermaid-flowchart.png`, `284-words-mermaid-quadrant.png`. `markdown.test.ts` covers
    single-newline hard breaks and skips fenced, table and indented code.

78. Selecting code in the Explorer floats a “Send to chat” action in both the read-only preview and
    the diffs editor. The snippet uses the workspace-relative path plus the selected line range
    (`` `demo.ts:2-3` ``), keeps the fence language, and is appended to the composer instead of
    replacing an existing draft. The popover reads the editor's own shadow selection and anchors to
    the caret end, and sending never mutates the editor selection. A focused Playwright run drags
    with the real mouse in both surfaces, checks the popover stays under the selection and near the
    caret, clicks it and asserts the composer text. Evidence: `docs/evidence/285-files-selection.png`,
    `docs/evidence/286-files-selection-editor.png`.

79. The Git panel manages repository structure inline. Worktrees list every checkout with its
    branch, short folder, current/main/detached/locked/missing badges and a dirty dot; creation
    offers either a fresh `worktree/<slug>` branch or checking out an existing local branch, and
    removal asks inline first (a dirty tree warns that uncommitted changes will be lost) before
    deleting the folder and its sidebar row. Submodules appear only when the repository has them,
    show the pinned short sha plus url or tag, and support per-row or bulk
    `update --init --recursive`, adding a new submodule and syncing urls. A focused Playwright run
    creates two worktrees, refreshes after touching a file, confirms the dirty removal, then adds
    and re-initializes a local submodule. Evidence: `docs/evidence/287-git-worktrees.png`,
    `docs/evidence/288-git-submodules.png`.

80. File rename is a rare action, so the preview header carries no dedicated button: double-click
    the file name or press `F2` to edit it inline, and the file tree keeps its context-menu entry.
    Clicking the preview now parks focus there so tab shortcuts work after a plain click, and the
    header pencil means "edit file" only. A focused Playwright run asserts the header has no rename
    action, renames `demo.ts` by double-click, re-enters rename with `F2`, and cancels with `Esc`.
    Evidence: `docs/evidence/289-file-rename-entry.png`.

81. Nested submodules keep their recursive shape: `submodule status --recursive` rows carry depth,
    nearest parent and a nested count; children reuse the same icon and text columns with an elbow
    marker, and the parent shows “1 nested”. Each row keeps its own
    initialized/modified/conflict/dirty state, including
    uninitialized nested entries. An update to the remote branch asks inline first (“moves the
    recorded commit from …”), then runs `update --remote --init --recursive`: the checkout follows
    the remote tip while the gitlink stays unstaged for review. A focused Playwright run adds a
    library with its own nested submodule, asserts depth 0/1 and the nested badge, advances the
    library branch, confirms the move and asserts the unstaged `M vendor/lib` change. Evidence:
    `docs/evidence/290-submodule-recursive.png`,
    `docs/evidence/291-submodule-remote-confirm.png`, `docs/evidence/292-submodule-remote.png`.

82. Escape unwinds one layer at a time. Page-level handlers now ignore
    `defaultPrevented`, IME composition and editable targets, so Escape inside a field can never
    close the page. Rename, plugin install, MCP, memory editor, provider editor and worktree forms
    each cancel themselves and keep the current page/panel open; two-step confirmations cancel
    first. The provider drawer listens on the document capture phase, so Escape still closes only
    the drawer after focus moves to its backdrop. A focused Playwright run exercises all six layers
    from both fields and backdrops, and asserts both the layer and its container survive. Evidence:
    `docs/evidence/293-escape-rename.png`, `docs/evidence/294-escape-plugin-form.png`,
    `docs/evidence/296-provider-drawer-esc.png`.

83. The file Markdown preview shares the chat renderer. Math and Mermaid now render through the
    same `@pierre/words` pipeline, Mermaid labels use the preview body size (12.5px) instead of
    Pele's 16px default, and the preview/source toggle keeps an identical button set so the
    control no longer shifts under the pointer. Tooltips now sit above or below icon buttons
    rather than beside them, so they cannot cover the next toolbar action. Evidence:
    `docs/evidence/295-markdown-preview.png`.

84. The file editor no longer outlines the active row. The `workbench` syntax theme is also
    registered as a Zed theme with `editor.active_line.background`, so `@pierre/diffs` paints its
    own full-row tint and the gutter follows it; the shell dropped its extra border and left accent
    bar. Both light and dark `--diffs-token-*` palettes are declared on the editor container, so
    tokens stay in sync with the read-only preview after an appearance switch. A focused probe
    asserts `[data-editor-active-line]::after` has no `box-shadow` in either appearance.
    Evidence: `docs/evidence/297-editor-line.png`, `docs/evidence/297-editor-line-dark.png`.

85. The image viewer handles long screenshots. Images at least 1.8× taller than they are wide now
    open at viewer width (92% for the sample) with vertical scrolling instead of overflowing the
    window; the stage scrolls both axes, and the toolbar exposes zoom out, a percentage that resets
    to actual size, zoom in, and fit-to-window. Keyboard `+` `-` `0` `1` and double-click toggle
    between fit and actual size. Normal images still open fully contained and are not upscaled past
    100%. A focused Playwright run asserts the long image stays within the stage width, scrolls to
    400 px, and grows on zoom, while Escape still closes only the preview.
    Evidence: `docs/evidence/298-long-image.png`, `docs/evidence/298-long-image-zoom.png`.

86. The file editor's caret lands on the clicked row again. The text surface carried an 8 px top
    gap while `@pierre/diffs` positions carets from `line.offsetTop + paddingTop`, and on the file
    surface that padding was read from the wrong ancestor as 0 — every caret drifted one gap
    upwards. The editor now zeroes `--diffs-gap-block` and leaves top spacing to the edit bar. A
    focused Playwright run clicks rows 1/4/8/11 and asserts the 20 px caret's `y` and height match
    the highlighted row exactly. Evidence: `docs/evidence/299-editor-caret.png`.

87. The reply-language `auto` label follows the interface language live. Switching the interface
    language only retranslated `t()` strings; `replyLanguageResolved` stayed at the snapshot taken
    when the panel opened, so an English UI still read "Follow interface language · 简体中文".
    The settings page now re-reads the snapshot after a locale change and repaints. A focused
    Playwright run switches to English with the panel open and asserts the auto option reads
    `Follow interface language · English` while the preference stays `auto` and resolves to `en`.
    Evidence: `docs/evidence/300-reply-language-follows-ui.png`.

88. Plugin inputs keep their focus state inside scroll containers. The shell's global
    `input:focus-visible` drew a 2px outline 2px outside every control, on top of the page's own
    accent border; inside `overflow:auto` lists such as per-model limits the right side was
    clipped. Plugin pages now use their own focus treatment (accent border on fields,
    `:focus-within` on search wrappers, an accent underline for palette-style rows), and only
    checkboxes/radios keep the shell ring. A focused Playwright run checks the per-model limit
    input, the theme search and the command palette and asserts the outline is gone while the
    accent state is visible. Evidence: `docs/evidence/301-input-focus.png`,
    `docs/evidence/302-search-focus.png`.

89. File preview and editor code reuse the terminal font family. The preset map and the
    bare-family/Nerd fallback resolution now live in `plugins/builtin/shared/fonts.mjs`, so the
    terminal and the file surface cannot drift; `.f-code`, Markdown code blocks and the
    `@pierre/diffs` editor (through `--diffs-font-family`) read `--font-terminal`. The files panel
    refreshes that variable from settings and remounts an open editor so caret metrics re-measure.
    The terminal also ignores partial settings events without a terminal patch (a layout change
    used to reset the font). Settings → Appearance now labels the block "Terminal & code" and
    explains the sharing, noting the size stays terminal-only. A focused run boots on SF Mono,
    checks preview, Markdown and the editor, then switches to JetBrains Mono live.
    Evidence: `docs/evidence/303-code-font.png`, `docs/evidence/304-terminal-font-note.png`.

90. Chat markdown and the file preview share one reading scale. Chat hard-coded 13.5 px/1.68 in
    `.markdown`, while the preview carried its own 12.5 px/1.72, a 21 px bordered h2 and 11 px
    code, so a README opened in the panel read like a different document. The scale now lives on
    `:root` as `--reader-size` / `--reader-line` / `--reader-code-size`; the preview drops its
    overrides and renders with the chat stylesheet, keeping only the terminal family for code at
    the panel's 13 px (editor line height 22 px, source view 13 px). Mermaid labels move from
    12.5 to 13 px to match chat diagrams, and a previewed table keeps chat's padding instead of
    stacking a second border. The focused run probes a `.markdown` node and asserts preview
    family, size and leading equal it, then checks preview code, source view and editor sizes.
    Evidence: `docs/evidence/305-file-preview-typography.png`.

91. A session restored lazily still shows Pi's slash commands. `listPiCommands()` bailed out to
    built-ins unless both the live session and the resource loader existed; a session selected
    from history boots with a preview loader only (skills/prompts/themes, no extensions), so
    `/skill:…` and prompt templates stayed hidden until the first prompt booted the session.
    The loader now contributes skills and prompts on its own, and extension commands join once
    the session starts. Unit tests cover the loader-only, session-only and empty cases.
92. MCP OAuth credentials now live in an encrypted file instead of the system keychain.
    `pi-mcp-adapter` stores OAuth tokens in the macOS Keychain by default, and every ad-hoc
    rebuild looks like a new app to macOS, so the first MCP connection asked for approval again.
    Startup now ensures `<profile>/agent/mcp-adapter.json` carries
    `settings.oauthCredentialStore: "encrypted-file"` (existing settings preserved, malformed
    JSON left untouched) and seeds a 32-byte key into the `0600` `secrets.json`, exported as
    `PI_MCP_ADAPTER_OAUTH_FILE_KEY`; tokens are written under `agent/mcp-oauth-encrypted/`.
    A key already present in the environment wins. Unit tests cover first seeding, preserving an
    existing config, malformed JSON and a user-supplied key. The key is stripped from the workbench
    terminal environment. Keychain entries written before this change are not migrated, so a
    server authorized earlier needs one re-login.
93. A turn keeps only its final reply. Commentary the model wrote between tool batches used to
    stay as ordinary messages after the turn finished, and the trailing text of a live turn could
    be mistaken for the final reply, showing the duration/token footer mid-turn. Grouping is now
    turn-aware: only the last assistant text of a settled turn is the reply, while earlier
    commentary, thinking and tool steps fold into one execution group that collapses to a single
    `Ran N steps` row when the turn ends. Streaming commentary stays visible and the footer waits
    for the turn to settle. A thought that follows a run joins that run instead of rendering as its
    own row. The grouping logic lives in `chat-grouping.ts`; unit tests cover thought merging,
    commentary folding, the live turn staying open and earlier turns settling first.
94. Standalone tool rows align with the run-group head and lose their icon frame. A single tool
    card did not share the `Ran N steps` 7px bleed, so its chevron sat 8px to the right, and the
    icon lived in a bordered 20px box that looked heavier than the group glyph. `.tool-head` now
    uses the same negative margin and `.tool-icon` is a borderless 16px slot with a 13px glyph;
    the `builtin.changes` diff card header (`.dc-head`) takes the same bleed.
    Cards nested inside a run keep that run's indent. The focused script measures both chevrons at
    the same x (350 = 350) and asserts the icon has no border and a 16px slot.
95. `Ran N steps` counts tool calls only; reasoning no longer inflates it. The group counter used
    to include thought steps while the Overview tile counts `kind: "tool"` items, so one turn could
    read "Ran 4 steps" beside "3 Tool calls". The header now uses the tool-call count, and a group
    with reasoning but no tools reads "Thought for X" instead of "Ran 0 steps". The focused script
    asserts the header number equals the Overview tool-call tile in the same turn.
96. A PNG produced by a bash command has no checkpoint, so the result card used to list only the
    accompanying HTML. The final reply's local image citation now becomes an artifact tile and
    an Overview artifacts row, while `/tmp` frames, `.workbench` captures, URLs and files outside
    the workspace stay excluded. The header counts every artifact (2 for an HTML plus a cited
    PNG), the web row says "Open in browser", the image says "Open in preview", and a lone image
    keeps the full-width centered frame. The focused script asserts the two counts, both labels,
    the full-width tile and the rail entries.
97. The shared image viewer is a framed panel over the app instead of a full-bleed black screen:
    a dimmed scrim closes on outside click, the header keeps the file name, zoom level and close,
    and file-backed images add save copy, reveal in Finder and open with the default app. The
    focused script measures the panel margins, closes with `Esc`, and the refreshed preview script
    still passes composer, message and long-screenshot cases.
98. Local images cited in a reply now render inline in the message instead of inside the result
    card. The same PNG used to appear twice — as the message image and as a card thumbnail — and
    the card mixed files and images inside one bordered list, so two deliverables were hard to tell
    apart. Inline images clamp to `max-width: min(100%, 720px)` / `max-height: 420px` and open the
    shared viewer on click; paths recognized as inline images are skipped by the result card, which
    keeps changed files plus artifacts that were not cited inline, and only switches to the
    artifact-only title when `changed === 0`. The focused script asserts one inline image, zero
    card images and a single changed file in the card.
99. The image viewer drops its redundant "Open in preview" action: the image is already shown in
    the panel, so jumping to the inspector adds nothing. The header keeps save copy, reveal in
    Finder, open with the default app and close. The tooltip layer is fixed too — it used to sit at
    `z-index: 120`, below the viewer scrim (160) and the maximized widget (1201), so toolbar bubbles
    were painted behind the panel; it is now mounted on `body` at `3000`. The focused script
    asserts the viewer has no preview entry and that hovering an icon puts the tooltip above the
    scrim, fully inside the window.
100. The viewer panel grows from 1180×820 to 1440×920 (100% when the viewport is smaller): posters
     and tall screenshots were squeezed into a frame that left them barely legible with wide empty
     margins. The fitting rules are unchanged — long images still fit width and scroll, everything
     else is shown whole first, and zoom or double-click still reaches the native size.
101. Result-card thumbnails no longer squeeze long images into a sliver: portrait deliverables
     (height / width > 1.2) crop to the top, a lone poster becomes a 360px-wide tile with a 320px
     preview and a bottom fade that hints at the rest, and the viewer still opens the full
     fit-width scrollable image. Single landscape images also cap at 420px centered (280px tall)
     instead of spanning a mostly empty row. The focused script asserts `object-fit: cover`, a tile
     width of at most 362px, and a scrollable viewer at native width.
102. The result card now shows the outcome before the trail: the image gallery sits above the file
     rows, so an HTML row no longer reads like a caption for the picture, and the gallery is a
     content-hugging panel centered in the card (520px max for a lone image) with symmetric margins.
     The viewer gains wheel zoom anchored at the cursor (bound to the stage only, so the page never
     moves) and click-drag panning with `grab` / `grabbing` cursors; keyboard and double-click zoom
     stay. The focused script asserts images precede rows, left/right margins differ by < 4px, the
     wheel raises the zoom level, and dragging changes the stage scroll offset.
103. The embedded browser's "fit to panel width" moved from the ⋯ menu to the toolbar: in a narrow
     panel a fixed-width page can now be scaled in one click, the desktop-site equivalent on a
     phone, instead of hunting for a menu checkbox; the pressed state and current ratio live in the
     tooltip. Guest pages also get an injected 9px scrollbar so the OS one no longer eats a dozen
     pixels. The default is still 100% (panel width is the viewport) and zoom stays per-tab. The
     focused script loads a 900px fixed-width page and asserts a 9px scrollbar, a CSS viewport that
     grows from 307 to 902 after fitting, and zero horizontal overflow.
104. Wheel zoom no longer shakes: the scroll correction ran in `requestAnimationFrame`, painting
     one frame with the new scale and the old scroll; the wheel listener was also rebuilt on every
     scale change, so events between commits read a stale closure, and the image size was rounded to
     whole pixels. It now reads the live scale from a ref, re-anchors in `useLayoutEffect` using the
     image-relative point under the cursor, and keeps fractional sizes. The script asserts the
     image-relative point drifts by less than 0.02 after zooming.
105. Opening pages from the embedded browser is consistent: `file://` no longer raises "Only http
     and https links open externally" and goes through `shell.openPath` to the default app, while
     `http(s)` still reaches the default browser. The address-bar icon and the artifact-row icon now
     share one label, "Open in default app". Annotations are no longer disabled by origin — Vercel
     and portless previews are usually deployments of the local code, so blocking them loses real
     value; the prompt carries the page URL and adds one line telling the model to say when the
     source is not in the workspace instead of guessing.
106. The reply footer became one quiet full-width line: a hairline separates it from the answer,
     the duration / token counts drop the monospace "terminal log" look for 11px UI text with
     tabular numbers, and copy / retry stay visible as low-contrast ghost icons on the right.
     Image tiles also stop repeating "Open in preview" in their footer — the thumbnail itself opens
     the viewer — and two to four images now share the card width instead of clustering in the
     middle. The script asserts the footer spans the reply (763px) and two tiles split the card
     (357px each).

Raw output: [docs/evidence/e2e-log.txt](docs/evidence/e2e-log.txt).
Packaged smoke output: [docs/evidence/packaged-smoke.txt](docs/evidence/packaged-smoke.txt).
Typecheck/lint/test/build output: [docs/evidence/checks.txt](docs/evidence/checks.txt).
Screenshots from the previous Carbon Ember default are archived in
[docs/evidence/archive/carbon-ember](docs/evidence/archive/carbon-ember) for reference; everything
below is captured from the current build with GitHub Light as the default.

### Evidence

| Default theme | Real Pi session + tool cards + artifact |
| --- | --- |
| ![Default](docs/evidence/01-default-theme.png) | ![Session](docs/evidence/02-real-session-tools-artifact.png) |

| Third-party plugin contributions | Custom theme + plugin UI + command |
| --- | --- |
| ![Plugin](docs/evidence/03-plugin-installed.png) | ![Theme](docs/evidence/04-custom-theme-plugin-active.png) |

| GitHub Light | GitHub Dark |
| --- | --- |
| ![GitHub Light](docs/evidence/66-github-light.png) | ![GitHub Dark](docs/evidence/67-github-dark.png) |

| Plugin removed cleanly | Packaged app |
| --- | --- |
| ![Removed](docs/evidence/05-plugin-removed.png) | ![Packaged](docs/evidence/06-packaged-app.png) |

![Change review overlay](docs/evidence/08-change-review.png)

![Dangerous command guardrail](docs/evidence/07-dangerous-command.png)

![Workspace file tree](docs/evidence/09-file-tree.png)

![Context attachment menu](docs/evidence/10-context-menu.png)

| Quick open file types | `@` menu file types |
| --- | --- |
| ![Quick open](docs/evidence/141-quick-open-file-icons.png) | ![Context menu](docs/evidence/142-context-menu-file-icons.png) |

![Queued prompt](docs/evidence/11-queued-prompt.png)

| Widget streaming | Compact inline card | Maximized card |
| --- | --- | --- |
| ![Widget streaming](docs/evidence/widget-streaming.png) | ![Compact widget](docs/evidence/171-widget-compact.png) | ![Maximized widget](docs/evidence/172-widget-maximized.png) |

| Read image preview | Collapsed run still live |
| --- | --- |
| ![Read image](docs/evidence/read-image-preview.png) | ![Collapsed running](docs/evidence/tool-run-collapsed-running.png) |

| Steps accumulating while running | Finished run summary |
| --- | --- |
| ![Accumulating steps](docs/evidence/56-timeline-accumulating.png) | ![Finished timeline](docs/evidence/57-timeline-finished.png) |

| Two conversations streaming at once | Switching back keeps the background turn alive |
| --- | --- |
| ![Parallel background](docs/evidence/120-parallel-background-running.png) | ![Parallel switch back](docs/evidence/121-parallel-switch-back.png) |

| Project A keeps running while project B is open | Direct jump back to another project's session |
| --- | --- |
| ![Cross-project running](docs/evidence/144-cross-project-running.png) | ![Cross-project switch](docs/evidence/145-cross-project-switch.png) |

| Extensions page with package roots | Todo-driven plan card |
| --- | --- |
| ![Extensions page](docs/evidence/168-customize-extensions-profile.png) | ![Plan card](docs/evidence/plan-todo-card.png) |

| Local third-party extension installed | Processes activity strip running a local server |
| --- | --- |
| ![Local extension](docs/evidence/extensions-installed-local.png) | ![Processes activity](docs/evidence/processes-activity.png) |

| Automations as an in-app page, not a modal |
| --- |
| ![Automations page](docs/evidence/automations-page.png) |

| Floating plan dock |
| --- |
| ![Plan dock](docs/evidence/plan-todo-dock.png) |

| Customize → Extensions: package roots and local profile resources |
| --- |
| ![Profile resources](docs/evidence/168-customize-extensions-profile.png) |

| Exa MCP search through the native MCP tools |
| --- |
| ![Exa MCP](docs/evidence/mcp-exa-search.png) |

| Inline extension dialog | Answer rendered in the ask card |
| --- | --- |
| ![Ask dialog](docs/evidence/harness-ask-dialog.png) | ![Ask card](docs/evidence/harness-ask-card.png) |

| Two-question questionnaire, one card | Answered tabs + multi-select |
| --- | --- |
| ![Questionnaire step 1](docs/evidence/agents-ask-question-1.png) | ![Questionnaire step 2](docs/evidence/agents-ask-question-2.png) |

| Parallel subagent fleet strip | Child conversation in the read-only drawer |
| --- | --- |
| ![Parallel agents](docs/evidence/agents-parallel.png) | ![Child conversation](docs/evidence/agents-chat-drawer.png) |

| Subagent card | Search + process cards |
| --- | --- |
| ![Subagent](docs/evidence/harness-agent-card.png) | ![Search and process](docs/evidence/harness-search-process.png) |

| Stored transcript paints before the engine boots |
| --- |
| ![Restored conversation](docs/evidence/146-session-restore-transcript.png) |

| Concurrent edit warning + project marker |
| --- |
| ![Conflict warning](docs/evidence/147-conflict-warning.png) |

![One aggregate token line per turn](docs/evidence/58-turn-usage.png)

![Intermediate replies stay compact, only the final reply carries copy](docs/evidence/122-assistant-intermediate.png)

| Three image deliverables in one compact row | Framed image viewer |
| --- | --- |
| ![Result image tiles](docs/evidence/123-turn-result-image.png) | ![Image lightbox](docs/evidence/124-image-lightbox.png) |

| Memory grouped by project (rail → in-app page) | Automatic capture writes a wiki card |
| --- | --- |
| ![Memory wiki](docs/evidence/133-memory-wiki.png) | ![Automatic memory](docs/evidence/135-memory-auto.png) |

![The `remember` tool writes a second project fact](docs/evidence/136-memory-tool-write.png)

| Project-name groups and inline instructions | Editing in the detail pane |
| --- | --- |
| ![Project-grouped memory and AGENTS.md](docs/evidence/163-memory-instructions.png) | ![Memory editor](docs/evidence/162-memory-editor.png) |

| Settings is a page, not a dialog | Customize shares the same page shell |
| --- | --- |
| ![Settings page](docs/evidence/137-settings-page.png) | ![Customize page](docs/evidence/138-customize-page.png) |

| Memory page | `AGENTS.md` renders inline; open it in the file panel on demand |
| --- | --- |
| ![Memory page](docs/evidence/139-memory-page.png) | ![Inline AGENTS.md](docs/evidence/140-agents-in-app.png) |

![Browser screenshot followed by read: one image, one plain tool row](docs/evidence/browser-shot-dedup.png)

| Artifact gallery (outputs first) | Artifact opened from the gallery |
| --- | --- |
| ![Artifacts](docs/evidence/artifacts-panel.png) | ![Artifact preview](docs/evidence/artifacts-preview.png) |

![Workspace switcher](docs/evidence/43-workspace-switch.png)

![Sidebar collapsed from the titlebar toggle](docs/evidence/sidebar-collapsed.png)

![Empty state with recent conversations](docs/evidence/45-home-recent.png)

![Relaunch reopens the last conversation](docs/evidence/46-session-restore.png)

![Word-wrapped file preview](docs/evidence/47-file-wrap.png)

![Multiple file tabs with independent drafts](docs/evidence/67-file-tabs.png)

![Per-session composer draft restored after switching conversations](docs/evidence/68-session-drafts.png)

![File tree context menu](docs/evidence/69-file-menu.png)

![Syntax-highlighted file preview](docs/evidence/70-syntax-highlight.png)

![Steering a running turn](docs/evidence/71-steer.png)

![Rendered Markdown preview](docs/evidence/72-markdown-preview.png)

![Agent-written file appears in the mounted tree](docs/evidence/73-live-file-tree.png)

![End-of-turn result card with file stats, a page artifact and undo](docs/evidence/84-turn-result.png)

![Delegated child agent with its own tool run and report](docs/evidence/75-subagent.png)

![Reviewing and reverting one hunk at a time](docs/evidence/76-hunk-revert.png)

![Scheduled automation with run-now and inline result](docs/evidence/77-automations.png)

![Line-range review comment pinned to the diff](docs/evidence/78-review-comments.png)

![Syntax-highlighted file editor with a dirty marker](docs/evidence/80-code-editor.png)

![Editor save returns to the highlighted preview](docs/evidence/81-editor-saved.png)

![Artifact rows show the containing folder relative to the workspace](docs/evidence/63-artifact-paths.png)

![Quick open with recent files and all files](docs/evidence/48-quick-open.png)

![Quick open search results](docs/evidence/52-quick-open-search.png)

![Composer action row wrapping at a narrow width](docs/evidence/53-composer-narrow.png)

![Slash menu listing Pi skills next to workbench commands](docs/evidence/slash-commands.png)

![Picking a skill parks it as a chip until the message is sent](docs/evidence/slash-skill-token.png)

![Session overview](docs/evidence/51-overview.png)

![Find in conversation](docs/evidence/49-find-in-conversation.png)

![Reading position restored after switching conversations](docs/evidence/50-scroll-restore.png)

![Editing a message and resending through rewind](docs/evidence/44-edit-resend.png)

![Collapsed plan row with the floating plan dock](docs/evidence/12-plan-card.png)

| Reply actions sit on the token-usage line | Message actions under the user bubble |
| --- | --- |
| ![Assistant copy and retry actions under the reply](docs/evidence/65-message-actions.png) | ![User message actions and token usage](docs/evidence/20-message-actions.png) |

![Hover timestamp on the prompt and total turn duration under the reply](docs/evidence/message-time-and-turn-duration.png)

![Interrupted turn with the retry row](docs/evidence/127-interrupted-turn-retry.png)

![Git panel](docs/evidence/14-git-panel.png)

| Customize · Plugins | Customize · Skills |
| --- | --- |
| ![Customize plugins](docs/evidence/16-customize-plugins.png) | ![Customize skills](docs/evidence/56-customize-skills.png) |

| Customize · MCP | Settings · Tools |
| --- | --- |
| ![Customize MCP](docs/evidence/17-customize-mcp.png) | ![Settings tools](docs/evidence/54-settings-tools.png) |

| Customize · Registry | Plugin installed |
| --- | --- |
| ![Registry with one-click install](docs/evidence/57-customize-registry.png) | ![Plugin slots and commands active](docs/evidence/03-plugin-installed.png) |

| Customize · Providers | New provider |
| --- | --- |
| ![Provider list with system and custom entries](docs/evidence/56-providers-page.png) | ![Provider form with protocol, key and model fetch](docs/evidence/57-providers-form.png) |

![Settings · Providers: capability marks, per-model context windows and the DEFAULT badge](docs/evidence/170-model-switch.png)

![Saved provider contributes its models to the live session](docs/evidence/58-providers-saved.png)

![Browser panel with CDP](docs/evidence/18-browser-panel.png)

![Independent browser tabs with per-page CDP targets](docs/evidence/61-browser-tabs.png)

![A responsive page staying at 100% inside the narrow inspector](docs/evidence/browser-fit-width.png)

![A fixed-width page scaled just enough to fit](docs/evidence/browser-fit-scaled.png)

![Screenshot trimmed to the page's main content](docs/evidence/125-browser-shot-content.png)

![Browser page actions menu](docs/evidence/browser-actions-menu.png)

![Picking a page element with size, color and font shown](docs/evidence/browser-annotate-pick.png)

![Annotation sent to the agent together with a page screenshot](docs/evidence/browser-annotate-sent.png)

![Comment capsule keeping its size in the narrowest inspector](docs/evidence/83-annotate-scaled.png)

![Local HTML file previewed in the embedded browser](docs/evidence/browser-file-preview.png)

![Artifact row offering Open in browser](docs/evidence/artifact-web-action.png)

![Inspector expanded to the whole window](docs/evidence/browser-panel-expanded.png)

![Full-screen panel with the collapsed conversation sheet](docs/evidence/browser-expanded-chat.png)

![Conversation sheet expanded over the page](docs/evidence/browser-expanded-chat-open.png)

![browser_navigate opens the panel and first page by itself](docs/evidence/64-browser-auto-open.png)

![Persistent PTY terminal](docs/evidence/19-terminal-panel.png)

![Independent terminal tabs](docs/evidence/60-terminal-tabs.png)

![Context meter and reasoning levels](docs/evidence/23-context-controls.png)

| Reasoning level beside the model | Narrow composer keeps every control separate |
| --- | --- |
| ![Reasoning level in the composer footer](docs/evidence/62-thinking-chip.png) | ![Narrow composer with reasoning and access chips](docs/evidence/62-thinking-chip-narrow.png) |

| Attachment menu | Text file inlined as context |
| --- | --- |
| ![Attachment menu](docs/evidence/36-attach-menu.png) | ![File attachment](docs/evidence/37-file-attachment.png) |

![Two-pane model picker with provider rail and thinking levels](docs/evidence/38-model-picker.png)

| Dedicated thinking level menu | Embedded browser page |
| --- | --- |
| ![Thinking level menu](docs/evidence/thinking-level-menu.png) | ![Browser page](docs/evidence/17-browser-panel.png) |

![Terminal font settings: 11px and Nerd Font](docs/evidence/33-terminal-settings.png)

| Layout switches | Island layout |
| --- | --- |
| ![Layout switches in Appearance](docs/evidence/70-layout-settings.png) | ![Island layout](docs/evidence/71-islands-layout.png) |

![All side panels hidden gives the conversation the full window](docs/evidence/72-layout-panels-hidden.png)

| Rail opens Customize | Jump back to the live tail |
| --- | --- |
| ![Customize plugins](docs/evidence/39-customize-plugins.png) | ![Jump to latest](docs/evidence/40-jump-latest.png) |

![Turn timeline with collapsed thinking and tool summaries](docs/evidence/41-turn-timeline.png)

![Streaming bash output while the turn is running](docs/evidence/42-live-tool-output.png)

![Codemode runs a script by default](docs/evidence/codemode-default.png)

![Session history: rewind and fork](docs/evidence/24-session-history.png)

![Session-owned artifacts and previews in the inspector](docs/evidence/128-session-inspector.png)

![MCP server manager](docs/evidence/25-mcp-manager.png)

| MCP form editor | MCP JSON editor |
| --- | --- |
| ![MCP form](docs/evidence/mcp-form-editor.png) | ![MCP JSON](docs/evidence/mcp-json-editor.png) |

![Desktop notification settings](docs/evidence/26-notifications.png)

![Global search across sessions and files](docs/evidence/27-global-search.png)

![Cross-project session hit with project label](docs/evidence/59-cross-project-search.png)

![Search hit opened at the matched line](docs/evidence/28-search-open-file.png)

![Inline file editor](docs/evidence/29-file-editor.png)

![File saved from the inspector](docs/evidence/30-file-saved.png)

![Project-grouped session rows with pinned first](docs/evidence/68-session-rows.png)

![Session title on its own line with labelled icon actions](docs/evidence/66-session-actions.png)

![Session export and archive](docs/evidence/33-session-archived.png)

![Editable shortcuts](docs/evidence/25-shortcuts-settings.png)

![Palette opened with the rebound shortcut](docs/evidence/35-shortcut-palette.png)

![Image attachment in a real turn](docs/evidence/22-image-turn.png)

The packaged app is launched from `release/mac-arm64/Pi Workbench.app`; that run creates a file
through a real Pi session, renders the plugin diff card, and reverts it from the packaged binary.
The screenshot was taken from that build, not from the dev server.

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
