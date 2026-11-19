# Bundled runtime tools

`scripts/fetch-tools.mjs` populates this directory (automatically via `pnpm package` and
`pnpm dist`) with pinned, hash-verified builds for the packaging platform:

| Path | Contents |
| --- | --- |
| `bin/` | `rg`, `fd`, `node`, `npm`/`npx` shims, `duckdb`, and the `git` wrapper |
| `git/` | embedded Git 2.56.1 (dugite-native, git-lfs pruned to keep it ~22 MB) |
| `lib/` | npm, required by `npx` |

Everything here is gitignored. The app prepends `bin/` to `PATH` at startup, so Pi's grep/find
tools never download into `~/.pi`, local MCP servers can use `npx`, and the Changes panel keeps
working even when the host has no Git or Node installed.
