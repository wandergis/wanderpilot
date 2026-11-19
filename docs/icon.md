# App icon

The icon is a scalloped sticker badge holding a prompt caret, on a soft-field squircle.
`scripts/build-app-icon.mjs` is the single source of truth for every file under `build/`.
Regenerate with `pnpm icons:app`.

## What the mark has to say

`object + action + emotion`, reduced from the product rather than from its name:

- **Object** — a sticker, something you chose and stuck on yourself.
- **Action** — it is waiting for a command.
- **Emotion** — quiet and ready, not cheerful.

`>` is the product's real gesture: the app is a shell around a coding agent, and every session
starts with a prompt. The name "Pi Workbench" is deliberately absent — Pi is the harness, not the
product identity — so a π glyph was rejected before the first sketch.

## Construction

| Element | Value | Why |
| --- | --- | --- |
| Tile | squircle 824 x 824 inset 100px in the 1024 canvas, corner radius 185 | Apple's icon grid. Drawn edge-to-edge the icon looks larger than its neighbours in the Dock, because every other app leaves that margin |
| Field | flat colour plus one radial lift from the upper left | The lift stops the field reading as dead paint; it is not a second material |
| **No outer keyline** | — | A border is the first thing that breaks when the icon is resized or placed on a coloured surface. An earlier version had a 46px amber frame and it read as decoration at 128 px |
| Badge | scallop, base radius 300, 6 lobes, amplitude 20 | Organic silhouette distinguishes it from a plain rounded square; 6 even lobes stay even at 32 px where 8 turned gear-like |
| Badge edge | stroke in the field colour, 26px, plus one soft drop shadow | Reads as a sticker that was pressed on, not a hole cut out |
| Caret | two strokes from (622,512) to (470,384) and (470,640), width 96, round caps | One bold glyph; survives 32 px where a face did not |
| Content size | badge spans ~77% of the tile: base 360 + lobe 22 + half stroke 13 | At 65% the Dock still looked empty. 77% leaves an 11% margin, which is the floor before the lobes crowd the squircle corners |

Three rules came out of the earlier failures and are now fixed constraints:

- **The content fills the tile; the frame never does.** Every attempt that put identity in a border
  lost it at small sizes.
- **One glyph, not three features.** A brow, a sclera and a caret inside a 32 px tile merge into a
  blob. The caret alone reads.
- **Contrast must be structural.** Near-white glyph on deep pine is ~7:1; a dark brow on deep green
  was under 3:1 and vanished.

### Palette

| Role | Light | Dark |
| --- | --- | --- |
| Field | `#F6F4F1` | `#151F1A` |
| Field lift | `#FFFFFF` at 50% | `#3B5245` at 50% |
| Badge | `#23503B` | `#EDF1EC` |
| Glyph | `#F7F7F4` | `#1B3B2C` |
| Shadow | `#0B1A13` at 22% | `#000000` at 22% |

The dark tone inverts the badge rather than the hue, so both tones are recognisably the same object.

## Rejected directions

Recorded because the rejections carry the information, not the results.

| # | Direction | Approach | Outcome | Cause of death |
| --- | --- | --- | --- | --- |
| 1 | π as a workbench | vector | rejected | The name is generic; Pi is only the harness |
| 2 | Toolbox with an eye in the lid gap | image model | 64 | Face split across two planes; silhouette read as any storage app |
| 3 | Hermit crab in a spiral shell | hand vector | 54 | White sclera invisible on white; spiral seam became sub-pixel linework |
| 4 | Rounded block, socketed corner | hand vector | 62 | Plug and body merged in the silhouette test |
| 5 | π-shaped clamp | hand vector | 71 | Read as the letter C |
| 6 | Graft, slanted cut | hand vector | 55 | Read as a thermometer or a marker pen |
| 7 | Keyed block, three proportions | hand vector | 64 | A battery, camera or hard drive; no verb |
| 8 | Keyed block with an eye | hand vector | — | Tab plus eye read as a camera |
| 9 | Keyed block with an arm | hand vector | — | Arm read as a stray thumb at 32 px |
| 10 | One-eyed body, caret pupil | hand vector | 78 | Dock looked empty; the body had to become the tile |
| 11 | Body as tile | hand vector | 78 | Brow too low-contrast on deep green; the face smeared at 32 px |
| 12 | Pixel art, two grids | pixel grid | — | Crisp at every size, but stepped edges read as low-resolution artwork |
| 13 | Sticker badge behind a 46px amber keyline | vector | — | The border carried the personality, so removing it for size-adaptation took the personality with it |

An early silhouette test was also invalid for four rounds: `magick -fill black -colorize 100` paints
the background too. A silhouette must be rendered from geometry.

## Platform notes

- **The squircle is drawn, not clipped.** The path is the artwork, so nothing is anti-aliased twice.
- **The tile follows the macOS grid**, not the canvas: `translate(100,100) scale(0.805)` around the artwork, so the visible tile measures 824 x 824 with 100px clear on every side. Verified with `magick ... -trim`, which reports `824x824 offset +100+100`.
- Transparent outside the tile; no baked iOS corner mask anywhere.
- The 10-entry iconset is produced by `iconutil` and read by electron-builder via `mac.icon`.
- The development Dock icon uses `build/icon-mac.png`: `app.dock.setIcon` bypasses the OS icon
  pipeline, so it needs the shaped file.

### Files

| File | Use |
| --- | --- |
| `build/icon.svg` / `icon.png` | Light tone, packaged with the app |
| `build/icon-mac.svg` / `icon-mac.png` | Development Dock icon |
| `build/icon-dark.svg` / `icon-dark.png` | Dark tone for in-app surfaces |
| `build/icon.icns`, `build/icon.iconset/` | macOS bundle icon |

## Verification

| Size | Observation |
| --- | --- |
| 1024 | Lobe amplitude is even all the way round; the drop shadow reads as a contact shadow |
| 180 | Badge and caret fill the tile without touching the edge |
| 64 | Sticker edge still separates badge from field |
| 32 | Caret and badge silhouette both readable; this is the size that failed twice before |

## Known gaps

- **The sticker edge is weak on the light tone.** A white 26px stroke on a `#F6F4F1` field only
  reads because of the drop shadow. Raising the field's warmth or dropping the stroke would both
  change the character, so it stays as is until the icon is seen next to real neighbours in the Dock.
- **The mark says "prompt", not "extensible".** Nothing hints at plugins or a workbench. The keyed
  tab carried that meaning and turned the icon into a camera.
