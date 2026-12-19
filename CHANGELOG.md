# Changelog

All notable changes to WanderPilot. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

From 0.7.0 on, each release also has user-facing notes (in Chinese, with the
before/after measurements) under [`docs/releases/`](docs/releases/).

## [Unreleased]

Nothing yet.

## [0.7.8] - 2026-12-16

### Fixed

- **Configured providers could disappear after reopening the app.**
  `plugin-state.json` was written with a plain `writeFile` (truncate, then write),
  and an unreadable file was read as "no settings" — which the next save then
  wrote back over the user's configuration. Writes are atomic now, the previous
  generation is kept as `.bak`, and a damaged file is moved to `.broken-<time>`
  instead of being discarded.
- **The composer showed `unknown/unknown`** when no provider was configured. The
  placeholder is filtered out at the boundary; the button reads 未选择模型 and the
  panel links to the provider settings.

### Added

- **Question cards can be collapsed** (362 px → 68 px; transcript 280 px → 574 px)
  so a widget or diff above can be read before answering. The selected option
  survives collapsing.
- **`pi-image-guard` is bundled**: images over 300 KB in tool results are
  re-encoded, undecodable images are replaced with a line of text, and history is
  trimmed against an image byte budget.

### Changed

- `release/` keeps only the newest two builds after a build.

## [0.7.7] - 2026-12-08

### Changed

- **GIS is gone from the plugin market.** It had already been dropped from the DMG
  in 0.7.6; `distribution: "release"` now also means "not listed in the registry".
  Install it from a zip file instead.

### Fixed

- The plan icon at the chat's top-right jumped to the right-hand panel when the
  window narrowed.
- The right-hand plugin slot left 64 px of empty space at the top.
- The plan panel needed scrolling after five steps; spacing was tightened.

## [0.7.6] - 2026-12-04

### Changed

- **GIS no longer ships inside the DMG** — it is a separate zip.
- Plugin download URLs point at the version tag.

### Fixed

- After an upstream renamed a model id, the picker jumped to another provider;
  startup model selection now stays inside the chosen provider and retries while
  providers are still registering.
- Editing a provider's models did not take effect until restart.
- Drag-selected features did not highlight on the map; plugin overlays could cover
  the settings page; dragging a panel flickered the map.
- The example plugin's Focus Lab preset pointed at a real local gateway.

## [0.7.5] - 2026-12-03

### Added

- **Tools are mounted per session**: a new session no longer carries every
  installed plugin's tools.
- **The capability strip moved to the welcome page** and is rendered by the host —
  one row for any number of plugins.
- The plugin market can install a zip file directly.

### Fixed

- Plugin names showed as `%plugin.name%`.
- Clicking Install gave no feedback.

## [0.7.4] - 2026-11-30

### Fixed

- The SSH file list's dates still wrapped after 0.7.3 — the date column was 1 px
  too narrow for `11/30 17:57`. Fixed at the cause this time.
- Two different builds shared one version number (ssh-deck 0.1.4).

## [0.7.3] - 2026-11-30

### Fixed

- **SSH Deck's Download never wrote a file** and still reported "saved".
- The date overlapped the download buttons.
- A horizontal scrollbar appeared under the sidebar.

## [0.7.2] - 2026-11-30

### Fixed

- Changing a provider's models did not update the list until restart.
- Saving an empty model list reported success, then the provider vanished.
- The save button in the provider form sat below the fold.
- Providers whose endpoint reports no model list fill it from the catalogue, and
  the editor says where the list came from.

### Added

- Install a plugin from a zip file in the app.

## [0.7.1] - 2026-11-30

### Fixed

- **The model list could show empty at startup** — a failed `getAvailable()` was
  cached as an empty list for 15 seconds.
- Onboarding treated people who had already configured a provider as new users.

### Changed

- Reproducible packaging.
- SSH Deck 0.1.1.

## [0.7.0] - 2026-11-30

### Added

