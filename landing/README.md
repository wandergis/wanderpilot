# Landing page

Product page for WanderPilot. This is the marketing front door, not documentation.

```bash
open landing/index.html          # works straight from the filesystem
# or serve the repo root and visit /landing/index.html
python3 -m http.server 8099
```

- `index.html` holds all markup, CSS and the language switch script. No build step.
- **No webfonts.** The page has no `@font-face` and no `fonts/` directory: it uses the
  platform stacks in `--ui` / `--display` / `--mono`. That means zero font requests, no flash
  of unstyled text, and nothing to licence. Headings are Helvetica Neue (Segoe UI on
  Windows, Arial elsewhere), with the UI's own CJK face as fallback.
- Screenshots are linked from `docs/screenshots/`, which is tracked. They are captured by
  `node scripts/capture-landing.mjs` from a real build driving a real throwaway profile, not
  mockups. Four of them (04, 05, 06, 07) need a live model turn, so the script needs the
  bundled gateway — or `OPENAI_BASE_URL` — to be reachable.
- Copy is bilingual: `<span class="en">` / `<span class="zh">`, toggled by `document.documentElement.lang`
  from the nav switch. English is the default, matching the app.

## Style

Swiss print: one paper tone, one ink, one signal colour. Everything is in the `:root`
tokens at the top of `<style>`.

- Paper `#f1eee6`, ink `#14120e`. Signal red `--accent #c93a17` for the headline's
  second line, the primary button, links and code; blue `--ember #1c3fd6` for section
  numbers, the slogan, figure numbers and state labels.
- Headings are Helvetica Neue / Segoe UI at weight 600 with tight tracking; body copy is
  the system UI face. Corners are square (`--r: 2px`), screenshots carry one hairline
  border and no shadow.
- The hero is a three-row grid (`grid-template-areas`: `slogan mark` / `title title` /
  `sub side`): slogan left plus a large copy of the brand mark right, the full-width
  headline, then the sub copy with the action column. Below 1080px it becomes one column
  and the mark is hidden.
- The facts strip under the hero is the one solid ink block on the page (`background:
  var(--text)`, paper-coloured numerals). The mid-page CTA band uses `--canvas-deep`.
- Figures are numbered in the caption line: `Fig. 01` … `Fig. 04`, in `.figcap-id`.
- No gradients or glows. The only texture is the 2.6 % noise overlay on `body::before`.

Copy is written per language, not translated. The English and Chinese columns say the
same thing in different words and sentence lengths, and neither mirrors the other. No
slogans, triads or "not X, but Y" constructions; short sentences that state facts. The
earlier draft was full of those and got rewritten.

## What belongs here

This page is for someone deciding whether to try the app. It answers "what does it
do for me" and "how do I get it" — nothing else.

**Keep out of it:** shortcuts, plugin manifests, slot names, file paths, test counts,
commit counts, architecture. Those belong in the repository docs (`README.md`, `docs/`),
which is a separate artifact. An earlier version of this page listed all of it and read
like a spec. Two exceptions, both checked before a Download click: the one-row strip of
facts under the hero (30 built-in plugins, 16 UI slots, 25 themes, 0 telemetry, MIT) and
the five-line build-from-source block. When one of those numbers changes in the repo —
the `plugins/builtin/*/plugin.json` count, `UI_SLOTS` in
`packages/plugin-api/src/manifest.ts`, the theme JSON files — change it here too.

Sections, in order:

0. **Hero** — the `04-conversation.png` shot and the `Download for macOS` button,
   then the facts strip
1. **Kernel** — every panel is a plugin (three numbered proofs), then the Settings
   plugin list (`10-plugins.png`)
2. **Generative UI** — HTML written by the model, rendered while it streams, plus the
   live card that replays the widget above
3. **Built on Pi** — the SDK, read-only shared files, no fork, plus the dsh path
   (a mid-page CTA band follows this section)
