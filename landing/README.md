# Landing page

Single-file marketing page for Pi Workbench, built from `README.md`.

```bash
open landing/index.html          # works straight from the filesystem
# or serve the repo root and visit /landing/index.html
python3 -m http.server 8099
```

- `index.html` holds all markup, CSS and the language switch script. No build step.
- `fonts/` carries the faces the app itself uses (IBM Plex Sans 400/500/600, IBM Plex Mono 400/500,
  Instrument Serif), copied from `@fontsource` so the page renders offline.
- Screenshots are linked from `docs/evidence/`; they are the app's own evidence captures, not mockups.
- Copy is bilingual: `<span class="en">` / `<span class="zh">`, toggled by `document.documentElement.lang`
  from the nav switch. English is the default, matching the app.

All numbers on the page come from the README: 20 builtin plugins, 14 UI slots, 3 themes, Electron
43.3.0, Pi SDK 1.5.2, 44 test files / 259 tests.