- **Plugin market** (Settings → Plugins → Market): category groups, size and
  capability tags, per-card toggle, updates. One plugin = one zip, installed the
  same way for builtin and downloaded packages.
- **Browser panel**: no more device emulation — the page is as wide as the panel;
  the annotation box grows with its text.
- **SSH Deck**, the first package in the market.

## [0.6.2] - 2026-11-27

### Fixed

- **Escape no longer stops the running turn.** It only closes panels, which is what
  every surface in the app already used it for. Stopping a turn moved to `Cmd+.`
  (Windows: `Ctrl+.`) and a bare `Ctrl+C` — both opt-in, see below.
- **A tool card left spinning forever after an interrupted turn.** The card renders
  its spinner on `status === "running"` and nothing ever closed it, so one stuck row
  kept turning through every later turn. Interrupted tools now settle to `aborted`.
- **Cmd+A in a panel selected the whole application.** Panels are containers of DOM,
  not focusable widgets, so the shortcut fell through to the document default — it
  took the sidebar, the header and the chat with it. Applies to the file preview and
  source editor, the process output and the Git diffs.
- **A plugin whose UI failed to mount reported success everywhere.** The failure now
  writes to the plugin log, shows its message in the panel instead of a tooltip, and
  makes `plugin_reload` return an error instead of "brought its panel to the front".
- **The model chip under the composer showed the id** (`deepseek-v4.1-flash-1017`)
  while the picker showed the readable name. Endpoints that publish no display name
  now borrow the name another provider gives the same model.
- **A UI-only plugin failed to install with `ERR_MODULE_NOT_FOUND`.** The in-process
  loader skips a missing `main.mjs`; the worker imported it unconditionally.

### Changed

- **Stopping a turn with a keystroke is now a setting, off by default.** The stop
  button sits in the composer, and a shortcut that ends a turn is easy to hit by
  accident. Settings → Shortcuts turns on `Cmd+.` and a bare `Ctrl+C`; with text
  selected, `Ctrl+C` still copies.
- An interrupted turn leaves a line in the transcript saying it stopped, and whether
  a running tool was cut short.

## [0.6.1] - 2026-11-27

### Fixed

- **Typing English in a Chinese input method sent the annotation instead of
  inserting it.** The comment box guarded Escape with `isComposing` but not Enter,
  so accepting a candidate committed the note. Both keys now share the guard.
- **Annotation messages sat bare at the far left.** They carried a class that
  stripped the bubble's padding, border and background, and the row was pinned
  left unconditionally. Collapsed, they now use the same bubble and right-hand
  axis as any other user message; expanding still goes flush left and full width,
  which is what the selector list needs.
- **Clicking a page marker now reopens the note for editing, visibly.** The edit
  path already worked — it was just unreachable by discovery, because the badge
  carried no title and no button semantics.

### Changed

- **The inspector's width ceiling moved from 900 to 1400, or 68% of the window.**
  900 was the previous raise from 680, and had itself become the fixed wall: at
  1792px the panel stopped at exactly 50%, at 2560px at 35%. Measured on a 1792px
  window, the drag limit goes from 903px to 1114px while the chat column keeps
  678px.

## [0.6.0] - 2026-11-27

### Added

**`models.dev` catalogue, bundled.** Model capabilities used to be guessed from
the name, which got models wrong in both directions. The full catalogue now ships
with the app (120 KB, 2810 models) and is consulted first; name patterns are only
the fallback. It is refreshed by `catalog:update`, which `release:local` runs
before every build, so a build never carries a stale copy.

**Sessions have a short id and a start time.** Two sessions named the same thing
were indistinguishable. Each row now carries a `xxxx-xxxx` id derived from the
UUID, its start time when it differs from the last, and — new in this release —
the row is searchable by that id.

**Session titles are generated.** A session used to be titled with the user's
first message verbatim, which made every row a paragraph. The engine now asks the
model for a name when the first turn ends. The sidebar and the usage page read it
through the same path, so they cannot disagree.

