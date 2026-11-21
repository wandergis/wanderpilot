# Distribution And Source Protection

This document covers the macOS distributable: how it is built, what the protection layers actually
do, and where their limits are. It is intentionally explicit: Electron ships JavaScript, so there
is no configuration that makes a local app's code impossible to read.

## Commands

```bash
# Development build (unminified, no obfuscation)
pnpm build

# Local distributable: .app + DMG under release/
pnpm dist

# AES-256 encrypted DMG (the password is read from the environment)
DMG_PASSWORD='…' pnpm dist:encrypted
```

`pnpm dist` runs the full pipeline:

1. `pnpm build` — typecheck, build plugin UI bundles, build main / preload / renderer.
2. `scripts/stage-plugins.mjs` — copy builtin plugins into `.workbench/dist/plugins/builtin`,
   re-bundle every `main.mjs` with esbuild, bundle UI entries that still point at `ui/*.mjs`,
   rewrite the manifests to the shipped bundles, and copy themes / skills / data verbatim.
   `plugin.nls.json` is copied alongside the manifest so `%key%` placeholders still resolve
   inside the packaged app.
3. `scripts/obfuscate.mjs` — obfuscate the main bundle, the preload, renderer chunks ≥ 2 KB and
   every shipped plugin `main.mjs`; each output is parsed with `node --check`.
4. `scripts/dist.mjs` — `electron-builder --mac` using the locally installed Electron dist, so the
   build does not depend on a fresh download.

Artifacts:

```text
release/mac-arm64/WanderPilot.app
release/WanderPilot-0.1.0-arm64.dmg
release/WanderPilot-encrypted.dmg        # only with dist:encrypted
```

## Package Size

Current arm64 build: `.app` 667 MB, DMG 238 MB (UDZO/zlib). Finder reports the mounted image's
*capacity*, not the download size, so a larger mounted volume corresponds to the compressed DMG.

| Slice | Size | Notes |
| --- | --- | --- |
| Electron Framework | 232 MB | Chromium runtime plus helpers; not removable |
| `Resources/app.asar` | 112 MB | app bundles, Pi SDK, provider SDKs, Shiki, UI |
| `app.asar.unpacked` | 61 MB | native deps (`node-pty`, `recheck`, `@ff-labs`, Pi SDK) |
| Plugins | ~12 MB | builtin plugin bundles, themes, skills |
| `Resources/runtime` | 247 MB | bundled `rg`, `fd`, Node 24 + npm, Git 2.56.1, DuckDB 2.0 (see `docs/runtime.md`) |

Two trims keep this from drifting: `mac.electronLanguages` ships only `en`, `zh_CN` and `zh_TW`
(lproj resources drop from 57.7 MB to 2.3 MB), and the `files` globs skip `docs/`, `examples/` and
`CHANGELOG.md` inside `node_modules`. `recheck-jar` stays packaged on purpose: it is the fallback
behind `recheck-macos-arm64` for Pi's MCP regex-safety checks.

`asarUnpack` has to cover more than `.node` / `.dylib` files: a package loaded from
`app.asar.unpacked` resolves its bare imports from that mirror, and Node never looks back into
`app.asar`. `@ff-labs/pi-fff` is loaded from the mirror and imports `@ff-labs/fff-node`, which
imports `ffi-rs`; without `node_modules/ffi-rs/**` unpacked, the loader silently falls back to
`@ff-labs/fff-bun` and fails with `Cannot find module 'bun:ffi'`. Bun itself is not needed: the
bundled Node runtime plus `fff-node` is the supported path.

## Protection Layers

| Layer | What it does | What it does not do |
| --- | --- | --- |
| ASAR packaging | Packs app code into `app.asar`; `onlyLoadAppFromAsar` blocks loading from an unpacked `app` directory. | It is not encryption; `npx @electron/asar extract` still works. |
| Electron fuses | `runAsNode: false`, `enableNodeOptionsEnvironmentVariable: false`, `enableNodeCliInspectArguments: false`, `enableCookieEncryption: false`, `enableEmbeddedAsarIntegrityValidation: true`, `resetAdHocDarwinSignature: true`. Blocks the common `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` and `--inspect` bypasses and detects a modified asar. | A determined attacker can patch the binary or the asar and re-sign ad hoc. Cookie encryption is off on purpose: it makes macOS ask for Keychain access after every ad-hoc rebuild, and this profile already holds provider keys and session history in plain files, so it protected nothing that was not already readable. |
| Obfuscation | Renames identifiers and folds strings into a string array for the main bundle, preload, renderer chunks and plugin mains. Removes source maps from the package. | Raises the reading cost; it is not a cryptographic barrier and does not stop dynamic tracing. |
| Encrypted DMG | AES-256 image; the recipient must type the password before mounting. Protects the file at rest / in transit. | Once mounted and installed, the app's JavaScript is back on disk. |

