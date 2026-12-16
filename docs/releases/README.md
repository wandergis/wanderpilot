# Release notes

Every version gets `docs/releases/vX.Y.Z.md`. `scripts/release-local.mjs publish`
refuses to publish without it — a version nobody wrote up is a version where
"what changed in 0.7.3?" has no answer.

## The reader

Someone who already uses the app and is deciding whether to update. Not a
changelog scraper, not a developer reading the diff. So:

- Lead with **what they will notice**. A file renamed in the build config is not
  a thing they notice.
- If it was a bug, say **what it looked like** before the fix. "模型列表不跟着变"
  is their experience; "`syncProvidersImmediately` 不重新注册" is not.
- Say **why the fix is right**, not just what it does. This is the part that
  makes notes worth keeping two versions later.

## Shape

```markdown
# vX.Y.Z

One sentence: what this release is about. No bullet list, no "various fixes".

## <What changed, as the user would describe it>

**症状**：what they saw. Concrete — numbers, the exact wrong value.

Why it happened. A short code fragment if the line itself is the bug; prose
otherwise. Explain the mechanism, not the commit message.

**修法**：what changed, and the trade-off if there is one.

## <Next change>

...

## 其他

- One line each for changes too small for a section.
```

### Rules

- `# vX.Y.Z` alone on the first line. The publisher strips it — GitHub already
  shows the version above the body.
- Headings are **behaviour**, not modules or file paths. `## 改了模型，列表不跟着变`
  ✓, `## providers 插件` ✗.
- Section order = **severity**, worst first. A crash before a typo.
- Measurements beat adjectives. `保存按钮 y=957-987 视口高 940` ✓, "按钮位置有问题" ✗.
- If a section needs more than ~15 lines, the fix is probably two changes; split it.
- `## 其他` is for one-liners only. If an item needs explaining, it gets a section.
- **No emoji, no "🎉", no "we're excited".** The tone is a colleague explaining
  what they fixed.
- Link to the issue when one exists: `closes #12`.

## What the publisher adds

`## Downloads` and the asset table are appended by `release-local.mjs`. Do not
write them by hand — they are generated from what was actually built, and a
hand-written table goes wrong the first time an arch is renamed.

## Disk

`build` keeps the newest **two** versions in `release/` and deletes the rest —
`scripts/keep-builds.mjs`, eight files and ~1.3 GB per version. Each artifact has
already been uploaded to its release by then, so the local copy is a
convenience: the previous version stays because that is what you install when
the new one misbehaves, and anything older is one `git checkout <tag> &&
build` away.

Nothing else in `release/` is touched: `plugins/`, the checksums and the update
manifest all belong to the current version.

## Language

Chinese, matching the app's default interface and the two notes before this
file. Code identifiers and error strings stay in their original form.