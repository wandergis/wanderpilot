# Generative UI

The conversation can host model-authored interface: charts, diagrams, SVG illustrations, small
interactive explainers. The model emits a plain HTML fragment through the `show_widget` tool and
Pi Workbench streams it into the transcript while the tool arguments are still being generated.
There is no schema layer; the fragment is ordinary HTML, CSS and optional JavaScript.

## Authoring contract

The tool description in `plugins/builtin/widgets/main.mjs` is the authoritative prompt. In short:

- Emit a fragment, never a full document: no `<!doctype>`, `<html>`, `<head>` or `<body>`.
- Order matters for streaming: `<style>` first, then markup, then optional `<script>`.
- The card supplies `title`; do not repeat it as an in-widget heading.
- Use host tokens instead of hard-coded colors: `--color-text`, `--color-text-muted`,
  `--color-text-dim`, `--color-border`, `--color-panel`, `--color-panel-raised`,
  `--color-accent`, `--color-success`, `--color-warning`, `--color-danger`, `--font-ui`,
  `--font-mono`.
- Body text 14–16 px, labels at least 11 px. No emoji, gradients, neon or heavy shadows.
- Prefer hand-written SVG/CSS. Reach for a CDN library only when it earns its weight; the frame
  allows `cdn.jsdelivr.net`, `unpkg.com`, `cdnjs.cloudflare.com` and `esm.sh`.
- CSS `transform` overrides an SVG `transform` attribute. For animated nodes, keep positioning on
  a wrapping `<g transform="translate(...)">` and animate the child; never put both on one node.
- Canvas charts need explicit hex colors (canvas cannot read CSS variables) and a fixed-height
  wrapper.

## Streaming path

1. Pi streams `toolcall_delta` events; `createPiEventMapper` maps them to `tool-args-delta`.
2. `applyUiEvent` appends the delta to `ChatItem.argsText` (and fills the item name).
3. `plugins/builtin/widgets/ui/widget-code.mjs` scans that raw JSON and returns the decoded
   `widget_code` prefix even when the string is unterminated.
4. `ChatBlockModule.update` sends the prefix to a sandboxed iframe via `postMessage`.
5. Inside the frame, `morphdom` patches the previous render with `childrenOnly`, so focus, scroll
   position and already-initialized nodes survive each chunk. The frame walks the painted DOM and
   reports the actual content height in document coordinates, so a model-declared `min-height` with
   no visible content is trimmed instead of becoming empty space, and a scrolled frame still
   reports the full height instead of collapsing to the visible slice.
6. When execution ends, the frame runs the widget's `<script>` elements once, in order, awaiting
   external scripts.

A finished tool keeps `details.workbenchWidget`, so reopening the session re-renders the final
document without replaying the stream.

## Layout and actions

The inline card is capped at 760 px wide and 440 px tall. Content narrower than the preview is
centered horizontally; content taller than the cap scrolls inside the iframe, and the frame switches
its own overflow between hidden and auto after measuring the painted bounds. The settled card keeps
a 120 px floor so an almost-empty widget still reads as a card. While streaming the card is born at a
180 px stage with a three-line shimmer skeleton and then grows monotonically with the content, capped
at 440 px, with a 0.18 s height transition (disabled under `prefers-reduced-motion`) that gives the
growth its damped feel. It never shrinks mid-stream: a mid-parse chunk can temporarily measure
shorter, and following it down made the card flicker. The skeleton disappears on the frame's first
painted-markup message instead of on a height threshold, so repartial chunks cannot flash it back.
The frame follows its own bottom inside a 16 px band; an upward wheel/touch/key gesture or leaving
that band stops following until the reader returns to the end, so streaming never yanks a reading
user back down. The host never gives a short widget the full width of the transcript just because the
conversation column is wide. The iframe is named with `aria-label`, not `title`, so hovering the card
does not pop a "Widget preview" tooltip.
The card body carries no padding of its own: the 20 px inset around the rendered content lives on
the frame's `#root`, so the scrollbar tracks the card's inner edge. The screenshot replay loads the
same frame document, which keeps the four-side whitespace in the copied image.
The frame document must not set `overscroll-behavior` on `html`/`body`: in the sandboxed opaque
iframe Chromium then swallows wheel input entirely. Edge overscroll chains to the conversation,
which is the platform default.

The card header exposes three actions:

- Maximize fills the workbench window. Short content is centered vertically and horizontally; tall
  content uses the available height and scrolls. `Escape` or a backdrop click restores the inline
  card.
- Screenshot replays the final markup in a hidden window at the inline card width, waits for
  `data-widget-scripts="done"` and a stable `scrollHeight`, then captures the whole document and
  writes the PNG to the system clipboard. Capturing the visible iframe would clip everything below
  the 440 px fold and bake in the scrollbar gutter.
- Export source saves a standalone HTML document, with the active theme tokens materialized into
  `:root`, through the native save dialog. The suggested filename comes from the widget title.

## Failure handling

Broken widget code is a model mistake, not a user-facing error. Before `show_widget` returns,
`validateWidgetScripts` compiles every inline classic script with `vm.Script` (compile only, no
execution). A syntax error becomes a tool error carrying the offending line and code frame, so the
agent fixes the fragment and calls the tool again inside the same turn. The transcript never shows
an error card.

Render-time failures (a missing DOM node, a failed CDN import, a runtime exception) are reported by
the frame over `postMessage` and logged to the app console only. The widget stays mounted so the
rest of the answer remains readable.

## Isolation

Widget code is model output and may be influenced by repository content, so it never runs in the
workbench document. The frame uses `sandbox="allow-scripts"` (an opaque origin, no
`allow-same-origin`), a meta CSP that denies everything except inline styles, the CDN allowlist
and data/blob images, and one-way theme tokens. It cannot read the workbench DOM, storage or IPC
bridge. This is a rendering boundary, not the tool-permission model: shell commands still run
with the user's full access as configured.

## Plugin surface

The feature itself is a plugin, not shell code:

- `plugins/builtin/widgets/main.mjs` registers the agent tool through `ctx.agent.registerTool`.
- `plugins/builtin/widgets/plugin.json` claims it with a `chatBlocks` entry, `standalone: true`
  (artifact stays outside the collapsed tool group) and `streamArgs: true` (receives partial
  arguments).
- `plugins/builtin/widgets/ui/widget.mjs` is an ordinary chat block using the public
  `mount`/`update` module contract.

Disable `builtin.widgets` and the tool disappears, the card falls back to the generic tool card,
and the rest of the workbench is unaffected. A third-party plugin can reuse the same primitives:
`argsText` for streaming, `update` for in-place rendering and `standalone` for artifact placement.
The widget uses `api.ui.copyScreenshot(rect)` and `api.ui.saveTextFile(input)`; both are host
services, so the sandboxed frame still has no direct clipboard, filesystem or IPC access.