The app also pins Shiki's lazy catalogs at build time and ships `preferredHighlighter:
"highlights"`, but that is a size decision, not a protection layer.

## Why Not Bytecode

`bytenode` / V8 bytecode only works for CommonJS modules. The main process must load
`@earendil-works/pi-coding-agent`, whose `package.json` exposes only an `import` condition. A CJS
main process therefore fails at startup with:

```text
Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: No "exports" main defined in
…/node_modules/@earendil-works/pi-coding-agent/package.json
```

We verified that path (CJS main + `build.bytecode`, producing `index.cjs` + `index.cjsc`) and
reverted it. Bytecode would require modifying or forking the Pi package, which the project
explicitly forbids. The renderer is Chromium JavaScript and has no bytecode path at all.

## Update Checks

The app does not install updates itself. `electron-updater` and Squirrel compare the
code signature of the running bundle against the downloaded one, and both sides are
unsigned here, so the comparison can only fail. `apps/desktop/src/main/updates.ts`
does the part that survives without signing: ask the release host for the newest
version, compare it, and open the download page.

**This requires a repository readable without credentials.** The check calls
`https://api.github.com/repos/wandergis/wanderpilot/releases/latest` anonymously. A
private repository answers 404 to anonymous callers — indistinguishable from a
repository that has never published a release. While the repository is private the
menu will always report "no release published yet", which is accurate but not
useful.

Three ways out, in order of effort:

1. Make the repository public. The releases API is then readable anonymously and
   nothing else needs to change.
2. Keep it private and publish releases to a public location (a small static JSON
   on GitHub Pages works), then point `WANDERPILOT_RELEASES_URL` at it.
3. Accept that the menu reports nothing and ship download links by hand.

## Targets

The release workflow builds **one artifact: macOS arm64**. Everything else is
configured but deliberately not run in CI, because this repository is private and
runner minutes are metered (macOS bills at 10x the Linux rate).

| Target | In CI | Config | Build locally |
| --- | --- | --- | --- |
| macOS arm64 | yes (`macos-latest`) | `build.mac` | `node scripts/dist.mjs` |
| macOS x64 | no | same block | needs a `macos-13` runner or an Intel Mac |
| Windows | no | `build.win` | `WANDERPILOT_TARGET=win node scripts/dist.mjs` on Windows |
| Linux | no | `build.linux` | `WANDERPILOT_TARGET=linux node scripts/dist.mjs` on Linux |

Adding a platform back to CI is two edits in `.github/workflows/release.yml`: a
matrix entry (`os`, `target`, `arch`, `artifact`) and its file globs under the
upload step. Nothing in the build scripts needs to change — they read
`WANDERPILOT_TARGET` and `WANDERPILOT_ARCH`.

**Cross-compiling does not work.** `node-pty` and the other native modules in
`asarUnpack` compile for the host, so each platform's artifact must be produced
on that platform. `scripts/check-native-arch.mjs` runs after packaging and fails
the build when a `.node` file does not match the target architecture — without
it, electron-builder's rebuild failure is only a warning and the app ships
broken.

## Signing And Notarization

The current build is unsigned. `electron-builder` logs `skipped macOS application code signing`
because no Developer ID identity is installed. Recipients must right-click the app and choose
Open, or clear the quarantine attribute themselves.

### Recipient instructions (unsigned arm64 DMG)

1. Open the DMG and drag `WanderPilot` into `/Applications`.
2. Do not double-click on first launch. Right-click (Control-click) the app and choose Open, then
   confirm Open in the dialog. Later launches work normally.
3. If macOS reports "damaged and can't be opened", the bundle carried a quarantine attribute.
   Clear it and open again:

```bash
xattr -dr com.apple.quarantine "/Applications/WanderPilot.app"
open "/Applications/WanderPilot.app"
```