**The plugin-development skill ships design judgment.** `references/visual.md` is
new: hard acceptance checks, the questions to answer before laying anything out,
the defaults worth knowing you are choosing, and how to find problems in your own
work. `references/example.md` no longer hands out CSS — structure and requirements
are written out, the styling is left to the author.

### Changed

- **The rail's plugin and extension icons were swapped.** They had drifted into
  two clusters of small squares, indistinguishable at 18px.
- **The composer's context pill lost its text at narrow widths** — it is the one
  label that carries a number, so it stays; the workspace name gives way instead,
  and the model name gets *more* room than before rather than less.
- The model picker's right-hand column shows the second-level provider (the
  sub-provider under a gateway) instead of repeating the gateway's name.
- Disabled providers keep their row in the settings list. Previously a disabled
  provider contributed no models and so vanished, and re-adding the same id was
  refused as a duplicate.
- The overview panel insets its content; rows no longer touch the divider.

### Fixed

- **Prices are recorded.** Gateway `/v1/models` pricing is mapped onto the
  engine's cost fields, so a turn reports what it cost instead of `0`.
- **Every field in a `/models` response is read**, not just the id and name.
- **Context windows print as `256k`, not `262144`.** The formatter only knew
  decimal sizes, so every power-of-two window fell through unformatted.
- **Preset models carry their capability glyphs.** Presets rarely declare vision
  or reasoning, so the chips were blank; they now go through the same catalogue
  lookup as everything else.
- **A stored capability no longer shadows the catalogue.** A value is kept only
  when it claims *more* than inference does, so five Alibaba models stop being
  frozen at text-only.
- **The usage table ranks by tokens, not cost**, and its "most expensive session"
  label now matches the sidebar's — both read `session_info`.
- **The image lightbox sits below the report layer**, so a toast cannot be hidden
  behind it. All overlay z-indices now come from tokens.
- **Chat scrolls to the bottom after sending.** `maxDepth` capped the tree walk at
  six levels, so a deep answer left the last turn above the fold.
- **Freehand annotation stayed a line instead of the drawn path** — it read a stale
  `markPath` ref.
- **A reloaded plugin left its old tools registered**, so the next run hung and
  Stop did nothing.
- **The backtick lint rule never fired on layout-only stylesheets.** It required
  the literal `display:` in the file; a stylesheet that only set padding or height
  was skipped entirely.

### Added (tooling)

- **`check-plugin-docs`** — every `api.*` reference and every host `var(--token)`
  in the plugin docs is resolved against `types.ts` and `styles.css`. Written after
  two doc bugs shipped in one day: `var(--radius)`, which is defined nowhere, and
  `api.ui.clipboard(text)`, which is an object, not a function.
- **`check-untranslated`** — flags English assigned to `textContent`, `innerHTML`,
  `title`, `placeholder` and `aria-label`.
- **`check-alignment --self-test`** — feeds the checker inputs that must fail.
  The first version of that self-test called the scan directly and passed with the
  gate deliberately broken; it now runs through the same function `main()` uses.

## [0.5.1] - 2026-11-26

### Added

- **Provider config written by another agent is imported at startup.** A config
  file dropped into the app data directory is picked up without a manual step.
- **Onboarding offers a second route** — copy a prompt into your own agent and let
  it write the config for you.
- Browser annotations: the input box has a "send now" action, annotated elements
  keep a faint dashed outline, and the freeze region narrowed to the input.

### Changed

- **Model probing runs once per app run**, not every time the settings page opens.
- Background probing no longer rewrites model config; capability glyphs are all
  drawn in the accent colour.
- **The built-in gateway was removed.** Providers are the only source of models.

### Fixed

- **An undefined variable made browser annotation injection fail wholesale.**
- The `image-rules` and `memory` vitest aliases were missing, so 18 tests had been
  silently skipped.

## [0.5.0] - 2026-11-26

### Added

