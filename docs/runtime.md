# Runtime Dependencies

Pi Workbench runs the agent in-process, but a few capabilities still shell out to external
commands. This document explains which ones, what ships with the app, and how the app finds the
rest.

## What The Agent Needs

| Command | Used by | Shipped with the app |
| --- | --- | --- |
| `rg` | Pi's `grep` tool | yes (ripgrep 14.1.1) |
| `fd` | Pi's `find` tool | yes (fd 10.5.2) |
| `git` | Changes panel, worktrees, commit flows | yes (Git 2.56.1, dugite-native) |
| `node` / `npm` / `npx` | Local MCP servers configured with `npx` | yes (Node 24.22.3) |
| `duckdb` | Data analysis via the CLI | yes (DuckDB 2.0.0) |
| `bash` | Pi's `bash` tool and the terminal panel | no — uses the user's shell |

The `bash` tool and the terminal talk to the user's real shell, so the shell must exist. The app
does not ship a shell; that is the one dependency it cannot fake.

## Three Layers

1. **Bundled payload.** `pnpm fetch:tools` downloads pinned releases, verifies every SHA-256 and
   unpacks them into `resources/runtime`:

   ```text
   resources/runtime/bin   rg, fd, node, npm/npx shims, duckdb, git wrapper
   resources/runtime/git   embedded Git (GitHub Desktop's dugite-native build)
   resources/runtime/lib   npm, required by npx
   ```

   `electron-builder` copies the folder to `Contents/Resources/runtime`. At startup the app
   prepends `bin/` to `PATH`, so the agent resolves bundled tools first and Pi never downloads
   `rg`/`fd` into `~/.pi`.
2. **Login shell PATH.** A GUI app launched from Finder inherits launchd's minimal `PATH`, so
   Homebrew, nvm and user-installed CLIs are invisible even though they work in a terminal. On
   startup the app runs `$SHELL -ilc` once (falling back to `-lc`) and merges that `PATH` after
   the bundled directory.
3. **Detection and guidance.** Settings → Runtime probes every command, reports whether it came
   from the bundle, the system or nowhere, and shows an install hint when something is missing.

The merge order is `bundled → login shell → inherited PATH`, deduplicated while preserving the
first occurrence.

## Embedded Git

The Git binary is [dugite-native](https://github.com/desktop/dugite-native), the same embedded Git
GitHub Desktop ships. Two details make it work outside npm:

- `bin/git` is a small wrapper that sets `GIT_EXEC_PATH`, `GIT_CONFIG_SYSTEM` and
  `GIT_TEMPLATE_DIR` before exec'ing `git/bin/git`.
- `git-lfs` is a self-contained .NET app that accounts for ~123 MB of the 150 MB archive. The
  workbench never runs LFS, so `fetch-tools.mjs` prunes it and the embedded Git stays ~30 MB.

Git only links against system libraries (`libcurl`, `libz`, `libiconv`, CoreFoundation), so no
extra dylibs need patching.

## Payload Size

| Slice | Unpacked |
| --- | --- |
| `bin/node` | 117 MB |
| `bin/duckdb` | 63 MB |
| `bin/rg` + `bin/fd` | ~20 MB |
| `git/` (LFS pruned) | 30 MB |
| `lib/` (npm) | 17 MB |

The payload is ~250 MB unpacked and compresses to roughly 70–80 MB inside the DMG.

## Platform Notes

- `scripts/fetch-tools.mjs` currently pins macOS arm64 and x64 releases. Other platforms are
  skipped with a log line; Pi then falls back to its own `ensureTool()` download for `rg`/`fd`.
- `~/.pi` and `~/.agents` stay read-only. Bundling `rg`/`fd` is specifically to avoid Pi writing
  into `~/.pi/agent/bin` on first use.
- This is discoverability, not a sandbox. The app does not restrict which commands an agent can
  run; the dangerous-command guard is a separate UX interception.

## Verifying

```bash
pnpm fetch:tools                      # populate resources/runtime
node scripts/check-runtime-deps.mjs   # probe + settings panel, writes docs/evidence/71-runtime-deps.png
```

Expected probe output on a clean macOS host:

```text
runtime probes: rg=bundled fd=bundled git=bundled node=bundled npx=bundled duckdb=bundled bash=system
RUNTIME DEPS PASS
```

In the packaged app the same data is available from Settings → Runtime; the bundled directory is
`Pi Workbench.app/Contents/Resources/runtime/bin`.