4. **How it works** — subagents, steering, plan, memory, review, tools
   (`06-change-review.png`)
5. **Questions** — six short answers: API key, Pi setup, paid version, Windows and
   Linux, the unsigned build, and who it is not for
6. **Download** — platform buttons, then the five-line build-from-source block

The ordering is deliberate: the differentiators come first, the familiar
capabilities last. A page that opens with "inline diffs and a terminal" describes
every AI coding tool on the market and says nothing about this one.

Conversion: one primary action on the page (`Download for macOS`), repeated in the
hero, the nav, the mid-page band and the download block. Trust sits next to it —
MIT, zero telemetry and the source link are in the facts strip and beside the
download buttons — and the Questions section answers objections before they come up,
including who the app is not for. There is no pricing section because there is no
paid tier.

## Motion

Two pieces of motion, both added by the script and both off under
`prefers-reduced-motion: reduce` — the markup carries final state, so with no JS the
page reads the same.

- **The live card** (`.live`, in the Generative UI section) replays the cost widget:
  each row's bar grows to its `data-pct` and the cost / token figures count up. It
  starts when the block scrolls into view, loops every 4.6 s until it leaves, and
  the Replay button restarts it.
- **Scroll reveal**: blocks that start below the fold get `.reveal` in JS (never in
  the markup) and `.is-in` when they intersect, with a small stagger for siblings.

The hero plate keeps its one-shot `rise` keyframe; it is not part of the reveal.

## Mobile

Checked at 375 / 390 / 412 / 768 / 1440 px with touch emulation. Below 820px the
section heads drop the number gutter (a 2.75rem margin costs more than the ordinal
is worth on a phone), proof items stack the same way, the facts strip goes to two
columns without the rules between them, and the language pills grow to 44×36 so
they are tappable. No horizontal overflow at any width, in either language.

## Link previews

`og:*` and `twitter:*` tags point at
`https://wandergis.com/wanderpilot/docs/screenshots/04-conversation.png` — the same
shot the hero opens with. Update them if that screenshot is recaptured or the
deployed origin moves.

## Deployment

`.github/workflows/pages.yml` publishes this page to GitHub Pages on every push
that touches `landing/`, the screenshots, the icons or the READMEs. It is live at
`https://wandergis.com/wanderpilot/` (the account's custom domain).

**The build job is skipped when the repository is private.** GitHub serves Pages
from a private repository only under an organization on Enterprise Cloud, and the
workflow guards on `github.event.repository.private` rather than failing on every
push.

`canonical`, `og:url` and the `og:image` / `twitter:image` tags are absolute,
pointing at `https://wandergis.com/wanderpilot/` — crawlers fetch the image from
their own servers.

The page is authored to open from disk, reaching README and the screenshots
through `../` because `landing/` sits one level below the repo root. Pages serves
exactly one directory with no parent, so the workflow copies the same layout flat
in `_site/` and rewrites those `../` links to `./` as it copies `index.html`.
Nothing in the HTML needs to know how it is hosted.

To preview the deployed shape locally, build `_site/` the way the workflow does
and serve it from its root:

```bash
mkdir -p _site/docs/screenshots _site/build
sed 's#\.\./#./#g' landing/index.html > _site/index.html
cp README.md README.zh-CN.md _site/
cp build/icon.png build/icon-mac.png _site/build/
cp docs/screenshots/*.png _site/docs/screenshots/
python3 -m http.server -d _site 8000
```

## Downloads

The macOS button is a link to the latest release (Apple Silicon and Intel are
both in the release assets). Windows and Linux have no build yet — they stay
`aria-disabled` with `is-soon`; turn them into `<a href>` when a build exists.

The scratch profile and workspace live in the system temp directory and are removed at the end
of a run, so a capture leaves no trace in the repository apart from the PNGs it writes to
`docs/screenshots/`. Pass `--only=<file>` to regenerate a single shot, e.g.
`--only=11-usage`.
