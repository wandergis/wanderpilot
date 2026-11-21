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
  of unstyled text, and nothing to licence. Headings are Georgia (macOS and Windows both ship
  it) with a serif CJK fallback, not a display serif — the earlier Instrument Serif read as an
  editorial masthead rather than a tool's page.
- Screenshots are linked from `docs/screenshots/`, which is tracked. They are captured by
  `node scripts/capture-landing.mjs` from a real build driving a real throwaway profile, not
  mockups. Four of them (04, 05, 06, 07) need a live model turn, so the script needs the
  bundled gateway — or `OPENAI_BASE_URL` — to be reachable.
- Copy is bilingual: `<span class="en">` / `<span class="zh">`, toggled by `document.documentElement.lang`
  from the nav switch. English is the default, matching the app.

## What belongs here

This page is for someone deciding whether to try the app. It answers "what does it
do for me" and "how do I get it" — nothing else.

**Keep out of it:** shortcuts, plugin manifests, slot names, file paths, install
commands, test counts, commit counts, architecture. Those belong in the repository
docs (`README.md`, `docs/`), which is a separate artifact. An earlier version of
this page listed all of it and read like a spec.

Sections, in order:

1. **Kernel** — the interface is plugins, all the way down (three numbered proofs)
2. **Generative UI** — no schema, streamed mid-argument, patched in place
3. **Built on Pi** — read-only integration, nothing forked, plus the dsh path
4. **How it works** — subagents, steering, plan, memory, reviewability, tools
5. **Download** — three platform placeholders

The ordering is deliberate: the differentiators come first, the familiar
capabilities last. A page that opens with "inline diffs and a terminal" describes
every AI coding tool on the market and says nothing about this one.

## Mobile

Checked at 375 / 390 / 412 / 768 / 1440 px with touch emulation. Three things
change below 820px: section heads drop the number gutter (a 2.75rem margin costs
more than the ordinal is worth on a phone), proof items stack the same way, and
the language pills grow to 44×36 so they are tappable. No horizontal overflow at
any width, in either language.

## Link previews

`og:*` and `twitter:*` tags point at `docs/screenshots/01-welcome-en.png`. Update
them if the hero screenshot is recaptured.

`og:image` is currently relative, which is enough to open the file locally but
does not produce a link preview: crawlers fetch the image from their own servers,
so it needs an absolute URL. `canonical` points at the repository for the same
reason — there is no deployed origin yet. See Deployment below for when to change
both.

## Deployment

`.github/workflows/pages.yml` publishes this page to GitHub Pages on every push
that touches `landing/`, the screenshots, the icons or the READMEs.

**It does nothing while the repository is private.** GitHub serves Pages from a
private repository only under an organization on Enterprise Cloud; a private
repository on a personal account cannot host Pages at all. The workflow guards on
`github.event.repository.private` and skips rather than failing, because the
alternative is a red check on every push that no code change can fix.

Two things to do when the repository becomes public:

1. Settings → Pages → Source: **GitHub Actions**. This is a one-time manual step —
   `GITHUB_TOKEN` has no admin scope, so `configure-pages` cannot create the site
   itself (`enablement: true` fails with "Resource not accessible by
   integration").
2. Make `canonical` and the `og:image` / `twitter:image` tags absolute again,
   pointing at the deployed origin. They are relative right now: fine for local
   preview, but crawlers fetch the image from their own servers.

The page is authored to open from disk, reaching README and the screenshots
through `../` because `landing/` sits one level below the repo root. Pages serves
exactly one directory with no parent, so the workflow rebuilds that same layout
flat in `_site/`: `index.html` at the top, the files it links to beside it at the
paths the page already asks for. Nothing in the HTML needs to know how it is
hosted.

To preview the deployed shape locally, build `_site/` the way the workflow does
and serve it from its root:

```bash
mkdir -p _site/docs/screenshots _site/build
cp landing/index.html _site/
cp README.md README.zh-CN.md _site/
cp build/icon.png build/icon-mac.png _site/build/
cp docs/screenshots/*.png _site/docs/screenshots/
python3 -m http.server -d _site 8000
```

## Downloads

The three platform buttons are marked "coming soon" and are `aria-disabled`. When
builds exist, turn each into an `<a href>` to the release asset and drop the
`is-soon` class.

The scratch profile and workspace live in the system temp directory and are removed at the end
of a run, so a capture leaves no trace in the repository apart from the PNGs it writes to
`docs/screenshots/`. Pass `--only=<file>` to regenerate a single shot, e.g.
`--only=11-usage`.
