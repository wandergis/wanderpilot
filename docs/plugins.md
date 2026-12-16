# Builtin Plugins

Every surface in the workbench is a plugin, including the ones that feel structural —
the activity rail, the session list, the file inspector, settings and themes. The list
below is what ships in `plugins/builtin/`; nothing here has a private API that a
third-party plugin cannot use.

Manifest field reference: [plugin-api.md](plugin-api.md). Contribution walkthrough:
[plugin-development-guide.md](plugin-development-guide.md).

## What ships

| Plugin | Contribution |
| --- | --- |
| `builtin.rail` | Leftmost activity rail: conversations, search, plus plugins/skills/MCP that each open their settings section |
| `builtin.sessions` | New-session row, project-first conversation tree (click a project to switch, chevron to disclose, cross-project open), create/rename/delete, remove a project from the list without touching disk or transcripts, a cross-project switcher with running/attention markers and fuzzy search, history overlay with rewind/fork, `Mod+N`, `Mod+Shift+H`, `Mod+Shift+O` |
| `builtin.workspace` | `Projects` header: project count and a single add-folder button; project switching lives in the session tree, `workspace.switch` / `workspace.open` / `workspace.worktree` |
| `builtin.files` | Artifact trail, workspace browser (`@` context provider), file preview with wrap, quick open (`Mod+P`), right panel |
| `builtin.git` | Branch tracking, staging, per-file diffs, commits, and recent commits that expand into author, file stats and the patch |
| `builtin.browser` | Sandboxed webview tabs, per-tab CDP tools, DevTools, screenshots |
| `builtin.terminal` | Multiple persistent PTY tabs (xterm.js), new/switch/close, Restart/Clear, font settings |
| `builtin.settings` | Rail footer entry plus an author avatar shortcut + seven settings sections: general, appearance, providers (the single provider surface: add/import/adopt native entries/edit/test/enable/remove plus grouped, searchable model catalogs and model rows that jump to their limits), tools, runtime, shortcuts, about (credits the author); `Mod+,` |
| `builtin.customize` | Full-window Customize page: plugins, skills, extensions and MCP with counts, search, enable/remove, a Form/JSON MCP editor and install forms, a plugin list whose primary label is the English manifest name with the localized name as a subtitle, a categorized Registry with one-click install and the same enable switch on installed entries, and a plugin error page whose Fix with agent action opens a repair session; `customize.plugins` / `customize.skills` / `customize.extensions` / `customize.mcp` |
| `builtin.themes` | 25 themes — seven written here (GitHub Light/Dark, Carbon Ember, Paper Ink, Tidepool, DSH Cyber Green, DSH Holo Parchment) and 18 curated ports of Catppuccin, Nord, Gruvbox, Tokyo Night, Dracula, Solarized, Everforest, Kanagawa, Rose Pine and Vesper — plus a searchable status-bar switcher spanning built-in, plugin and theme-file catalogs |
| `builtin.palette` | Command palette overlay, `Mod+K` |
| `builtin.search` | Session + workspace full-text search overlay (`Mod+Shift+F`) with project labels and cross-project open, plus in-conversation find (`Mod+F`) |
| `builtin.plugins` | `Manage plugins` command that opens Customize → Plugins; no separate visible surface |
| `builtin.plugin-dev` | The plugin-development skill bundle: the scripts and references an agent reads before writing a plugin (`plugin-look.mjs` for DOM inspection and screenshots, the contract walkthrough, the pack/install steps) |
| `builtin.models` | Context meter, reasoning levels and `Compact conversation`. It registers no provider — every model source goes through `builtin.providers` |
| `builtin.providers` | Provider engine behind Settings → Providers (and the first-run guide): four supported protocols, imports grouped by Pi / opencode with per-source switches, copy-on-import with provenance (native entries adopt into an editable copy, and an explicit "Sync from source" refreshes it), auto-fetched model chips with vision/reasoning flags, searchable provider glyphs, `128k`/`1m` token limits with preset chips and per-model overrides, and live re-registration; there is no separate provider page to keep in sync |
| `builtin.onboarding` | First-run three-step provider guide in packaged builds; the primary action opens the provider editor and the first saved provider becomes the default model |
| `builtin.changes` | Inline diffs, status-bar change chip, keyboard-driven review overlay, `Mod+Shift+G` |
| `builtin.plan` | Todo-driven collapsed plan card and the top-right floating plan dock |
| `builtin.delegate` | `Agent` conversation card for the bundled subagents package |
| `builtin.agents` | Subagent fleet strip above the composer (task, elapsed, tokens, tools, child transcript drawer) |
| `builtin.harness` | Bundled Pi packages (Subagents / Ask / Todo / MCP / Processes / Fast search / Image guard) and compact Ask / Process / Search / MCP cards |
| `builtin.processes` | Always-visible activity strip above the composer for the `process` tool: live list, combined output, start/stop/clear, bound to the active session; same width as the composer, with stdout and stderr sharing one color so ordinary access logs do not read as errors |
| `builtin.scripts` | Scripts card above the composer: scans `package.json` in the workspace root plus `workspaces` / `pnpm-workspace.yaml` packages, infers pnpm / npm / yarn / bun, and runs a script through the processes strip in that package's folder |
| `builtin.widgets` | `show_widget` agent tool: streamed HTML/SVG cards in a sandboxed iframe, painted-bounds sizing, 760×440 inline preview, maximize, clipboard screenshot and standalone-HTML export |
| `builtin.overview` | Overview environment rail: Session, Changes, Repository, Artifacts, Local servers, Usage |
| `builtin.usage` | Full-page usage dashboard read from Pi's own session files (no instrumentation): tokens, cost, throughput and cache hit rate across five ranges, a year-long heatmap, per-model speed, and breakdowns by model / provider / project / thinking level; a status-bar chip shows today's tokens; `usage.open` |
| `builtin.memory` | Persistent memory injected into the prompt envelope at send time: global and project scopes, automatic capture, a wiki-style card, and an in-app page without a modal; `memory.open`, `memory.add` |
| `builtin.automations` | Scheduled prompts that run unattended in their own Pi session, with run-now, inline results and an in-app page; `automations.open` / `.run` / `.create` |
| `builtin.plugin-dev` | Skill-only plugin that ships the `plugin-development` skill, so the agent can extend the workbench with new plugins (bootstrap development) |
| `builtin.presets` | Skill-only plugin holding skills that teach the agent to use the tools the app bundles: `data-analysis` covers `duckdb` for CSV/Parquet/JSON/Excel queries |