**Usage page** — tokens, cost, throughput and cache hit rate across every stored
session, read from Pi's own session files. Five time ranges (today, 24h, 7d,
30d, all) drive one page; the chart's bucket width follows the range and every
bucket is drawn even when empty. Includes a year-long activity heatmap, a
per-model speed table, and breakdowns by model, provider, project and thinking
level. A status-bar chip shows today's token total and opens the page.

**Provider presets** — eight ready-made entries covering Alibaba Cloud (Coding
Plan, Token Plan, pay-as-you-go), Zhipu (mainland, coding plan, global) and
DeepSeek (OpenAI and Anthropic endpoints). Picking one fills the base URL,
protocol and model list, so only a key is needed.

**Gateway pricing** — model prices from `/v1/models` are now mapped onto the
engine's cost fields, so turns record what they actually cost instead of zero.

### Changed

- **Renamed to WanderPilot** (from Pi Workbench): package names, the
  `WANDERPILOT_*` environment variables, the app id and the `wander-*` URL
  schemes all carry the new name. No compatibility aliases are kept — nothing
  shipped under the old name.
- **Usage is a full page**, not a dialog: the tables and chart need the width.
- The first-run screen leads with `Wonder. Wander. Ship.` instead of naming the
  underlying engine.

### Fixed

- **Gateway provider was silently lost at startup.** The engine snapshots plugin
  providers once; a provider registered after that snapshot was never read, so
  the gateway's models only appeared after re-saving credentials. Activation now
  awaits registration with a deadline.
- **MCP servers could be created but not edited.** Each row has an edit action
  that repopulates the form, and renaming drops the old key instead of leaving
  the server stored under two names.
- **Editing or toggling an MCP server erased its `env`, `headers` and
  `timeout`** — the list never returned them, and saving rewrites the whole
  entry.
- **The status-bar usage counter never moved.** It polled once a minute while
  the service cache expired after five seconds, so new turns were invisible for
  up to a minute.
- **The chart recorded sub-cent amounts as `$3e-9`.** Pi's cost fields are per
  million tokens and divide by 1e6 internally; the gateway's per-token prices
  were being passed through unscaled.
- **The browser preview went blank on wide pages.** Fit-to-width clamped the
  zoom to Chromium's 25% floor and applied it anyway, drawing nothing; it now
  refuses and says why.
- **Overview section icons were visually uneven** — a single element size
  against glyphs that fill 40–79% of their viewBox.
- Nested subagent lifecycle events (new in `pi-subagents` 0.26.2) no longer
  appear as top-level rows in the agent strip.

### Upgraded

- Pi SDK 1.5.2 → 1.6.0.
- `@tintinweb/pi-subagents` 0.26.0 → 0.26.2, `@aliou/pi-processes` 0.13.6 →
  0.13.7.

## Known limitations

- Packaged builds are macOS-only and unsigned.
- No auto-update.
- `deepseek-chat` and `deepseek-reasoner` are retired upstream; presets use the
  current ids.

[Unreleased]: https://github.com/wandergis/wanderpilot/compare/v0.7.8...HEAD
[0.7.8]: https://github.com/wandergis/wanderpilot/compare/v0.7.7...v0.7.8
[0.7.7]: https://github.com/wandergis/wanderpilot/compare/v0.7.6...v0.7.7
[0.7.6]: https://github.com/wandergis/wanderpilot/compare/v0.7.5...v0.7.6
[0.7.5]: https://github.com/wandergis/wanderpilot/compare/v0.7.4...v0.7.5
[0.7.4]: https://github.com/wandergis/wanderpilot/compare/v0.7.3...v0.7.4
[0.7.3]: https://github.com/wandergis/wanderpilot/compare/v0.7.2...v0.7.3
[0.7.2]: https://github.com/wandergis/wanderpilot/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/wandergis/wanderpilot/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/wandergis/wanderpilot/compare/v0.6.2...v0.7.0
[0.6.2]: https://github.com/wandergis/wanderpilot/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/wandergis/wanderpilot/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/wandergis/wanderpilot/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/wandergis/wanderpilot/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/wandergis/wanderpilot/releases/tag/v0.5.0