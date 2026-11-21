# Naming

**Status: proposed, not adopted.** The app still ships as WanderPilot. A rename to Cairn was
applied, then reverted on the same day: two costs surfaced that were invisible when the name was
chosen, and both hit existing installs rather than new ones. The reasoning is kept because the name
itself still stands — what changed is the timing, not the argument.

Read this as a decision record for a rename that will be re-attempted deliberately, not as a
description of the current build.

## Why not "WanderPilot"

- **`Pi` names the harness, not the product.** Pi is the engine this app embeds. Any tool built on it
  would be called Pi-something, so the name guarantees collisions and reads as a wrapper around
  someone else's project rather than a thing of its own.
- **`Workbench` is a category, not a name.** Workbench, Studio, Deck, Lab: none of these carry
  recognition, and all of them are already taken several times over in developer tooling.
- **Five syllables and an awkward identifier.** `piworkbench` is not something anyone types, and
  `dev.piworkbench.app` is the kind of bundle id that betrays a placeholder.

## Why Cairn

A cairn is a stack of stones raised by hand. Nobody plans a cairn in advance: each person walking the
path adds one stone, and the pile becomes a marker that this route was walked and is walkable.

That is the product. It is not a suite with a roadmap; it is a personal tool that grows one chosen
capability at a time, and it exists because one person kept adding to it.

Concretely, it also holds up:

| Property | Value |
| --- | --- |
| Syllables | One. Says cleanly, types cleanly |
| Command name | `cairn` |
| Bundle id | `dev.cairn.app` |
| Conflict | No established developer tool by this name |
| Coupling | Names nothing about the harness, so replacing Pi later does not invalidate it |
| Icon | The scalloped badge already reads as a stone; the name makes that intentional rather than accidental |

## What the name commits us to

- **`dev.cairn.app` stays.** Changing a bundle id later makes macOS treat the build as a different
  application: separate preferences, a second Dock slot, no migration. This is the one identifier
  that is expensive to revisit.
- **The icon's stone silhouette stays.** A cairn is a pile, not a symbol; the scalloped badge is the
  closest a 1024 px mark gets to "stone" without illustration.
- **No harness name in the product.** "Pi" may appear in descriptions ("built on the Pi coding
  agent"), never as part of the product name.

## Why this is deferred

Two costs, both paid by people who already have the app installed:

- **Every existing profile appears to lose its data.** `app.getPath("userData")` is derived from the
  product name, so renaming moves the folder from `Application Support/WanderPilot` to
  `Application Support/Cairn`. Nothing is deleted, but on first launch the app looks freshly
  installed, and every user has to be told where their sessions went.
- **The bundle id is a one-way door.** Going from `dev.piworkbench.app` to `dev.cairn.app` makes
  macOS treat the build as a different application: a new Dock slot, a new preferences record, and
  every TCC permission re-granted from scratch — file access, screen recording, automation. The old
  build also stays installed and keeps its own copy of the data.

Neither is a reason the name is wrong. Both are reasons the change needs a migration release rather
than a rename commit.

## What a safe rename would need

1. Ship the rename and a profile-adoption step in the same build, so the first launch under the new
   name adopts the previous profile. (`legacy-profile.ts` did exactly this before it was removed —
   see the git history of `apps/desktop/src/main/` if it is needed again.)
2. Loosen the adoption guard from "the new folder is empty" to "the new folder has no sessions".
   A single launch under the new name writes `settings.json`, which makes the folder non-empty and
   skips adoption — that is exactly how the failure was first observed. This app has no such
   adoption step: it has never shipped under the old name, so there was nothing to migrate.
3. Announce the permission reset, since TCC re-granting is unavoidable.

## The one trap a rename sets

`app.getPath("userData")` is derived from the product name, so renaming the app moves the profile
folder: sessions, settings and plugin state all appear to vanish. Nothing is deleted — they are in
`~/Library/Application Support/<old name>/workbench`.

WanderPilot has no adoption step: it has not cut a release, so no install exists under the previous
name. Cairn would be the first name change with users behind it, which is why it is written up here
rather than applied as a rename commit.

## Scope when the rename is applied

### Changed

- `package.json`: `name` → `cairn`, `build.appId` → `dev.cairn.app`, `build.productName` → `Cairn`
- Every user-visible brand string: window title, titlebar, menus, About, session export, memory
  defaults, i18n catalogs (`EN_MESSAGES` / `ZH_CN_MESSAGES`)
- Built-in plugin manifests (`author`) and the settings UI
- Packaging scripts that resolve `release/mac-arm64/Cairn.app`
- Both README titles and every `docs/` page

### Deliberately unchanged

- **Workspace package names** (`@wanderpilot/desktop`, `@wanderpilot/plugin-api`). They are internal
  identifiers that never reach a user, and renaming them would touch every import and pnpm filter for
  no visible gain.
- **`docs/evidence/*.png`.** Those screenshots record the interface as it was at a point in time.
  Re-shooting them to erase an old name would falsify the record.
- **Test fixtures** that happen to contain the old string as arbitrary sample text. The assertions
  depend on the literal's offsets, not on the brand.