4. On macOS 15 and later, if the dialog has no Open button, launch once, then go to System
   Settings → Privacy & Security and click "Open Anyway".
5. If the app is still killed on launch, ad-hoc sign it (no certificate needed) and retry:

```bash
codesign --force --deep --sign - "/Applications/WanderPilot.app"
xattr -dr com.apple.quarantine "/Applications/WanderPilot.app"
```

### No keychain access

The app never calls Electron `safeStorage`, so macOS never shows the "WanderPilot Safe Storage"
prompt. Plugin secrets (the optional gateway key) live in a `0600` `secrets.json`; provider keys and
session history are already plain files at the same permission level, so the keychain added a
prompt without adding a real boundary. The tradeoff is explicit: another process running as the
same user can read that file, and plugin code in the main process can always request its own
secrets. This is deliberate for a small unsigned distribution where every rebuild would otherwise
re-trigger the dialog.

MCP OAuth follows the same rule. `pi-mcp-adapter` defaults to the macOS Keychain, so startup pins
`settings.oauthCredentialStore: "encrypted-file"` in `agent/mcp-adapter.json` and exports a
per-profile 32-byte key from `secrets.json` as `PI_MCP_ADAPTER_OAUTH_FILE_KEY`; tokens land in
`agent/mcp-oauth-encrypted/`. An `PI_MCP_ADAPTER_OAUTH_FILE_KEY` already present in the environment
is left alone. Keychain entries written before this switch are not migrated — authorize that server
once more. Pi's built-in MCP never used the keychain: it keeps its tokens in `agent/mcp-auth.json`.

The current DMG is arm64 only. Intel Macs need an x64 build (`--x64` plus the matching
`resources/runtime` payload).

For a public release, provide a Developer ID Application certificate and notarization credentials:

```bash
export CSC_LINK=/path/to/developer-id.p12
export CSC_KEY_PASSWORD='…'
export APPLE_ID='…'
export APPLE_APP_SPECIFIC_PASSWORD='…'
export APPLE_TEAM_ID='…'
pnpm dist
```

`electron-builder` will then sign and notarize the app and staple the ticket to the DMG. This is
the only way to make Gatekeeper accept the app on another Mac without manual confirmation.

## Verification

The packaged app is verified from `release/mac-arm64/WanderPilot.app`, not from the dev server:

```bash
node .workbench/verify-dist.mjs
```

The check launches the packaged binary with a dedicated data directory, waits for `app-ready`,
asserts every plugin is active, fetches every contributed UI entry over `wander-plugin://`, opens
Settings and writes a screenshot into its scratch directory.

`scripts/smoke-packaged.mjs` drives the release build over the renderer CDP endpoint
(`--remote-debugging-port`) rather than Playwright's Electron channel: the packaged app disables
`enableNodeCliInspectArguments`, so `--inspect` is intentionally unavailable there.

Fuses can be read back from the binary:

```bash
npx @electron/fuses read --app "release/mac-arm64/WanderPilot.app"
```

The encrypted DMG is verified by mounting it with a throwaway password and detaching it again; the
password is never committed.

## Residual Risk

- A local desktop app cannot hide its logic from a motivated user. Treat obfuscation and fuses as
  speed bumps, not secrecy. Move genuinely sensitive logic to a service or a native binary if that
  becomes a requirement.
- Plugin code is intentionally unobstructed: third-party plugins are loaded as ES modules and can
  use the full plugin API. Do not ship secrets inside a plugin.
- The DMG password protects the image, not the installed app. Use it for transfer, not as DRM.

## References

- Electron fuses: https://github.com/electron/electron/blob/main/docs/tutorial/fuses.md
- electron-builder fuses integration: https://www.electron.build/docs/tutorials/adding-electron-fuses/
- electron-vite source protection (V8 bytecode + ASAR integrity):
  https://electron-vite.org/guide/source-code-protection
- bytenode limitations (bytecode is not encryption; pair it with obfuscation):
  https://github.com/bytenode/bytenode

electron-vite's recommended production approach is V8 bytecode plus ASAR integrity. This project
ships the ASAR integrity half plus fuses and obfuscation; the bytecode half is not compatible with
Pi's ESM-only package exports, and even upstream bytenode documents that bytecode alone is not
encryption.
