# Changelog

All notable changes to WanderPilot. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The project has not cut a release yet; everything below is on `main`.

## [Unreleased]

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
  has shipped under the old name.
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

### Known limitations

- Packaged builds are macOS-only and unsigned.
- No auto-update.
- `deepseek-chat` and `deepseek-reasoner` are retired upstream; presets use the
  current ids.