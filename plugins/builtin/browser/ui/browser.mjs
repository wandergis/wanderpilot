import { iconSvg } from "@wanderpilot/plugin-api/icons";
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CodeXml,
  Ellipsis,
  ExternalLink,
  Globe,
  Maximize,
  Minus,
  Monitor,
  PanelTop,
  Plus,
  RotateCw,
  Smartphone,
  SquareDashedMousePointer,
  Tablet,
  Trash2,
  X,
} from "lucide";
import { browserSessionKey, sameWorkspace } from "./scope.mjs";
import { EN, ZH_CN } from "./locales.mjs";
import { selectRegion } from "./region-select.mjs";

// lucide glyphs, not hand-drawn. The old map drew the same few shapes three ways —
// two chevron angles, two circular arrows, a minus and a plus at a heavier weight —
// across three viewBoxes (16/20/24) and four stroke widths, so neighbouring buttons
// in one toolbar had visibly different optical weights.
//
// Sizes are the old `width` values, untouched. This map is not one toolbar: a 10px
// tab close sits next to a 22px empty-state globe, and flattening both to a single
// number would resize controls instead of restyling them.
const ICONS = {
  back: iconSvg(ChevronLeft, { size: 14 }),
  forward: iconSvg(ChevronRight, { size: 14 }),
  reload: iconSvg(RotateCw, { size: 13 }),
  external: iconSvg(ExternalLink, { size: 13 }),
  devtools: iconSvg(CodeXml, { size: 13 }),
  globe: iconSvg(Globe, { size: 22 }),
  plus: iconSvg(Plus, { size: 12 }),
  close: iconSvg(X, { size: 10 }),
  zoomOut: iconSvg(Minus, { size: 12 }),
  zoomIn: iconSvg(Plus, { size: 12 }),
  fit: iconSvg(Maximize, { size: 13 }),
  menu: iconSvg(Ellipsis, { size: 14 }),
  devicePanel: iconSvg(PanelTop, { size: 13 }),
  deviceDesktop: iconSvg(Monitor, { size: 13 }),
  deviceTablet: iconSvg(Tablet, { size: 13 }),
  devicePhone: iconSvg(Smartphone, { size: 13 }),
  up: iconSvg(ChevronUp, { size: 11 }),
  down: iconSvg(ChevronDown, { size: 11 }),
  check: iconSvg(Check, { size: 11 }),
  reset: iconSvg(RotateCw, { size: 12 }),
  annotate: iconSvg(SquareDashedMousePointer, { size: 14 }),
  trash: iconSvg(Trash2, { size: 12 }),
  // Sized by `.b-annotate-send svg` (12px) rather than by an attribute.
  send: iconSvg(ArrowUp, { size: 12 }),
};

/**
 * Guests ship their own (or the OS) scrollbars. Inside a narrow panel they eat
 * 15px of width and look heavy, so thin the root scroller only; pages that style
 * inner scrollers keep their own look.
 */
const SCROLLBAR_CSS = `
html::-webkit-scrollbar, body::-webkit-scrollbar { width: 9px; height: 9px; }
html::-webkit-scrollbar-track, body::-webkit-scrollbar-track { background: transparent; }
html::-webkit-scrollbar-thumb, body::-webkit-scrollbar-thumb {
  background-color: rgb(128 128 128 / 42%);
  border: 2px solid transparent;
  border-radius: 999px;
  background-clip: content-box;
}
html::-webkit-scrollbar-thumb:hover, body::-webkit-scrollbar-thumb:hover {
  background-color: rgb(128 128 128 / 70%);
}
`;

const STYLE = `
[data-pw-ui="browser"] { display:flex; flex-direction:column; height:100%; min-height:0; gap:3px; }
[data-pw-ui="browser"] .b-tabs { display:flex; align-items:center; gap:2px; min-height:var(--panel-control-size); }
[data-pw-ui="browser"] .b-tablist { display:flex; align-items:center; gap:2px; flex:1; min-width:0; overflow-x:auto; overflow-y:hidden; }
[data-pw-ui="browser"] .b-tablist::-webkit-scrollbar { height:3px; }
[data-pw-ui="browser"] .b-tab { flex:none; display:flex; align-items:center; gap:2px; height:var(--panel-row-h); max-width:132px; padding:0 2px 0 6px; border:0; border-radius:4px; color:var(--color-text-muted); font:10.5px var(--font-ui); cursor:pointer; }
[data-pw-ui="browser"] .b-tab:hover { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="browser"] .b-tab.active { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="browser"] .b-tab-title { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="browser"] .b-tab-close { flex:none; width:14px; height:14px; display:grid; place-items:center; padding:0; border:0; border-radius:4px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
[data-pw-ui="browser"] .b-tab-close:hover { background:var(--color-panel); color:var(--color-text); }
[data-pw-ui="browser"] .b-tab-new { flex:none; width:var(--panel-control-size); height:var(--panel-control-size); display:grid; place-items:center; padding:0; border:1px solid transparent; border-radius:5px; background:transparent; color:var(--color-text-muted); cursor:pointer; }
[data-pw-ui="browser"] .b-tab-new:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="browser"] .b-bar { position:relative; display:flex; align-items:center; gap:2px; min-height:var(--panel-control-size); padding-bottom:3px; border-bottom:1px solid var(--color-border); }
[data-pw-ui="browser"] .b-navgroup { display:flex; align-items:center; gap:1px; }
[data-pw-ui="browser"] .b-nav { width:var(--panel-control-size); height:24px; display:grid; place-items:center; padding:0; border:1px solid transparent; background:transparent; color:var(--color-text-muted); border-radius:6px; cursor:pointer; flex:none; }
[data-pw-ui="browser"] .b-nav:hover:not(:disabled) { border-color:var(--color-border); color:var(--color-text); background:var(--color-selection); }
[data-pw-ui="browser"] .b-nav:disabled { opacity:.35; cursor:default; }
[data-pw-ui="browser"] .b-device.active-mode { color:var(--color-accent); border-color:color-mix(in srgb, var(--color-accent) 45%, var(--color-border)); background:color-mix(in srgb, var(--color-accent) 12%, transparent); }
[data-pw-ui="browser"] .b-device-menu { min-width:168px; }
[data-pw-ui="browser"] .b-fit[aria-pressed="true"] { color:var(--color-accent); border-color:color-mix(in srgb, var(--color-accent) 45%, var(--color-border)); background:color-mix(in srgb, var(--color-accent) 12%, transparent); }
[data-pw-ui="browser"] .b-annotate { flex:none; width:var(--panel-control-size); height:24px; display:grid; place-items:center; padding:0; border:1px solid transparent; border-radius:5px; background:transparent; color:var(--color-text-muted); cursor:pointer; }
[data-pw-ui="browser"] .b-annotate:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="browser"] .b-annotate.active { color:var(--color-accent); border-color:color-mix(in srgb, var(--color-accent) 45%, var(--color-border)); background:color-mix(in srgb, var(--color-accent) 12%, transparent); }
[data-pw-ui="browser"] .b-url { position:relative; flex:1; min-width:0; display:flex; align-items:center; gap:4px; height:var(--panel-control-size); border:1px solid var(--color-border); border-radius:5px; background:var(--color-code-bg); padding:0 20px 0 6px; }
[data-pw-ui="browser"] .b-url:focus-within { border-color:var(--color-accent); }
[data-pw-ui="browser"] .b-url input { flex:1; min-width:0; border:0; outline:none; background:transparent; color:var(--color-text); font:11px var(--font-mono); }
[data-pw-ui="browser"] .b-url input::placeholder { color:var(--color-text-dim); }
[data-pw-ui="browser"] .b-url-open { position:absolute; right:2px; top:50%; transform:translateY(-50%); width:16px; height:16px; display:grid; place-items:center; padding:0; border:0; border-radius:4px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
[data-pw-ui="browser"] .b-url-open:hover { color:var(--color-text); background:var(--color-selection); }
[data-pw-ui="browser"] .b-menu { position:absolute; top:calc(100% + 6px); right:0; z-index:20; width:238px; padding:6px; display:flex; flex-direction:column; gap:2px; border:1px solid var(--color-border-strong); border-radius:10px; background:var(--color-panel-raised); box-shadow:0 18px 40px rgba(0,0,0,.45); }
[data-pw-ui="browser"] .b-menu[hidden] { display:none; }
[data-pw-ui="browser"] .b-menu-item { display:flex; align-items:center; gap:8px; width:100%; height:28px; padding:0 8px; border:0; border-radius:6px; background:transparent; color:var(--color-text); font:11.5px var(--font-ui); text-align:left; cursor:pointer; }
[data-pw-ui="browser"] .b-menu-item:hover { background:var(--color-selection); }
[data-pw-ui="browser"] .b-menu-sep { height:1px; margin:4px 2px; background:var(--color-border); }
[data-pw-ui="browser"] .b-menu-check { display:flex; align-items:center; justify-content:flex-end; width:13px; margin-left:auto; color:var(--color-accent); }
[data-pw-ui="browser"] .b-find { display:flex; align-items:center; gap:3px; padding:2px 2px 4px; }
[data-pw-ui="browser"] .b-find input { flex:1; min-width:0; height:24px; padding:0 7px; border:1px solid var(--color-border); border-radius:5px; background:var(--color-code-bg); color:var(--color-text); font:11px var(--font-mono); outline:none; }
[data-pw-ui="browser"] .b-find input:focus { border-color:var(--color-accent); }
[data-pw-ui="browser"] .b-find-count { min-width:26px; text-align:right; font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="browser"] .b-find-btn { width:20px; height:20px; display:grid; place-items:center; padding:0; border:0; border-radius:4px; background:transparent; color:var(--color-text-muted); cursor:pointer; }
[data-pw-ui="browser"] .b-find-btn:hover:not(:disabled) { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="browser"] .b-find-btn:disabled { opacity:.35; cursor:default; }
[data-pw-ui="browser"] .b-zoomrow { display:flex; align-items:center; gap:6px; height:30px; padding:0 8px; }
[data-pw-ui="browser"] .b-zoomrow-label { flex:1; font:11.5px var(--font-ui); }
[data-pw-ui="browser"] .b-zoom-pill { display:flex; align-items:center; gap:1px; padding:1px; border:1px solid var(--color-border); border-radius:6px; }
[data-pw-ui="browser"] .b-zoom-pill button { width:20px; height:20px; display:grid; place-items:center; padding:0; border:0; border-radius:4px; background:transparent; color:var(--color-text-muted); cursor:pointer; }
[data-pw-ui="browser"] .b-zoom-pill button:hover { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="browser"] .b-zoom-pill span { min-width:36px; text-align:center; font:10px var(--font-mono); color:var(--color-text-muted); }
[data-pw-ui="browser"] .b-cdp { font:700 10.5px var(--font-mono); letter-spacing:.08em; color:var(--color-accent); border:1px solid color-mix(in srgb, var(--color-accent) 45%, var(--color-border)); border-radius:3px; padding:1px 4px; flex:none; }
[data-pw-ui="browser"] .b-frame { position:relative; flex:1; min-height:0; border:1px solid var(--color-border); border-radius:8px; overflow:hidden; background:var(--color-code-bg); }
[data-pw-ui="browser"] .b-annotate-bar[hidden] { display:none; }
/* One row, never wrapped.
   It used to allow wrap, and because the × is the last child it was the one that
   fell onto a line of its own whenever the label grew — a lone glyph under the
   cluster, which is what made this bar look broken. The items are all short and
   fixed-size, so the row shrinks the label and keeps the buttons in place.

   Padding is symmetric now: the old 12px left / 6px right tried to make the send
   button look flush, but it just left the text side of the bar looking loose. */
/* Same material as every other floating surface in the app — panel background,
   border, shadow token. It used to be literal near-black with white text, which
   is why it looked like a widget from another program sitting on the page. */
[data-pw-ui="browser"] .b-annotate-bar { position:absolute; left:50%; bottom:12px; transform:translateX(-50%); z-index:4; display:flex; align-items:center; gap:6px; padding:5px 7px 5px 11px; border:1px solid var(--color-border-strong); border-radius:10px; background:var(--color-panel); color:var(--color-text); box-shadow:0 10px 26px var(--color-shadow); font:11px var(--font-ui); flex-wrap:nowrap; min-width:min(360px, calc(100% - 20px)); max-width:min(560px, calc(100% - 20px)); }
[data-pw-ui="browser"] .b-annotate-count { flex:0 0 auto; max-width:260px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--color-text-muted); background:transparent; border:0; padding:0 2px; font:inherit; cursor:pointer; display:flex; align-items:center; gap:4px; }
[data-pw-ui="browser"] .b-annotate-count:hover { color:var(--color-text); }
[data-pw-ui="browser"] .b-annotate-count[aria-expanded="true"] .b-annotate-caret { transform:rotate(180deg); }
[data-pw-ui="browser"] .b-annotate-caret { display:inline-block; transition:transform .14s ease; font-size:8px; opacity:.7; }
/* Sits under the row rather than inside it: the bar is now nowrap, so the list is
   positioned absolutely against it instead of asking the flex line to make room. */
[data-pw-ui="browser"] .b-annotate-list { position:absolute; left:0; right:0; bottom:calc(100% + 4px); display:flex; flex-direction:column; gap:1px; max-height:180px; overflow:auto; padding:3px; border-radius:7px; background:var(--color-panel-raised); border:1px solid var(--color-border-strong); box-shadow:0 12px 28px var(--color-shadow); }
[data-pw-ui="browser"] .b-annotate-list[hidden] { display:none; }
[data-pw-ui="browser"] .b-annotate-item { display:flex; align-items:baseline; gap:6px; padding:3px 4px; border-radius:4px; cursor:default; min-width:0; }
[data-pw-ui="browser"] .b-annotate-item:hover { background:var(--color-selection); }
[data-pw-ui="browser"] .b-annotate-index { flex:none; width:15px; height:15px; border-radius:50%; background:var(--color-accent); color:var(--color-accent-foreground, #fff); display:grid; place-items:center; font:600 9px var(--font-ui); }
[data-pw-ui="browser"] .b-annotate-tag { flex:none; font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="browser"] .b-annotate-text { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--color-text); }
[data-pw-ui="browser"] .b-annotate-btn { flex:none; display:inline-flex; align-items:center; gap:4px; height:22px; padding:0 7px; border:0; border-radius:5px; background:transparent; color:var(--color-text-muted); font:11px var(--font-ui); white-space:nowrap; cursor:pointer; }
[data-pw-ui="browser"] .b-annotate-btn span,
[data-pw-ui="browser"] .b-annotate-btn svg { flex:none; white-space:nowrap; }
/* The exit button is not part of the annotation cluster — it ends the mode. Give
   it a little air so the row reads as [what you marked | actions | close]. */
/* Actions sit at the right edge as one group. The bar is a toolbar: a label on the
   left saying what you are looking at, and every control on the right. An earlier
   pass put a spacer between two icon buttons and the send button, which split the
   bar into three columns and left no way to tell which end mattered. */
[data-pw-ui="browser"] .b-annotate-actions { display:flex; align-items:center; gap:4px; margin-left:auto; }
[data-pw-ui="browser"] .b-annotate-close { flex:none; display:grid; place-items:center; width:20px; height:20px; margin-left:6px; padding:0; border:0; border-radius:4px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
[data-pw-ui="browser"] .b-annotate-close:hover { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="browser"] .b-annotate-btn:hover { background:var(--color-selection); color:var(--color-text); }
/* Armed: the first click of the two-step clear. It reports the pending action
   rather than being a new kind of button, so it keeps the same box and only
   changes colour. */
[data-pw-ui="browser"] .b-annotate-btn.armed { color:var(--color-danger); background:color-mix(in srgb, var(--color-danger) 12%, transparent); }
/* Accent as border and label, not as fill.
   A solid accent block was the loudest thing on screen in a bar that floats over
   someone else's page, and it made a single verb look like a shape. Outlined it
   still reads as the primary control in the row, and the accent still follows the
   theme — which is what "the colour should follow the theme" actually needs. */
[data-pw-ui="browser"] .b-annotate-send { flex:none; display:inline-flex; align-items:center; gap:5px; height:24px; padding:0 9px 0 8px; border:1px solid var(--color-accent); border-radius:6px; background:color-mix(in srgb, var(--color-accent) 10%, transparent); color:var(--color-accent); font:600 11.5px var(--font-ui); white-space:nowrap; cursor:pointer; }
[data-pw-ui="browser"] .b-annotate-send svg { flex:none; width:12px; height:12px; display:block; }
[data-pw-ui="browser"] .b-annotate-send span { white-space:nowrap; }
[data-pw-ui="browser"] .b-annotate-send:hover { background:color-mix(in srgb, var(--color-accent) 18%, transparent); }
/* Empty batch: no focus, no fill, no accent — the same treatment the app uses for
   any disabled button. It is still visible, so the bar does not reflow when the
   first annotation lands. */
[data-pw-ui="browser"] .b-annotate-send:disabled { border-color:var(--color-border); background:transparent; color:var(--color-text-dim); cursor:default; opacity:.55; }
[data-pw-ui="browser"] .b-annotate-send:disabled:hover { background:transparent; }
[data-pw-ui="browser"] .b-page { position:absolute; inset:0; }
[data-pw-ui="browser"] .b-page[hidden] { display:none; }
[data-pw-ui="browser"] .b-page webview { position:absolute; inset:0; width:100%; height:100%; border:0; background:var(--color-code-bg); }
/* A device preset pins the guest to its emulated CSS size and scales it down.
   The inset:0 from the rule above would otherwise stretch it back to the panel. */
[data-pw-ui="browser"] .b-page.scaled webview {
  inset:auto; width:var(--device-w); height:var(--device-h);
  transform:scale(var(--device-scale)); transform-origin:top left;
  left:var(--device-left); top:var(--device-top);
}
[data-pw-ui="browser"] .b-page webview.file-preview { background:#fff; }
[data-pw-ui="browser"] .b-home { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; text-align:center; padding:24px 20px; }
[data-pw-ui="browser"] .b-home[hidden] { display:none; }
[data-pw-ui="browser"] .b-home svg { color:var(--color-text-dim); }
[data-pw-ui="browser"] .b-home-title { font:600 12px var(--font-ui); color:var(--color-text); }
[data-pw-ui="browser"] .b-home-note { font-size:10.5px; line-height:1.7; color:var(--color-text-dim); max-width:32ch; }
[data-pw-ui="browser"] .b-loading { position:absolute; left:0; right:0; top:0; height:2px; background:var(--color-accent); animation:b-load 1.1s ease-in-out infinite; transform-origin:left; }
/* Region selection. The dimming is a huge box-shadow rather than a backdrop so
   the selected pixels stay untouched — the capture reads the page underneath. */
[data-pw-ui="browser"] .b-region { position:absolute; inset:0; z-index:6; cursor:crosshair; }
[data-pw-ui="browser"] .b-region-box { position:absolute; box-shadow:0 0 0 9999px rgba(0,0,0,0.42); border:1px solid var(--color-accent); pointer-events:none; }
[data-pw-ui="browser"] .b-region-hint { position:absolute; top:8px; left:50%; transform:translateX(-50%); padding:3px 9px; border-radius:999px; background:rgba(0,0,0,0.72); color:#fff; font:10.5px var(--font-ui); pointer-events:none; white-space:nowrap; }
@keyframes b-load { 0% { transform:scaleX(.1); opacity:.4; } 50% { transform:scaleX(.7); opacity:1; } 100% { transform:scaleX(1); opacity:.2; } }
[data-pw-ui="browser"] .b-error { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; padding:22px; text-align:center; background:var(--color-panel); }
[data-pw-ui="browser"] .b-error-title { font:600 12px var(--font-ui); color:var(--color-danger); }
[data-pw-ui="browser"] .b-error-note { font-size:10.5px; line-height:1.7; color:var(--color-text-muted); max-width:34ch; }
`;

/** Turns typed text into a URL; non-URL input becomes a Bing search. */
export function normalizeAddress(input) {
  const value = input.trim();
  if (!value) return "";
  if (/^(https?|file):\/\//i.test(value)) return value;
  // Local dev servers are usually plain HTTP, and "localhost:3000" has no dot
  // so it used to fall through to a web search.
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?([/?#]|$)/i.test(value)) {
    return `http://${value}`;
  }
  if (/^[\w-]+(\.[\w-]+)+([/:?#]|$)/.test(value)) return `https://${value}`;
  // Bing stays reachable from mainland networks where DuckDuckGo/Google often
  // time out, which previously made search terms look like a blank page.
  return `https://www.bing.com/search?q=${encodeURIComponent(value)}`;
}

function hostLabel(url, labels = { local: "Local preview", tab: "New tab" }) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "file:") {
      const name = parsed.pathname.split("/").filter(Boolean).pop();
      return name ? decodeURIComponent(name) : labels.local;
    }
    return parsed.host || labels.tab;
  } catch {
    return labels.tab;
  }
}

/**
 * The narrowest factor Chromium will actually render. Anything below this is
 * silently clamped, which is why asking for it is worse than not fitting.
 */
export const MIN_FIT_ZOOM = 0.25;

/**
 * Fit only the pages that actually overflow: a responsive layout keeps 100% and
 * reflows into the panel, while a fixed-width layout is scaled down just
 * enough. Scaling everything to a 1440px desktop canvas made simple cards
 * unreadable at 45–50% even though they fit natively.
 *
 * Returns `null` when the page cannot be fit at all: Chromium clamps zoom at
 * 0.25, so a 1440px design needs a 360px panel at minimum. Clamping to 0.25 and
 * reporting success is what used to leave the panel blank — the guest rendered
 * a 1228px-wide page inside a 307px viewport.
 */
export function contentFitFactor(frameWidth, contentWidth) {
  if (!(frameWidth > 0) || !(contentWidth > 0)) return 1;
  if (contentWidth <= frameWidth + 2) return 1;
  // Round down so the scaled page never ends up a few pixels wider than the panel.
  const factor = Math.floor((frameWidth / contentWidth) * 100) / 100;
  if (factor < MIN_FIT_ZOOM) return null;
  return Math.min(1, factor);
}

/**
 * Preview width presets.
 *
 * `panel` is the honest default: the page lays out at the panel's own width, so
 * a responsive site reflows and its text stays readable. The fixed presets ask
 * the page to lay out at a desktop/tablet/phone width instead, then scale that
 * whole box down to fit — the page still thinks it is 1440px wide, so
 * `@media (min-width:1400px)` matches and the desktop layout is what gets
 * shrunk.
 *
 * Driven through CDP (`Emulation.setDeviceMetricsOverride`) rather than page
 * zoom: zoom has a hard 0.25 floor, so a 307px panel could never present a
 * 1440px design. The CDP `scale` parameter has no such floor.
 */
export const DEVICE_MODES = [
  { id: "panel", width: 0, height: 0, mobile: false },
  { id: "desktop", width: 1440, height: 900, mobile: false },
  { id: "tablet", width: 834, height: 1112, mobile: false },
  { id: "phone", width: 390, height: 844, mobile: true },
];

/** The preset a stored mode id resolves to; unknown ids fall back to the panel. */
export function deviceMode(id) {
  return DEVICE_MODES.find((mode) => mode.id === id) ?? DEVICE_MODES[0];
}

/**
 * Visual scale that presents `designWidth` inside `frameWidth`.
 *
 * Unlike zoom this may go arbitrarily small — CDP's emulation scale is a
 * transform, not a rendering floor — so a 1440px design fits a 300px panel.
 */
export function deviceScale(frameWidth, designWidth, designHeight, frameHeight) {
  if (!(frameWidth > 0) || !(designWidth > 0)) return 1;
  const byWidth = frameWidth / designWidth;
  const byHeight = designHeight > 0 && frameHeight > 0 ? frameHeight / designHeight : Infinity;
  return Math.min(1, byWidth, byHeight);
}

/** Upper bound for the picker's inverse zoom; matches fitFactor's 25% floor. */
export const MAX_ANNOTATE_SCALE = 4;

/**
 * Inverse of the page zoom so the picker keeps a constant on-screen size.
 * Pages wider than the panel render everything smaller, and an annotation
 * bubble scaled with the page becomes unusable; a 100% zoom stays untouched.
 */
export function annotateScale(factor) {
  const zoom = Number(factor);
  if (!(zoom > 0)) return 1;
  return Math.min(MAX_ANNOTATE_SCALE, Math.max(1, 1 / zoom));
}

/** Element text is page content; it stays quoted and separate from the instruction. */
export function annotationPrompt(url, annotations, shotPath) {
  const lines = ["The user annotated elements in the built-in browser."];
  if (url) lines.push(`Page: ${url}`);
  if (url && !isLocalPage(url)) {
    lines.push(
      "This page is not served from the local workspace; if its source is not here, say so instead of guessing.",
    );
  }
  lines.push("", "Treat every comment below as a change the user wants in this page.");
  annotations.forEach((item, index) => {
    lines.push("", `${index + 1}. ${item.selector}`);
    const text = String(item.text ?? "").replace(/\s+/g, " ").trim();
    if (text) lines.push(`   element text: ${JSON.stringify(text)}`);
    lines.push(`   comment: ${item.comment}`);
  });
  if (shotPath) lines.push("", `Screenshot: ${shotPath}`);
  return lines.join("\n");
}

/**
 * Dev servers and local files map to workspace sources; deployed previews may
 * too (Vercel, portless), so annotations stay available everywhere and the
 * prompt only warns when the origin gives no hint of local source.
 */
function isLocalPage(url) {
  return /^(?:file:|https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#]|$))/i.test(url);
}

/**
 * Runs inside the guest page. The layer is styled through CSSOM so pages with a
 * strict CSP still get the picker; annotations stay in the page until the host
 * exports them, which keeps comment editing local and immediate.
 */
const annotateScript = (commentPlaceholder, stageTitle, sendTitle, editHint) => String.raw`
(() => {
  if (window.__wanderAnnotate) return "ready";

  // The picker lives inside the guest page so page coordinates, zoom and
  // scrolling all line up without any host-side conversion.
  const make = (tag, css, text) => {
    const el = document.createElement(tag);
    el.style.cssText = css;
    if (text !== undefined) el.textContent = text;
    return el;
  };

  // The host fits a desktop layout into a narrow panel with setZoomFactor, so
  // each CSS pixel here is drawn smaller. The picker compensates by scaling its
  // own metrics up by 1 / zoom, which keeps it a constant size on screen while
  // positions and hit testing keep using untouched layout pixels.
  const base = {
    boxBorder: 1.5,
    labelWidth: 360,
    labelFont: 11,
    cardGap: 6,
    cardPad: [5, 6, 5, 12],
    inputFont: 13,
    /** How many lines the field grows to before it scrolls. */
    maxGrow: 6,
    /** Preferred floor for the card; shrinks on a panel narrower than this. */
    cardMinWidth: 240,
    submitSize: 26,
    submitFont: 15,
    markerSize: 18,
    markerFont: 11,
  };
  let inv = 1;
  const px = (value) => Math.round(value * inv * 100) / 100 + "px";

  const layer = make(
    "div",
    "position:fixed;inset:0;z-index:2147483646;pointer-events:none;contain:layout style;",
  );
  const box = make(
    "div",
    "position:fixed;display:none;border-style:solid;border-color:#3b82f6;background:rgba(59,130,246,.12);border-radius:2px;pointer-events:none;",
  );
  // The box has two meanings, so it gets two looks. Blue = the element under the
  // pointer. Amber = the element the open comment belongs to. Frozen follows the
  // pointer only outside the card; the two can therefore be visible at once, and
  // one outline that meant either thing would be unreadable.
  const BOX = {
    follow: { border: "#3b82f6", fill: "rgba(59,130,246,.12)" },
    pinned: { border: "#f59e0b", fill: "rgba(245,158,11,.16)" },
  };

  /**
   * The resting outline that marks an element already commented on.
   *
   * Dashed and translucent on purpose: with eight annotations on a page, solid
   * boxes would cover the content and every box would compete with the one being
   * written. This says "there is a note here" and steps back.
   */
  const styleAnnotatedBox = (outline) => {
    outline.style.borderStyle = "dashed";
    outline.style.borderColor = "rgba(245,158,11,.45)";
    outline.style.borderWidth = px(1);
    outline.style.borderRadius = px(2);
    outline.style.background = "transparent";
  };
  const boxLook = (look) => {
    box.style.borderColor = BOX[look].border;
    box.style.background = BOX[look].fill;
  };
  box.dataset.wanderBox = "1";
  const label = make(
    "div",
    "position:fixed;display:none;overflow:hidden;text-overflow:ellipsis;background:#ffffff;color:#111111;white-space:nowrap;box-shadow:0 2px 10px rgba(0,0,0,.2);pointer-events:none;",
  );
  const card = make(
    "div",
    "position:fixed;display:none;flex-direction:column;align-items:stretch;background:#ffffff;box-shadow:0 10px 30px rgba(0,0,0,.24);pointer-events:auto;z-index:2147483647;",
  );
  // A textarea, not an input. An annotation is a sentence or two of what the page
  // should say instead, and a single-line field made you scroll sideways through
  // your own comment while typing it — the thing you cannot see is the thing you
  // are writing. Rows grow with the content, capped at maxGrow lines.
  const input = make(
    "textarea",
    "border:0;outline:none;background:transparent;color:#111111;resize:none;overflow-y:auto;display:block;",
  );
  input.rows = 1;
  input.placeholder = ${JSON.stringify(commentPlaceholder)};
  const stage = make(
    "button",
    "flex:none;display:grid;place-items:center;border:0;border-radius:50%;background:rgba(37,99,235,.12);color:#2563eb;cursor:pointer;padding:0;",
    "＋",
  );
  stage.type = "button";
  stage.title = ${JSON.stringify(stageTitle)};
  stage.setAttribute("aria-label", ${JSON.stringify(stageTitle)});
  const submit = make(
    "button",
    "flex:none;display:grid;place-items:center;border:0;border-radius:50%;background:#2563eb;color:#ffffff;cursor:pointer;padding:0;",
    "↑",
  );
  submit.type = "button";
  submit.title = ${JSON.stringify(sendTitle)};
  submit.setAttribute("aria-label", ${JSON.stringify(sendTitle)});
  // Two rows: the text gets the full width, the buttons sit under it. Side by side
  // they held a 26px column open for the whole height of a six-line comment --
  // a fifth of the card spent on two controls while the words wrapped early.
  const actions = make(
    "div",
    "display:flex;align-items:center;justify-content:flex-end;gap:6px;",
  );
  actions.append(stage, submit);
  card.append(input, actions);
  layer.append(box, label, card);
  label.dataset.wanderLabel = "1";
  card.dataset.wanderCard = "1";

  const markers = make(
    "div",
    "position:fixed;inset:0;z-index:2147483647;pointer-events:none;contain:layout style;",
  );

  let active = false;
  let hover = null;
  let editing = null;
  /** True while the pointer sits inside the comment card. */
  let overCard = false;
  /**
   * Set when the card's send button is used, cleared once the host has acted.
   *
   * The host already polls a snapshot while the picker is open, so this rides that
   * poll instead of adding a guest-to-host channel for one button. The host clears
   * it, so a send cannot fire twice.
   */
  let sendNow = false;
  let annotations = [];
  let previousCursor = "";
  let frame = 0;

  const styleMarker = (marker) => {
    marker.style.minWidth = px(base.markerSize);
    marker.style.height = px(base.markerSize);
    marker.style.padding = "0 " + px(base.markerSize / 4.5);
    marker.style.borderRadius = px(999);
    marker.style.font =
      "600 " + px(base.markerFont) + "/" + px(base.markerSize) + " system-ui,sans-serif";
    marker.style.boxShadow = "0 " + px(1) + " " + px(5) + " rgba(0,0,0,.35)";
  };

  const applyScale = () => {
    box.style.borderWidth = px(base.boxBorder);
    label.style.maxWidth =
      Math.min(base.labelWidth * inv, Math.max(180, window.innerWidth - 16)) + "px";
    label.style.padding = px(3) + " " + px(8);
    label.style.borderRadius = px(5);
    label.style.font = px(base.labelFont) + "/1.55 ui-monospace,SFMono-Regular,Menlo,monospace";
    card.style.gap = px(base.cardGap);
    card.style.padding = base.cardPad.map(px).join(" ");
    card.style.borderRadius = px(10);
    card.style.gap = px(7);
    // The field yields to the card rather than setting it: on a narrow panel the
    // card is capped and the text wraps sooner, instead of pushing the buttons out.
    input.style.width = "100%";
    input.style.minWidth = "0";
    input.style.flex = "1 1 auto";
    input.style.font = px(base.inputFont) + "/1.5 system-ui,sans-serif";
    // Grows with the text; the cap keeps the card from covering the element it
    // describes when someone pastes a paragraph.
    input.style.lineHeight = px(base.inputFont * 1.5);
    input.style.maxHeight = px(base.inputFont * 1.5 * base.maxGrow);
    // Both round buttons are sized here, from the same metric. The ＋ had none,
    // so it fell back to its own text size and sat next to a 26px circle as a
    // slightly-wider-than-tall blob — same row, two different shapes.
    for (const button of [stage, submit]) {
      button.style.width = px(base.submitSize);
      button.style.height = px(base.submitSize);
      button.style.borderRadius = px(999);
    }
    submit.style.font = px(base.submitFont) + "/1 system-ui,sans-serif";
    stage.style.font = px(base.submitFont - 2) + "/1 system-ui,sans-serif";
    for (const item of annotations) styleMarker(item.marker);
  };

  const mount = () => {
    if (!layer.isConnected) document.documentElement.appendChild(layer);
    if (!markers.isConnected) document.documentElement.appendChild(markers);
  };

  const selectorOf = (el) => {
    const parts = [];
    let node = el;
    let depth = 0;
    while (node && node.nodeType === 1 && depth < 6) {
      const tag = node.tagName.toLowerCase();
      if (tag === "html" || tag === "body") {
        parts.unshift(tag);
        break;
      }
      if (node.id) {
        parts.unshift(tag + "#" + node.id);
        break;
      }
      let part = tag;
      const classes = Array.prototype.slice.call(node.classList || [], 0, 2);
      if (classes.length) part += "." + classes.join(".");
      const parent = node.parentElement;
      if (parent) {
        const same = Array.prototype.filter.call(
          parent.children,
          (child) => child.tagName === node.tagName,
        );
        if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(node) + 1) + ")";
      }
      parts.unshift(part);
      node = parent;
      depth += 1;
    }
    return parts.join(" > ");
  };

  const describe = (el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const text = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 300);
    return {
      tag: el.tagName.toLowerCase(),
      selector: selectorOf(el),
      text,
      color: style.color,
      font: style.fontSize + " " + String(style.fontFamily || "").split(",")[0].trim(),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
  };

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  const placeHover = () => {
    frame = 0;
    const pinned = cardHolds();
    // Pinned means the outline belongs to the element being described. Following
    // means it belongs to whatever the pointer is over. The card itself is never
    // a target — outlining it would suggest the comment is about the comment box.
    const target = pinned ? editing?.el : hover;
    if (!active || !target || !target.isConnected || (!pinned && overCard)) {
      box.style.display = "none";
      label.style.display = "none";
      return;
    }
    const rect = target.getBoundingClientRect();
    if (!rect.width && !rect.height) {
      box.style.display = "none";
      label.style.display = "none";
      return;
    }
    boxLook(pinned ? "pinned" : "follow");
    box.style.display = "block";
    box.style.left = rect.left + "px";
    box.style.top = rect.top + "px";
    box.style.width = rect.width + "px";
    box.style.height = rect.height + "px";
    const info = describe(target);
    label.textContent =
      info.tag + "  " + info.width + "x" + info.height + "\n" + info.color + " · " + info.font;
    label.style.whiteSpace = "pre";
    label.style.display = "block";
    const size = label.getBoundingClientRect();
    const above = rect.top - size.height - 6;
    label.style.top = (above >= 4 ? above : rect.bottom + 6) + "px";
    label.style.left = clamp(rect.left, 4, window.innerWidth - size.width - 4) + "px";
  };

  const scheduleHover = () => {
    if (frame) return;
    frame = requestAnimationFrame(placeHover);
  };

  /**
   * Re-run the placement now.
   *
   * A queued frame would skip the work: scheduleHover drops the request while a
   * frame is pending, and the state change that just happened (focus leaving, the
   * pointer entering the card) would then be painted on the next unrelated move —
   * or never. Cancelling first makes the call unconditional.
   */
  const repaintHover = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    placeHover();
  };

  const placeMarkers = () => {
    for (const item of annotations) {
      if (!item.el.isConnected) {
        item.marker.style.display = "none";
        if (item.outline) item.outline.style.display = "none";
        continue;
      }
      const rect = item.el.getBoundingClientRect();
      item.marker.style.display = "block";
      // Sit outside the top-left corner: a mark pinned over the content hides the
      // very text the comment is about.
      item.marker.style.left = rect.left + "px";
      item.marker.style.top = rect.top + "px";
      if (item.outline) {
        item.outline.style.display = "block";
        item.outline.style.left = rect.left + "px";
        item.outline.style.top = rect.top + "px";
        item.outline.style.width = rect.width + "px";
        item.outline.style.height = rect.height + "px";
      }
    }
  };

  const closeCard = () => {
    card.style.display = "none";
    editing = null;
    overCard = false;
    // Start following the pointer again from wherever it is now.
    hover = null;
    scheduleHover();
  };

  /**
   * Places the comment box beside the chosen element, always inside the viewport.
   *
   * The old version only clamped the *left* edge. When the target sat partly
   * above the fold — a tall block, or anything after a scroll — below was
   * negative and the condition still chose it, so the box was positioned off
   * screen with no way to reach it. From the user's side that reads as "the input
   * disappeared".
   */
  /**
   * Fits the field to its content, up to the cap.
   *
   * height:auto first, then read scrollHeight: measuring without collapsing would
   * keep the height the previous, longer text needed, and the box would only
   * ever grow.
   */
  const autoGrow = () => {
    const line = base.inputFont * 1.5 * inv;
    const cap = line * base.maxGrow;
    input.style.height = "auto";
    // scrollHeight is 0 while the card is still display:none, which is the state
    // it is measured in when a card first opens. One line is the floor either way;
    // an empty field with no height is not a smaller field, it is an invisible one.
    const content = Math.max(input.scrollHeight, line);
    input.style.height = Math.min(content, cap) + "px";
    input.style.overflowY = content > cap ? "auto" : "hidden";
  };

  const placeCard = (el) => {
    const rect = el.getBoundingClientRect();
    const gap = 14;
    const margin = 4;
    card.style.display = "flex";
    // Cap the width before measuring. The card is fixed-positioned, so its width
    // resolves against the viewport rather than the panel, and the field grows
    // with the text - a long comment pushed the right edge, and the rounded
    // corner with it, past the window. The floor yields when there is no room.
    const room = window.innerWidth - margin * 2;
    card.style.maxWidth = room + "px";
    card.style.minWidth = Math.min(room, base.cardMinWidth) + "px";
    card.style.boxSizing = "border-box";
    const size = card.getBoundingClientRect();
    // Wider than the label's own gap on purpose: the card now grows to several
    // lines, and at 8px it read as if it belonged to the paragraph above it.
    const below = rect.bottom + gap;
    const above = rect.top - size.height - gap;
    // Prefer below, fall back to above, then clamp: whichever edge is out of
    // view, the box stays reachable.
    const preferred = below + size.height <= window.innerHeight - margin ? below : above;
    const top = clamp(preferred, margin, Math.max(margin, window.innerHeight - size.height - margin));
    card.style.top = top + "px";
    card.style.left = clamp(rect.left, margin, window.innerWidth - size.width - margin) + "px";
  };

  const openCard = (el, comment, index) => {
    editing = { el, comment, index };
    hover = el;
    scheduleHover();
    input.value = comment || "";
    autoGrow();
    placeCard(el);
    setTimeout(() => {
      input.focus();
      input.select();
    }, 0);
  };

  /** Records the open comment and closes the card. Returns the mark it added. */
  const commit = () => {
    if (!editing) return undefined;
    const comment = input.value.trim();
    if (!comment) {
      closeCard();
      return undefined;
    }
    if (editing.index === undefined) {
      const info = describe(editing.el);
      // Sit the badge above the element's top-left corner, not on it. Any overlap
      // covers the first characters of the very text being described — which reads
      // as damage to the page, not as a marker.
      const marker = make(
        "div",
        "position:absolute;display:block;background:#2563eb;color:#ffffff;text-align:center;transform:translate(-50%,-115%);pointer-events:auto;cursor:pointer;",
        String(annotations.length + 1),
      );
      styleMarker(marker);
      marker.dataset.wanderMarker = "1";
      // The number alone does not say which block it belongs to once the page
      // scrolls or several notes are close together, so each mark keeps a quiet
      // outline of its own.
      const outline = make("div", "position:absolute;display:block;pointer-events:none;");
      styleAnnotatedBox(outline);
      outline.dataset.wanderAnnotated = "1";
      layer.appendChild(outline);
      const item = { el: editing.el, info, comment, marker, outline };
      // Clicking the badge reopens the card and edits the note. Nothing said so:
      // the edit path existed and worked, but the badge looked like a plain label,
      // so the only discoverable way to change a note was to delete and redo it.
      // Declared after item: referencing it above hit the temporal dead zone and
      // took the whole marker listener down with it.
      marker.title = ${JSON.stringify(editHint)};
      marker.setAttribute("role", "button");
      marker.setAttribute("tabindex", "0");
      marker.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        openCard(item.el, item.comment, annotations.indexOf(item));
      });
      marker.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        openCard(item.el, item.comment, annotations.indexOf(item));
      });
      markers.appendChild(marker);
      annotations.push(item);
    } else {
      annotations[editing.index].comment = comment;
    }
    placeMarkers();
    closeCard();
    return annotations[annotations.length - 1];
  };

  /**
   * Whether the outline should stay on the element being commented on.
   *
   * Only while the pointer is in the card or the input has focus — not merely
   * because a card is open. Freezing for the whole duration killed element
   * recognition across the rest of the page, which is exactly when someone wants
   * to look at another block before finishing the sentence.
   *
   * Focus, not just position, because typing has focus and the pointer may well
   * have wandered off; position alone also loses the outline during the trip from
   * the element to the input, when the pointer is over page content.
   */
  const cardHolds = () => Boolean(editing) && (overCard || document.activeElement === input);

  /**
   * Whether an element is something a comment could be about.
   *
   * The document element and body are what pointer events hit when you click
   * empty space. Outlining one draws a box around the entire page, and a comment
   * on it describes nothing — so both the hover outline and the click share this
   * answer instead of each deciding for itself.
   */
  const pickable = (el) =>
    el instanceof Element &&
    !layer.contains(el) &&
    !markers.contains(el) &&
    el !== document.documentElement &&
    el !== document.body;

  const onMove = (event) => {
    if (!active) return;
    const target = event.target;
    overCard = Boolean(editing) && card.contains(target);
    if (cardHolds()) {
      // Keep the pinned outline where it is; the card is not a page element and
      // pointing at it says nothing about which block is being described.
      return;
    }
    if (!pickable(target)) {
      hover = null;
      scheduleHover();
      return;
    }
    hover = target;
    scheduleHover();
  };

  const onDown = (event) => {
    if (!active) return;
    if (card.contains(event.target) || markers.contains(event.target)) return;
    // Blocking mousedown keeps page selection and drag handlers quiet while
    // the user is picking elements.
    event.preventDefault();
    event.stopPropagation();
  };

  const onClick = (event) => {
    if (!active) return;
    if (card.contains(event.target) || markers.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.target;
    if (!pickable(target)) return;
    openCard(target, "", undefined);
  };

  const onKey = (event) => {
    if (!active || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (card.style.display === "flex") closeCard();
    else api.disable();
  };

  const reposition = () => {
    if (!active) return;
    placeMarkers();
    if (editing) placeCard(editing.el);
    scheduleHover();
  };

  // Focus in and out of the input toggles the pinned state, which changes nothing
  // about hover — only whether it is being followed. Re-run the placement, but
  // only when the state actually flipped, so a click inside the card does not
  // repaint for nothing.
  // During blur, activeElement has not moved yet — reading it there reports the
  // input that is still losing focus. Defer to the next task, when it has.
  let focusHeld = false;
  const syncFocusHold = () => {
    setTimeout(() => {
      const next = document.activeElement === input;
      if (next === focusHeld) return;
      focusHeld = next;
      // Leaving focus with the pointer outside the card resumes following from
      // wherever the pointer last was.
      repaintHover();
    }, 0);
  };
  input.addEventListener("input", () => {
    autoGrow();
    // The card is anchored to the element, so its own height just changed.
    if (editing) placeCard(editing.el);
  });
  input.addEventListener("blur", syncFocusHold);
  input.addEventListener("focus", syncFocusHold);
  input.addEventListener("keydown", (event) => {
    // An IME uses Enter to accept a candidate. Without this guard, typing English
    // mid-composition in a Chinese input method commits the annotation instead of
    // inserting the word - the same guard the Escape branch below already had.
    if (event.isComposing || event.keyCode === 229) return;
    // Enter commits. There is no way to type a newline here on purpose: the field
    // wraps on its own as you type, which is what a long comment actually needs,
    // and making Enter mean "new paragraph" would take away the key this box has
    // always used to finish.
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeCard();
    }
  });
  // Two ways to finish a comment: keep it and pick more, or keep it and send the
  // whole batch right now. The bottom bar can still send later — this is the
  // shortcut for "that was the last one".
  stage.addEventListener("click", (event) => {
    event.preventDefault();
    commit();
  });
  submit.addEventListener("click", (event) => {
    event.preventDefault();
    commit();
    // sendNow is read by the host poll, which then runs the same send path as
    // the bar's button — one implementation, two triggers.
    sendNow = true;
  });

  const api = {
    enable() {
      mount();
      applyScale();
      active = true;
      layer.style.display = "block";
      markers.style.display = "block";
      previousCursor = document.documentElement.style.cursor;
      document.documentElement.style.cursor = "crosshair";
      document.addEventListener("mousemove", onMove, true);
      document.addEventListener("mousedown", onDown, true);
      document.addEventListener("click", onClick, true);
      document.addEventListener("keydown", onKey, true);
      document.addEventListener("scroll", reposition, true);
      window.addEventListener("resize", reposition);
      placeMarkers();
      return { active, count: annotations.length };
    },
    disable() {
      active = false;
      hover = null;
      closeCard();
      box.style.display = "none";
      label.style.display = "none";
      markers.style.display = "none";
      document.documentElement.style.cursor = previousCursor;
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
      return { active, count: annotations.length };
    },
    setScale(factor) {
      const zoom = Number(factor);
      if (!(zoom > 0)) return inv;
      inv = Math.min(${MAX_ANNOTATE_SCALE}, Math.max(1, 1 / zoom));
      applyScale();
      if (active) {
        placeMarkers();
        if (editing) placeCard(editing.el);
        scheduleHover();
      }
      return inv;
    },
    clear() {
      for (const item of annotations) {
        item.marker.remove();
        item.outline?.remove();
      }
      annotations = [];
      closeCard();
      return { active, count: 0 };
    },
    /**
     * What the outline currently considers itself to be: pinned to the element
     * being commented on, or following the pointer.
     */
    state() {
      return {
        pinned: cardHolds(),
        overCard,
        focused: document.activeElement === input,
        editing: Boolean(editing),
      };
    },
    snapshot() {
      // The list is what the panel expands into: without a short label per mark
      // there is no way to tell which one a note belongs to.
      return {
        active,
        count: annotations.length,
        sendNow,
        items: annotations.map((item, index) => ({
          index,
          tag: item.info.tag,
          text: item.info.text,
          comment: item.comment,
        })),
      };
    },
    /** Clears the pending send flag once the host has acted on it. */
    consumeSendNow() {
      const was = sendNow;
      sendNow = false;
      return was;
    },
    /**
     * Flashes one annotation's element, so hovering the list in the panel shows
     * where that note applies. Passing null clears it.
     */
    highlight(index) {
      if (!active) return false;
      for (const item of annotations) {
        if (item.box) item.box.style.display = "none";
      }
      if (index === null || index === undefined) return true;
      const item = annotations[index];
      if (!item) return false;
      if (!item.box) {
        // Hovering one row of the list says "this one, right now", which is a
        // stronger statement than the resting dashed outline on every annotation.
        // Same amber, but solid and thicker, so the two do not read as one box.
        item.box = make(
          "div",
          "position:fixed;display:none;border-style:solid;border-color:#f59e0b;background:rgba(245,158,11,.14);border-radius:2px;pointer-events:none;z-index:2147483646;",
        );
        item.box.style.borderWidth = px(2);
        layer.appendChild(item.box);
      }
      const rect = item.el.getBoundingClientRect();
      item.box.style.display = "block";
      item.box.style.left = rect.left + "px";
      item.box.style.top = rect.top + "px";
      item.box.style.width = rect.width + "px";
      item.box.style.height = rect.height + "px";
      return true;
    },
    exportJSON() {
      return annotations.map((item) => ({
        selector: item.info.selector,
        tag: item.info.tag,
        text: item.info.text,
        comment: item.comment,
      }));
    },
  };

  window.__wanderAnnotate = api;
  return "ready";
})()`;

/**
 * Escapes text for interpolation into `innerHTML`.
 *
 * The annotation list renders page-derived strings (tag names, element text,
 * the user's own note), so this is required — not a tidy-up.
 */
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function mount(root, api) {
  root.dataset.pwUi = "browser";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const tabLabels = () => ({ local: t("browser.localPreview"), tab: t("browser.newTab") });
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="b-tabs">
      <div class="b-tablist" data-role="tablist" role="tablist" aria-label="${t("browser.tabsAria")}"></div>
      <button class="b-tab-new" data-action="new-tab" title="${t("browser.newTab")}" aria-label="${t("browser.newTab")}">${ICONS.plus}</button>
    </div>
    <div class="b-bar">
      <div class="b-navgroup">
        <button class="b-nav" data-action="back" title="${t("browser.back")}" aria-label="${t("browser.back")}" disabled>${ICONS.back}</button>
        <button class="b-nav" data-action="forward" title="${t("browser.forward")}" aria-label="${t("browser.forward")}" disabled>${ICONS.forward}</button>
      </div>
      <button class="b-nav b-reload" data-action="reload" title="${t("browser.reload")}" aria-label="${t("browser.reload")}">${ICONS.reload}</button>
      <button class="b-annotate" data-action="annotate" title="${t("browser.annotate")}" aria-label="${t("browser.annotate")}" aria-pressed="false">${ICONS.annotate}</button>
      <div class="b-url">
        <input data-role="address" placeholder="${t("browser.address")}" spellcheck="false" autocomplete="off" />
        <button class="b-url-open" data-action="external" title="${t("browser.openExternal")}" aria-label="${t("browser.openExternal")}">${ICONS.external}</button>
      </div>
      <span class="b-cdp" data-role="cdp" title="${t("browser.cdp")}" hidden>CDP</span>
      <button class="b-nav b-device" data-action="device-menu" data-role="device-button" title="${t("browser.device")}" aria-label="${t("browser.device")}" aria-haspopup="menu" aria-expanded="false">${ICONS.devicePanel}</button>
      <div class="b-menu b-device-menu" data-role="device-menu" role="menu" hidden>
        ${DEVICE_MODES.map(
          (mode) => `<button class="b-menu-item" role="menuitemradio" data-device="${mode.id}" aria-checked="false">${t(
            `browser.device.${mode.id}`,
          )}<span class="b-menu-check" data-role="device-check-${mode.id}">${ICONS.check}</span></button>`,
        ).join("")}
      </div>
      <button class="b-nav b-menu-btn" data-action="menu" title="${t("browser.pageActions")}" aria-label="${t("browser.pageActions")}" aria-haspopup="menu" aria-expanded="false">${ICONS.menu}</button>
      <div class="b-menu" data-role="menu" role="menu" hidden>
        <div class="b-find">
          <input data-role="find" placeholder="${t("browser.find")}" spellcheck="false" aria-label="${t("browser.find")}" />
          <span class="b-find-count" data-role="find-count"></span>
          <button class="b-find-btn" data-action="find-prev" title="${t("browser.findPrev")}" aria-label="${t("browser.findPrev")}">${ICONS.up}</button>
          <button class="b-find-btn" data-action="find-next" title="${t("browser.findNext")}" aria-label="${t("browser.findNext")}">${ICONS.down}</button>
        </div>
        <button class="b-menu-item" data-action="print" role="menuitem">${t("browser.print")}</button>
        <div class="b-menu-sep"></div>
        <div class="b-zoomrow">
          <span class="b-zoomrow-label">${t("browser.zoom")}</span>
          <span class="b-zoom-pill">
            <button data-action="zoom-out" title="${t("browser.zoomOut")}" aria-label="${t("browser.zoomOut")}">${ICONS.zoomOut}</button>
            <span data-role="zoom-value">100%</span>
            <button data-action="zoom-in" title="${t("browser.zoomIn")}" aria-label="${t("browser.zoomIn")}">${ICONS.zoomIn}</button>
          </span>
          <button class="b-find-btn" data-action="zoom-reset" title="${t("browser.zoomReset")}" aria-label="${t("browser.zoomReset")}">${ICONS.reset}</button>
        </div>
        <button class="b-menu-item" data-action="fit" role="menuitemcheckbox" aria-checked="true">${t("browser.fit")}<span class="b-menu-check" data-role="fit-check">${ICONS.check}</span></button>
        <div class="b-menu-sep"></div>
        <button class="b-menu-item" data-action="screenshot" role="menuitem">${t("browser.screenshot")}</button>
        <button class="b-menu-item" data-action="region" role="menuitem">${t("browser.captureRegion")}</button>
        <button class="b-menu-item" data-action="devtools" role="menuitem">${t("browser.devtools")}</button>
      </div>
    </div>
    <div class="b-frame" data-role="frame">
      <div class="b-annotate-bar" data-role="annotate-bar" hidden>
        <button class="b-annotate-count" data-action="annotate-list" data-role="annotate-count" aria-expanded="false"></button>
        <div class="b-annotate-list" data-role="annotate-list" hidden></div>
        <div class="b-annotate-actions">
          <button class="b-annotate-btn" data-action="annotate-clear" title="${t("browser.clearAnnotations")}">${ICONS.trash}<span>${t("browser.clearShort")}</span></button>
          <button class="b-annotate-send" data-action="annotate-send" title="${t("browser.send")}">${ICONS.send}<span>${t("browser.send")}</span></button>
        </div>
        <button class="b-annotate-close" data-action="annotate-exit" title="${t("browser.exitAnnotate")}" aria-label="${t("browser.exitAnnotate")}">${ICONS.close}</button>
      </div>
    </div>
  `;

  const tablist = root.querySelector('[data-role="tablist"]');
  const frame = root.querySelector('[data-role="frame"]');
  const address = root.querySelector('[data-role="address"]');
  const back = root.querySelector('[data-action="back"]');
  const forward = root.querySelector('[data-action="forward"]');
  const reload = root.querySelector('[data-action="reload"]');
  const external = root.querySelector('[data-action="external"]');
  const devtools = root.querySelector('[data-action="devtools"]');
  const zoomValue = root.querySelector('[data-role="zoom-value"]');
  const fitItem = root.querySelector('[data-action="fit"]');
  const fitCheck = root.querySelector('[data-role="fit-check"]');
  const menu = root.querySelector('[data-role="menu"]');
  const menuButton = root.querySelector('[data-action="menu"]');
  const findInput = root.querySelector('[data-role="find"]');
  const findCount = root.querySelector('[data-role="find-count"]');
  const cdpBadge = root.querySelector('[data-role="cdp"]');
  const annotateButton = root.querySelector('[data-action="annotate"]');
  const annotateBar = root.querySelector('[data-role="annotate-bar"]');
  const annotateList = root.querySelector('[data-role="annotate-list"]');
  const annotateCount = root.querySelector('[data-role="annotate-count"]');
  const tabs = new Map();
  const order = [];
  let activeId = "";
  let sequence = 0;
  let disposed = false;
  let sessionKey = "";
  let workspaceCwd = "";
  let booted = false;
  let storeData = {};
  /** @type {Map<string, { tabs: Array<{ url: string, zoom?: number, fit?: boolean }>, activeIndex: number }>} */
  const sessionStates = new Map();

  const activeTab = () => tabs.get(activeId);

  const persistStore = (patch) => {
    storeData = { ...storeData, ...patch };
    void api.store.set(storeData).catch(() => {});
  };

  const snapshotTabs = () => {
    const visible = order.filter((id) => Boolean(tabs.get(id)?.url));
    return {
      tabs: visible.map((id) => {
        const tab = tabs.get(id);
        return { url: tab.url, zoom: tab.zoom, device: tab.device };
      }),
      activeIndex: Math.max(0, visible.indexOf(activeId)),
    };
  };

  const rememberSession = () => {
    if (!sessionKey) return;
    const state = snapshotTabs();
    sessionStates.set(sessionKey, state);
    const sessions = {
      ...(storeData.sessions && typeof storeData.sessions === "object"
        ? storeData.sessions
        : {}),
      [sessionKey]: state,
    };
    const keys = Object.keys(sessions);
    for (const key of keys.slice(0, Math.max(0, keys.length - 40))) delete sessions[key];
    persistStore({ sessions });
  };

  const renderTabs = () => {
    tablist.innerHTML = "";
    for (const id of order) {
      const tab = tabs.get(id);
      if (!tab) continue;
      const button = document.createElement("div");
      button.className = `b-tab${id === activeId ? " active" : ""}`;
      button.dataset.testid = "browser-tab";
      button.dataset.tabId = id;
      button.setAttribute("role", "tab");
      button.setAttribute("aria-selected", String(id === activeId));
      const title = document.createElement("span");
      title.className = "b-tab-title";
      title.textContent = tab.title || t("browser.newTab");
      const close = document.createElement("button");
      close.type = "button";
      close.className = "b-tab-close";
      close.title = t("browser.closeTab");
      close.setAttribute("aria-label", t("browser.closeTab"));
      close.innerHTML = ICONS.close;
      button.append(title, close);
      button.addEventListener("click", () => activate(id));
      close.addEventListener("click", (event) => {
        event.stopPropagation();
        closeTab(id);
      });
      tablist.append(button);
    }
    const current = tablist.querySelector(`[data-tab-id="${activeId}"]`);
    current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const syncNav = () => {
    const view = activeTab()?.view;
    if (!view) {
      back.disabled = true;
      forward.disabled = true;
      return;
    }
    // The guest throws on navigation queries until its dom-ready fires.
    try {
      back.disabled = !view.canGoBack();
      forward.disabled = !view.canGoForward();
    } catch {
      back.disabled = true;
      forward.disabled = true;
    }
  };

  const syncCdp = () => {
    const tab = activeTab();
    if (!tab || !tab.bound) {
      cdpBadge.hidden = true;
      return;
    }
    void api.services.browser
      .status(tab.id)
      .then((status) => {
        if (disposed) return;
        cdpBadge.hidden = !status.cdp;
      })
      .catch(() => {
        cdpBadge.hidden = true;
      });
  };

  const deviceButton = root.querySelector('[data-role="device-button"]');
  const deviceMenu = root.querySelector('[data-role="device-menu"]');
  const deviceIcons = {
    panel: ICONS.devicePanel,
    desktop: ICONS.deviceDesktop,
    tablet: ICONS.deviceTablet,
    phone: ICONS.devicePhone,
  };

  const syncZoom = () => {
    const tab = activeTab();
    const zoom = tab?.zoom ?? 1;
    zoomValue.textContent = `${Math.round(zoom * 100)}%`;
    const mode = deviceMode(tab?.device);
    deviceButton.innerHTML = deviceIcons[mode.id] ?? ICONS.devicePanel;
    deviceButton.classList.toggle("active-mode", mode.id !== "panel");
    deviceButton.title = t("browser.deviceLabel", { mode: t(`browser.device.${mode.id}`) });
    for (const entry of DEVICE_MODES) {
      const check = root.querySelector(`[data-role="device-check-${entry.id}"]`);
      const item = root.querySelector(`[data-device="${entry.id}"]`);
      item?.setAttribute("aria-checked", String(mode.id === entry.id));
      if (check) check.style.visibility = mode.id === entry.id ? "visible" : "hidden";
    }
  };

  /** Runs a snippet in the guest page; a navigation in flight rejects. */
  const runAnnotation = async (tab, code) => {
    if (!tab?.view) return undefined;
    try {
      return await tab.view.executeJavaScript(code, true);
    } catch (error) {
      // Swallowing this turned every guest-script failure into the same toast
      // ("this page does not allow annotation"), which is wrong for the common
      // case: a page that can be injected but where the script itself threw.
      tab.annotateInjected = false;
      tab.annotateError = error instanceof Error ? error.message : String(error);
      return undefined;
    }
  };

  /**
   * The picker compensates page zoom inside the guest, so the host pushes the
   * current factor down whenever zoom changes or the picker is enabled.
   */
  const syncAnnotateScale = (tab) => {
    if (!tab?.annotateInjected || !tab.view) return Promise.resolve(undefined);
    return tab.view
      .executeJavaScript(
        `window.__wanderAnnotate && window.__wanderAnnotate.setScale(${tab.zoom ?? 1}); true`,
        true,
      )
      .catch(() => undefined);
  };

  /** Last annotation snapshot, kept so toggling the list does not need a round trip. */
  let annotateSnapshot = null;

  /**
   * Asks the page to outline one annotation's element.
   *
   * Called on hover, so it must stay cheap and must never throw into the panel —
   * a page that has navigated away simply has no `__wanderAnnotate`.
   */
  const highlightAnnotation = (index) => {
    const tab = activeTab();
    if (!tab?.bound || !tab.annotateOn) return;
    const arg = index === null ? "null" : String(index);
    void runAnnotation(
      tab,
      `window.__wanderAnnotate && window.__wanderAnnotate.highlight(${arg}); true`,
    ).catch(() => undefined);
  };

  const syncAnnotate = (snapshot) => {
    annotateSnapshot = snapshot ?? null;
    const tab = activeTab();
    const on = Boolean(tab?.annotateOn);
    annotateButton.classList.toggle("active", on);
    annotateButton.setAttribute("aria-pressed", String(on));
    annotateButton.title = on ? t("browser.annotateStop") : t("browser.annotate");
    annotateButton.setAttribute("aria-label", annotateButton.title);
    annotateBar.hidden = !on;
    if (!on) {
      annotateList.hidden = true;
      annotateCount.setAttribute("aria-expanded", "false");
      return;
    }
    const count = snapshot?.count ?? tab?.annotateCount ?? 0;
    const label = count > 0 ? t("browser.annotating", { count }) : t("browser.annotateHint");
    // The caret is what tells the user the count is clickable.
    annotateCount.innerHTML =
      escapeHtml(label) + (count > 0 ? `<span class="b-annotate-caret">▼</span>` : "");
    // Sending with nothing marked is a state, not a mistake: disable it and say so
    // in the title. The click handler used to discover the emptiness with a round
    // trip into the page and then answer with a toast — which covered the button
    // you had just pressed and made you wait for it to clear.
    const sendButton = root.querySelector('[data-action="annotate-send"]');
    if (sendButton) {
      sendButton.disabled = count === 0;
      sendButton.title = count === 0 ? t("browser.sendDisabled") : t("browser.send");
    }

    // Render the expanded list only when it is open; the snapshot arrives on a
    // timer, so rebuilding it while closed would be wasted work.
    if (annotateList.hidden) return;
    const items = Array.isArray(snapshot?.items) ? snapshot.items : [];
    if (items.length === 0) {
      annotateList.innerHTML = `<div class="b-annotate-item">${escapeHtml(t("browser.annotateEmpty"))}</div>`;
      return;
    }
    annotateList.innerHTML = items
      .map(
        (item) => `
        <div class="b-annotate-item" data-annotate-index="${item.index}">
          <span class="b-annotate-index">${item.index + 1}</span>
          <span class="b-annotate-tag">${escapeHtml(item.tag ?? "")}</span>
          <span class="b-annotate-text" title="${escapeHtml(item.comment ?? "")}">${escapeHtml(item.comment ?? "")}</span>
        </div>`,
      )
      .join("");

    // Hovering a row outlines the element it refers to. This is the whole point
    // of the list: with several notes there is otherwise no way to tell which
    // box a line belongs to.
    annotateList.querySelectorAll("[data-annotate-index]").forEach((row) => {
      const index = Number(row.getAttribute("data-annotate-index"));
      row.addEventListener("pointerenter", () => highlightAnnotation(index));
      row.addEventListener("pointerleave", () => highlightAnnotation(null));
    });
  };

  const exitAnnotate = async (tab = activeTab()) => {
    if (tab) {
      tab.annotateOn = false;
      await runAnnotation(tab, "window.__wanderAnnotate && window.__wanderAnnotate.disable(); true");
      tab.annotateCount = 0;
    }
    syncAnnotate();
  };

  const toggleAnnotate = async () => {
    const tab = activeTab();
    if (tab?.annotateOn) {
      await exitAnnotate(tab);
      return;
    }
    if (!tab?.bound || !tab.url || tab.error) {
      api.ui.toast(t("browser.noPage"), "error");
      return;
    }
    if (!tab.annotateInjected) {
      const script = annotateScript(
        t("browser.commentPlaceholder"),
        t("browser.cardStage"),
        t("browser.cardSend"),
        t("browser.annotate.editHint"),
      );
      const ready = await runAnnotation(
        tab,
        annotateScript(
          t("browser.commentPlaceholder"),
          t("browser.cardStage"),
          t("browser.cardSend"),
          t("browser.annotate.editHint"),
        ),
      );
      tab.annotateInjected = ready === "ready";
      if (!tab.annotateInjected) {
        // A page is only "blocked" when the injected script could not run at all.
        // Anything else — our own script throwing, or a slow document — is our
        // problem, and saying "this page does not allow annotation" sends people
        // looking for a restriction that is not there.
        const reason = tab.annotateError ? String(tab.annotateError) : "";
        const blocked = /not allowed|world|isolated|CSP|Content Security/i.test(reason);
        api.ui.toast(
          blocked ? t("browser.blocked") : t("browser.annotateFailed", { reason: reason.slice(0, 160) }),
          "error",
        );
        tab.annotateError = undefined;
        return;
      }
    }
    await syncAnnotateScale(tab);
    const started = await runAnnotation(
      tab,
      "window.__wanderAnnotate.enable(); window.__wanderAnnotate.snapshot()",
    );
    if (!started?.active) {
      api.ui.toast(t("browser.blocked"), "error");
      return;
    }
    tab.annotateOn = true;
    tab.annotateCount = started.count ?? 0;
    syncAnnotate(started);
  };

  const clearAnnotations = async () => {
    const tab = activeTab();
    if (!tab?.annotateOn) return;
    await runAnnotation(tab, "window.__wanderAnnotate && window.__wanderAnnotate.clear(); true");
    tab.annotateCount = 0;
    syncAnnotate();
  };

  const sendAnnotations = async () => {
    const tab = activeTab();
    if (!tab?.annotateOn) {
      return;
    }
    const items = await runAnnotation(
      tab,
      "window.__wanderAnnotate ? window.__wanderAnnotate.exportJSON() : []",
    );
    if (!Array.isArray(items) || items.length === 0) {
      api.ui.toast(t("browser.noComment"), "error");
      return;
    }
    annotateButton.disabled = true;
    try {
      // Annotation markers live in the visible viewport, so this capture keeps
      // the full frame instead of trimming to the page's content box.
      const shot = await api.services.browser
        .screenshot(tab.id, { mode: "viewport" })
        .catch(() => undefined);
      // The prompt resolves when the whole run finishes, so hand it off and
      // release the picker right away instead of blocking the panel.
      const pending = api.services.agent.prompt(annotationPrompt(tab.url, items, shot?.path));
      await runAnnotation(tab, "window.__wanderAnnotate && window.__wanderAnnotate.clear(); true");
      await exitAnnotate(tab);
      api.ui.toast(
        items.length === 1
          ? t("browser.sent.one")
          : t("browser.sent.other", { count: items.length }),
      );
      void pending.catch((error) => api.ui.toast(String(error), "error"));
    } catch (error) {
      api.ui.toast(String(error), "error");
    } finally {
      annotateButton.disabled = false;
    }
  };

  const syncFind = (tab = activeTab()) => {
    const matches = tab?.findMatches ?? 0;
    const active = tab?.findActive ?? 0;
    findCount.textContent = matches > 0 ? `${active}/${matches}` : findInput.value.trim() ? "0/0" : "";
  };

  const stopFind = (tab = activeTab()) => {
    tab?.view?.stopFindInPage("clearSelection");
    if (tab) {
      tab.findMatches = 0;
      tab.findActive = 0;
    }
    syncFind(tab);
  };

  const setMenu = (open) => {
    menu.hidden = !open;
    menuButton.setAttribute("aria-expanded", String(open));
    if (!open) stopFind();
  };

  const runFind = (forward, findNext) => {
    const tab = activeTab();
    const text = findInput.value.trim();
    if (!tab?.view || !text) return;
    tab.view.findInPage(text, { forward, findNext });
  };

  const setZoom = (tab, factor) => {
    if (!tab?.view) return;
    const next = Math.min(2, Math.max(0.25, Math.round(factor * 100) / 100));
    try {
      tab.view.setZoomFactor(next);
    } catch {
      return;
    }
    // Chromium clamps the factor (it never goes below 25%), so the picker has
    // to compensate for what the page actually rendered at, not the request.
    let applied = next;
    try {
      const actual = tab.view.getZoomFactor();
      if (actual > 0) applied = actual;
    } catch {
      // The guest throws until it attaches; the requested factor is the guess.
    }
    tab.zoom = Math.round(applied * 100) / 100;
    void syncAnnotateScale(tab);
    if (tab.id === activeId) syncZoom();
  };

  /** Runs one CDP command against the tab's guest; failures are not fatal. */
  const cdp = (tab, method, params) =>
    api.services.browser.cdp(method, params, tab.id).catch(() => undefined);

  /** Drops every emulation override so the page returns to the real viewport. */
  const clearDevice = async (tab) => {
    await cdp(tab, "Emulation.clearDeviceMetricsOverride", {});
    await cdp(tab, "Emulation.setTouchEmulationEnabled", { enabled: false });
    tab.deviceScale = 1;
  };

  /**
   * Applies (or clears) device emulation for one tab through CDP.
   *
   * `Emulation.setDeviceMetricsOverride` is the same command Chrome DevTools
   * device mode uses: it overrides the CSS viewport the page lays out in and
   * optionally scales the result to fit. Unlike page zoom there is no 0.25
   * floor on the scale, so a 300px panel can present a 1440px design.
   *
   * Clearing matters as much as setting: the guest keeps metrics and touch
   * emulation around while it lives, so returning to the panel preset must
   * reset both or the page stays in the old viewport.
   */
  const applyDevice = async (tab) => {
    if (!tab?.view) return;
    const mode = deviceMode(tab.device);
    if (mode.width <= 0) {
      await clearDevice(tab);
      return;
    }

    const frameWidth = tab.view.clientWidth || tab.view.getBoundingClientRect().width;
    const frameHeight = tab.view.clientHeight || tab.view.getBoundingClientRect().height;
    if (!(frameWidth > 0) || !(frameHeight > 0)) return;
    const designHeight = mode.height || Math.round(frameHeight);
    const scale = deviceScale(frameWidth, mode.width, designHeight, frameHeight);

    await cdp(tab, "Emulation.setDeviceMetricsOverride", {
      width: mode.width,
      height: designHeight,
      deviceScaleFactor: 1,
      mobile: mode.mobile,
      screenWidth: mode.width,
      screenHeight: designHeight,
      ...(scale < 1 ? { scale } : {}),
    });
    await cdp(tab, "Emulation.setTouchEmulationEnabled", { enabled: mode.mobile });
    tab.deviceScale = scale;
    if (tab.zoom !== 1) {
      // Zoom and emulation would fight over the viewport; the preset owns it.
      setZoom(tab, 1);
    }
    /**
     * CDP's `scale` only affects the image DevTools captures — it does not
     * shrink what the user sees (`visualViewport.scale` stays 1). So the guest
     * still lays out at 1440px inside a 307px box and only its left edge shows.
     *
     * Scaling the `<webview>` element itself fixes that without touching the
     * page: the host transform is applied after layout, so media queries keep
     * seeing the emulated 1440px viewport while the painted result is shrunk to
     * fit the panel.
     */
    applyStageScale(tab, mode, scale);
    if (tab.id === activeId) syncZoom();
  };

  /**
   * Pins the guest to its emulated CSS size and scales it into the panel.
   *
   * The geometry lives on the page wrapper as CSS variables: the base rule sets
   * `inset: 0` on the guest, and only a class can beat that without
   * `!important`.
   */
  const applyStageScale = (tab, mode, scale) => {
    const view = tab.view;
    const page = tab.root;
    if (!view || !page) return;
    if (scale >= 1) {
      page.classList.remove("scaled");
      page.style.removeProperty("--device-w");
      page.style.removeProperty("--device-h");
      page.style.removeProperty("--device-scale");
      page.style.removeProperty("--device-left");
      page.style.removeProperty("--device-top");
      return;
    }
    const frame = page.getBoundingClientRect();
    const deviceH = mode.height || Math.round((frame.height || 0) / scale);
    const shownW = mode.width * scale;
    const shownH = deviceH * scale;
    page.classList.add("scaled");
    page.style.setProperty("--device-w", `${mode.width}px`);
    page.style.setProperty("--device-h", `${deviceH}px`);
    page.style.setProperty("--device-scale", String(scale));
    page.style.setProperty("--device-left", `${Math.max(0, Math.round((frame.width - shownW) / 2))}px`);
    page.style.setProperty("--device-top", `${Math.max(0, Math.round((frame.height - shownH) / 2))}px`);
  };

  const fitTimers = new Map();
  /**
   * Re-applies the preset after the panel resized: the emulation scale is
   * derived from the panel width, so a wider panel must recompute it.
   */
  const scheduleFit = (tab) => {
    if (!tab?.view) return;
    const timer = fitTimers.get(tab.id);
    if (timer) window.clearTimeout(timer);
    fitTimers.set(
      tab.id,
      window.setTimeout(() => {
        fitTimers.delete(tab.id);
        void applyDevice(tab);
      }, 260),
    );
  };

  const updateAddress = () => {
    const tab = activeTab();
    address.value = tab?.url || "";
  };

  const activate = (id) => {
    if (!tabs.has(id)) return;
    if (!menu.hidden) setMenu(false);
    activeId = id;
    for (const [tabId, tab] of tabs) tab.root.hidden = tabId !== id;
    renderTabs();
    updateAddress();
    syncNav();
    syncCdp();
    syncZoom();
    syncAnnotate();
    const tab = tabs.get(id);
    syncFind(tab);
    if (tab?.bound) void api.services.browser.selectTab(id).catch(() => {});
    if (tab?.device && tab.device !== "panel") scheduleFit(tab);
    void syncAnnotateScale(tab);
  };

  const closeTab = (id) => {
    const tab = tabs.get(id);
    if (!tab) return;
    const index = order.indexOf(id);
    if (tab.bound) void api.services.browser.unbindTab(id).catch(() => {});
    tab.root.remove();
    tabs.delete(id);
    order.splice(index, 1);
    if (activeId === id) {
      const next = order[index] ?? order[index - 1];
      activeId = "";
      if (next) activate(next);
    }
    if (order.length === 0) {
      createTab();
      rememberSession();
      persistStore({ url: "" });
    } else {
      renderTabs();
    }
  };

  const showError = (tab, message) => {
    tab.error?.remove();
    const box = document.createElement("div");
    box.className = "b-error";
    box.dataset.role = "error";
    box.innerHTML = `<div class="b-error-title">${t("browser.loadFailed")}</div><div class="b-error-note"></div>`;
    box.querySelector(".b-error-note").textContent = message;
    tab.error = box;
    tab.root.append(box);
  };

  const bindGuest = (tab) => {
    if (tab.bound || !tab.view) return;
    let guestId;
    try {
      guestId = tab.view.getWebContentsId();
    } catch {
      return;
    }
    tab.bound = true;
    void api.services.browser
      .bindTab(tab.id, guestId)
      .then(() => {
        if (disposed || tab.id !== activeId) return;
        return api.services.browser.selectTab(tab.id);
      })
      .catch(() => {
        tab.bound = false;
      });
  };

  const ensureView = (tab, url) => {
    if (tab.view) return tab.view;
    const view = document.createElement("webview");
    view.setAttribute("webpreferences", "contextIsolation=yes,nodeIntegration=no,sandbox=yes");
    view.setAttribute("src", url);
    const loading = document.createElement("div");
    loading.className = "b-loading";
    loading.hidden = true;
    tab.view = view;
    tab.loading = loading;
    view.addEventListener("did-attach", () => bindGuest(tab));
    view.addEventListener("dom-ready", () => {
      // The old page (and its injected picker) is gone after a navigation.
      tab.annotateInjected = false;
      tab.annotateOn = false;
      tab.annotateCount = 0;
      // Guest scrollbars follow the OS setting and look heavy in a narrow
      // panel; thin them without touching pages that style inner scrollers.
      try {
        void view.insertCSS(SCROLLBAR_CSS);
      } catch {
        // Older guests reject insertCSS; the native scrollbar stays.
      }
      try {
        view.setZoomFactor(tab.zoom ?? 1);
      } catch {
        // The guest is going away; the next tab keeps its own factor.
      }
      bindGuest(tab);
      if (tab.id === activeId) {
        syncNav();
        syncAnnotate();
      }
    });
    view.addEventListener("did-start-loading", () => {
      loading.hidden = false;
    });
    view.addEventListener("did-stop-loading", () => {
      loading.hidden = true;
      if (tab.id === activeId) syncNav();
      tab.fitWidth = 0;
      // A navigation resets the guest's emulation overrides, so the preset has
      // to be re-applied once the new document has laid out.
      if (tab.device && tab.device !== "panel") void applyDevice(tab);
    });
    view.addEventListener("did-navigate", (event) => {
      tab.url = event.url;
      view.classList.toggle("file-preview", /^file:/i.test(event.url));
      if (!tab.title) {
        tab.title = hostLabel(event.url, tabLabels());
        tab.autoTitle = true;
      }
      if (tab.id === activeId) {
        address.value = event.url;
        syncNav();
      }
    });
    view.addEventListener("did-navigate-in-page", (event) => {
      if (!event.isMainFrame) return;
      tab.url = event.url;
      if (tab.id === activeId) {
        address.value = event.url;
        syncNav();
      }
    });
    view.addEventListener("page-title-updated", (event) => {
      if (!event.title) return;
      tab.title = event.title;
      tab.autoTitle = false;
      renderTabs();
    });
    view.addEventListener("did-fail-load", (event) => {
      if (event.errorCode === -3) return;
      showError(tab, event.errorDescription || t("browser.loadFailed"));
    });
    view.addEventListener("found-in-page", (event) => {
      const result = event.result ?? {};
      tab.findMatches = result.matches ?? 0;
      tab.findActive = result.activeMatchOrdinal ?? 0;
      if (tab.id === activeId) syncFind(tab);
    });
    tab.root.append(view, loading);
    return view;
  };

  const navigate = async (input, { tab = activeTab(), remember = true } = {}) => {
    const url = normalizeAddress(input);
    if (!url || !tab) return;
    tab.error?.remove();
    tab.error = undefined;
    tab.root.querySelector(".b-home")?.setAttribute("hidden", "");
    const previous = tab.view;
    tab.url = url;
    tab.title = hostLabel(url, tabLabels());
    tab.autoTitle = true;
    const view = ensureView(tab, url);
    // Local files default to a transparent canvas; browsers show white behind
    // them, so mirror that instead of letting the dark panel bleed through.
    view.classList.toggle("file-preview", /^file:/i.test(url));
    view.hidden = false;
    if (view === previous && view.getAttribute("src") === url) view.reload();
    else view.setAttribute("src", url);
    if (tab.id === activeId) {
      address.value = url;
      syncNav();
      syncCdp();
    }
    renderTabs();
    if (remember) {
      rememberSession();
      persistStore({ url });
    }
  };

  const createTab = (url = "") => {
    const id = `bt${++sequence}`;
    const page = document.createElement("div");
    page.className = "b-page";
    page.dataset.tabId = id;
    page.innerHTML = `
      <div class="b-home" data-role="home">
        ${ICONS.globe}
        <div class="b-home-title">${t("browser.homeTitle")}</div>
        <div class="b-home-note">${t("browser.homeNote")}</div>
      </div>`;
    frame.append(page);
    const tab = {
      id,
      root: page,
      view: undefined,
      loading: undefined,
      error: undefined,
      url: "",
      title: "",
      bound: false,
      zoom: 1,
      device: "panel",
      deviceScale: 1,
      fitWidth: 0,
      findMatches: 0,
      findActive: 0,
      annotateInjected: false,
      annotateOn: false,
      annotateCount: 0,
    };
    tabs.set(id, tab);
    order.push(id);
    activate(id);
    if (url) void navigate(url, { tab });
    return tab;
  };

  const clearTabs = () => {
    for (const id of [...order]) {
      const tab = tabs.get(id);
      if (tab?.bound) void api.services.browser.unbindTab(id).catch(() => {});
      tab?.root.remove();
    }
    tabs.clear();
    order.length = 0;
    activeId = "";
  };

  const restoreSession = (state) => {
    clearTabs();
    const entries = Array.isArray(state?.tabs) ? state.tabs : [];
    if (entries.length === 0) {
      createTab();
      return;
    }
    for (const entry of entries) {
      if (typeof entry?.url !== "string" || !entry.url) continue;
      const tab = createTab();
      tab.zoom = typeof entry.zoom === "number" ? entry.zoom : 1;
      // The preset is a deliberate per-tab choice, so it survives a restore.
      tab.device = deviceMode(entry.device).id;
      void navigate(entry.url, { tab, remember: false });
    }
    const index = Math.max(0, Math.min(entries.length - 1, state.activeIndex ?? 0));
    activate(order[index] ?? order[0]);
  };

  /** Browser tabs are conversation state, not a workspace-wide surface. */
  const activateSession = (nextSessionId, { initial = false, legacyUrl = "" } = {}) => {
    const key = browserSessionKey(workspaceCwd, nextSessionId);
    if (!initial && key === sessionKey) return;
    if (sessionKey) rememberSession();
    sessionKey = key;
    const state = sessionStates.get(key) ?? storeData.sessions?.[key];
    if (state && typeof state === "object") {
      restoreSession(state);
      return;
    }
    clearTabs();
    createTab(initial ? legacyUrl : "");
  };

  /**
   * A workspace switch must never reuse the previous project's session key or
   * tabs. Clear immediately, then let the engine's status event restore the
   * conversation that project was last on.
   */
  const activateWorkspace = (nextCwd) => {
    const cwd = typeof nextCwd === "string" ? nextCwd : "";
    if (!cwd || sameWorkspace(cwd, workspaceCwd)) return;
    workspaceCwd = cwd;
    if (!booted) return;
    sessionKey = "";
    clearTabs();
    createTab();
  };

  address.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void navigate(address.value);
    address.blur();
  });
  address.addEventListener("focus", () => address.select());
  back.addEventListener("click", () => {
    const view = activeTab()?.view;
    if (view?.canGoBack()) view.goBack();
  });
  forward.addEventListener("click", () => {
    const view = activeTab()?.view;
    if (view?.canGoForward()) view.goForward();
  });
  reload.addEventListener("click", () => {
    const tab = activeTab();
    if (!tab?.view) return;
    if (!tab.url) showHome(tab);
    else tab.view.reload();
  });
  external.addEventListener("click", () => {
    const url = activeTab()?.url;
    if (!url) return;
    void api.ui.openExternal(url).catch((error) => api.ui.toast(String(error), "error"));
  });
  annotateButton.addEventListener("click", () => {
    void toggleAnnotate();
  });
  // The count doubles as the disclosure for the annotation list. Re-rendering
  // from the last snapshot keeps the toggle instant instead of waiting for the
  // next poll.
  annotateCount.addEventListener("click", () => {
    if (annotateCount.getAttribute("aria-expanded") === "true") {
      annotateList.hidden = true;
      annotateCount.setAttribute("aria-expanded", "false");
      highlightAnnotation(null);
      return;
    }
    if (!annotateSnapshot || (annotateSnapshot.count ?? 0) === 0) return;
    annotateList.hidden = false;
    annotateCount.setAttribute("aria-expanded", "true");
    syncAnnotate(annotateSnapshot);
  });
  // Clearing used to be one click away from wiping every annotation with no undo.
  // Arm it instead: the first click turns the button into a confirmation, and only
  // a second click inside three seconds actually clears. Any other click (or the
  // timeout) disarms it, so a stray press costs nothing.
  let clearArmed = 0;
  const clearButton = root.querySelector('[data-action="annotate-clear"]');
  const disarmClear = () => {
    if (!clearArmed) return;
    clearTimeout(clearArmed);
    clearArmed = 0;
    clearButton.classList.remove("armed");
    clearButton.setAttribute("title", t("browser.clearAnnotations"));
    clearButton.setAttribute("aria-label", t("browser.clearAnnotations"));
  };
  clearButton.addEventListener("click", () => {
    if (!clearArmed) {
      clearArmed = window.setTimeout(disarmClear, 3000);
      clearButton.classList.add("armed");
      clearButton.setAttribute("title", t("browser.clearConfirm"));
      clearButton.setAttribute("aria-label", t("browser.clearConfirm"));
      return;
    }
    disarmClear();
    annotateList.hidden = true;
    annotateCount.setAttribute("aria-expanded", "false");
    void clearAnnotations();
    syncAnnotate();
  });
  root.querySelector('[data-action="annotate-send"]').addEventListener("click", () => {
    void sendAnnotations();
  });
  root.querySelector('[data-action="annotate-exit"]').addEventListener("click", () => {
    void exitAnnotate();
  });
  // Escape leaves annotate mode from the panel side as well. The injected script
  // handles Escape inside the page, but that only fires while the page has focus,
  // and it loses focus as soon as you touch the toolbar or the bar itself.
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.isComposing) return;
    const tab = activeTab();
    if (!tab?.annotateOn) return;
    if (annotateList && !annotateList.hidden) {
      event.preventDefault();
      annotateList.hidden = true;
      annotateCount.setAttribute("aria-expanded", "false");
      return;
    }
    event.preventDefault();
    void exitAnnotate(tab);
  });
  devtools.addEventListener("click", () => {
    setMenu(false);
    const tab = activeTab();
    if (!tab?.bound) {
      api.ui.toast(t("browser.noPage"), "error");
      return;
    }
    void api.services.browser
      .openDevTools(tab.id)
      .then(syncCdp)
      .catch((error) => api.ui.toast(String(error), "error"));
  });
  root.querySelector('[data-action="zoom-out"]').addEventListener("click", () => {
    const tab = activeTab();
    if (!tab) return;
    setZoom(tab, (tab.zoom ?? 1) - 0.1, false);
  });
  root.querySelector('[data-action="zoom-in"]').addEventListener("click", () => {
    const tab = activeTab();
    if (!tab) return;
    setZoom(tab, (tab.zoom ?? 1) + 0.1, false);
  });
  root.querySelector('[data-action="zoom-reset"]').addEventListener("click", () => {
    const tab = activeTab();
    if (!tab) return;
    setZoom(tab, 1, false);
  });
  /** Switches the active tab to a preview width preset. */
  const chooseDevice = (id) => {
    const tab = activeTab();
    if (!tab) return;
    tab.device = deviceMode(id).id;
    tab.fitWidth = 0;
    void applyDevice(tab).then(() => rememberSession());
    syncZoom();
    setDeviceMenu(false);
  };

  const setDeviceMenu = (open) => {
    deviceMenu.hidden = !open;
    deviceButton.setAttribute("aria-expanded", String(open));
  };

  deviceButton.addEventListener("click", (event) => {
    event.stopPropagation();
    setDeviceMenu(deviceMenu.hidden);
  });
  deviceMenu.addEventListener("click", (event) => {
    const item = event.target.closest("[data-device]");
    if (item) chooseDevice(item.dataset.device);
  });
  document.addEventListener("click", (event) => {
    if (deviceMenu.hidden) return;
    if (deviceMenu.contains(event.target) || deviceButton.contains(event.target)) return;
    setDeviceMenu(false);
  });

  // The page-actions menu keeps a fit entry as a shortcut: it toggles between
  // the panel preset and fitting the page, which is what the old button did.
  fitItem.addEventListener("click", () => {
    const tab = activeTab();
    if (!tab) return;
    chooseDevice(tab.device === "panel" ? "desktop" : "panel");
    setMenu(false);
  });
  menuButton.addEventListener("click", () => setMenu(menu.hidden));
  root.querySelector('[data-action="print"]').addEventListener("click", () => {
    const view = activeTab()?.view;
    if (!view) return;
    view.print();
    setMenu(false);
  });
  /**
   * Capture a region of the page, then copy it.
   *
   * Two steps, because they answer different things: the selection is geometry
   * (where on the page), the copy is pixels (what to put on the clipboard). Doing
   * it in one gesture would mean the user cannot see what they selected before
   * it lands on the clipboard, and a mis-drag would silently replace whatever
   * they copied earlier.
   */
  root.querySelector('[data-action="region"]').addEventListener("click", () => {
    const tab = activeTab();
    if (!tab?.bound || !tab.view) {
      api.ui.toast(t("browser.noPage"), "error");
      return;
    }
    setMenu(false);
    void (async () => {
      // The overlay has to live beside the webview, not inside it: a `<webview>`
      // renders only the document it loaded, so a node appended to it is never
      // painted — which is why the region capture showed no drag box at all.
      // `tab.root` is the panel-side container (`.b-page`, inset:0), so overlay
      // coordinates are the same pixels the view occupies.
      const rect = await selectRegion(tab.root ?? tab.view, { t });
      if (!rect) return;
      try {
        const shot = await api.services.browser.captureImage(tab.id, rect);
        const ok = await api.ui.clipboard.writeImage(shot.dataUrl);
        api.ui.toast(
          t(ok ? "browser.regionCopied" : "browser.regionCopyFailed"),
          ok ? "success" : "error",
        );
      } catch (error) {
        api.ui.toast(error instanceof Error ? error.message : String(error), "error");
      }
    })();
  });

  root.querySelector('[data-action="screenshot"]').addEventListener("click", () => {
    const tab = activeTab();
    if (!tab?.bound) {
      api.ui.toast(t("browser.noPage"), "error");
      return;
    }
    setMenu(false);
    // Same destination as the region capture: the clipboard. Writing a file
    // meant the user had to go find it, and the two menu items behaved
    // differently for no reason the user could see.
    void api.services.browser
      .screenshot(tab.id)
      .then(async (shot) => {
        const ok = await api.ui.clipboard.writeImage(shot.dataUrl);
        api.ui.toast(
          t(ok ? "browser.screenshotCopied" : "browser.screenshotCopyFailed"),
          ok ? "success" : "error",
        );
      })
      .catch((error) => api.ui.toast(String(error), "error"));
  });
  const closeMenuOutside = (event) => {
    if (menu.hidden) return;
    if (menu.contains(event.target) || menuButton.contains(event.target)) return;
    setMenu(false);
  };
  document.addEventListener("pointerdown", closeMenuOutside, true);
  const onMenuKey = (event) => {
    if (event.key !== "Escape" || menu.hidden) return;
    event.preventDefault();
    setMenu(false);
    menuButton.focus();
  };
  document.addEventListener("keydown", onMenuKey, true);

  findInput.addEventListener("input", () => {
    if (!findInput.value.trim()) {
      stopFind();
      return;
    }
    runFind(true, false);
  });
  findInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    runFind(!event.shiftKey, true);
  });
  root.querySelector('[data-action="find-next"]').addEventListener("click", () => runFind(true, true));
  root.querySelector('[data-action="find-prev"]').addEventListener("click", () =>
    runFind(false, true),
  );
  root.querySelector('[data-action="new-tab"]').addEventListener("click", () => {
    const tab = createTab();
    address.focus();
    void tab;
  });

  const showHome = (tab) => {
    if (!tab) return;
    tab.error?.remove();
    tab.error = undefined;
    tab.root.querySelector(".b-home")?.removeAttribute("hidden");
    if (tab.view) tab.view.hidden = true;
  };

  const openFromCommand = (event) => {
    const url = event.detail?.url ?? "";
    window.dispatchEvent(
      new CustomEvent("workbench:panel-focus", { detail: { panel: "browser.panel" } }),
    );
    const current = activeTab();
    if (!url) {
      address.focus();
      return;
    }
    const existing = order
      .map((id) => tabs.get(id))
      .find((tab) => tab?.url === url);
    if (existing) {
      activate(existing.id);
      address.focus();
      return;
    }
    // A foreign page should not replace what the user is reading.
    if (current && current.url) {
      void navigate(url, { tab: createTab() });
    } else {
      void navigate(url);
    }
    address.focus();
  };
  window.addEventListener("workbench:browser-open", openFromCommand);

  const resizeObserver =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
          const tab = activeTab();
          if (tab?.device && tab.device !== "panel") scheduleFit(tab);
        })
      : undefined;
  resizeObserver?.observe(frame);

  void Promise.all([
    api.store.get().catch(() => undefined),
    api.services.workspace.state().catch(() => undefined),
    api.services.sessions.list().catch(() => []),
    api.services.sessions.activeId
      ? api.services.sessions.activeId().catch(() => undefined)
      : undefined,
  ])
    .then(([stored, workspace, sessions, activeId]) => {
      if (disposed) return;
      if (stored && typeof stored === "object") storeData = stored;
      // A workspace event may have landed while boot was in flight; that value
      // is newer than the snapshot this promise started with.
      if (!workspaceCwd && typeof workspace?.cwd === "string") {
        workspaceCwd = workspace.cwd;
      }
      const legacyUrl = typeof stored?.url === "string" ? stored.url : "";
      const active =
        activeId ??
        (Array.isArray(sessions)
          ? sessions.find((session) => session.active)?.id
          : undefined);
      activateSession(active ?? "", { initial: true, legacyUrl });
      booted = true;
    })
    .catch(() => createTab());

  const offStatus = api.events.on("status", (state) => {
    if (state?.background) return;
    if (!booted) return;
    const next = state?.sessionId;
    if (typeof next === "string" && next) activateSession(next);
  });

  const offWorkspace = api.events.on("workspace", (state) => {
    activateWorkspace(state?.cwd);
  });

  const cdpTimer = window.setInterval(syncCdp, 4000);
  const relabel = () => {
    tablist.setAttribute("aria-label", t("browser.tabsAria"));
    const pair = (selector, key) => {
      const el = root.querySelector(selector);
      if (!el) return;
      el.title = t(key);
      el.setAttribute("aria-label", t(key));
    };
    pair('[data-action="new-tab"]', "browser.newTab");
    pair('[data-action="back"]', "browser.back");
    pair('[data-action="forward"]', "browser.forward");
    pair('[data-action="reload"]', "browser.reload");
    pair('[data-action="external"]', "browser.openExternal");
    pair('[data-action="menu"]', "browser.pageActions");
    pair('[data-action="fit-width"]', "browser.fit");
    pair('[data-action="find-prev"]', "browser.findPrev");
    pair('[data-action="find-next"]', "browser.findNext");
    pair('[data-action="zoom-out"]', "browser.zoomOut");
    pair('[data-action="zoom-in"]', "browser.zoomIn");
    pair('[data-action="zoom-reset"]', "browser.zoomReset");
    pair('[data-action="annotate-clear"]', "browser.clearAnnotations");
    pair('[data-action="annotate-exit"]', "browser.exitAnnotate");
    cdpBadge.title = t("browser.cdp");
    address.placeholder = t("browser.address");
    findInput.placeholder = t("browser.find");
    findInput.setAttribute("aria-label", t("browser.find"));
    const text = (selector, key) => {
      const el = root.querySelector(selector);
      if (el) el.textContent = t(key);
    };
    text('[data-action="print"]', "browser.print");
    text(".b-zoomrow-label", "browser.zoom");
    text('[data-action="screenshot"]', "browser.screenshot");
    text('[data-action="devtools"]', "browser.devtools");
    text('[data-action="annotate-send"]', "browser.send");
    const fit = root.querySelector('[data-action="fit"]');
    if (fit?.firstChild) fit.firstChild.textContent = t("browser.fit");
    syncAnnotate();
    syncZoom();
  };
  const offLocale = api.i18n.onChange(() => {
    relabel();
    for (const tab of tabs.values()) {
      if (tab.autoTitle && tab.url) tab.title = hostLabel(tab.url, tabLabels());
    }
    renderTabs();
  });
  // The guest owns annotation state (Esc can end the mode inside the page),
  // so the host mirrors it while the picker is open.
  const annotateTimer = window.setInterval(() => {
    const tab = activeTab();
    if (!tab?.annotateOn) return;
    void runAnnotation(
      tab,
      "window.__wanderAnnotate ? window.__wanderAnnotate.snapshot() : null",
    ).then((snapshot) => {
      if (!snapshot || tab.id !== activeId) return;
      tab.annotateCount = snapshot.count ?? 0;
      if (!snapshot.active) tab.annotateOn = false;
      syncAnnotate(snapshot);
      // The card has a "send now" button of its own. It raises a flag instead of
      // inventing a guest-to-host channel; this poll is already running while the
      // picker is open, so it carries the request. Consuming it clears the flag,
      // so one click sends once.
      // Consume before sending, and only once: the poll fires every 350 ms, and
      // `sendAnnotations` closes the mode, so a second tick that still saw the
      // flag would send an empty batch over the top of the real one.
      if (snapshot.sendNow) {
        void runAnnotation(
          tab,
          "window.__wanderAnnotate && window.__wanderAnnotate.consumeSendNow()",
        ).then((wasPending) => {
          if (wasPending) void sendAnnotations();
        });
      }
    });
  }, 350);

  return () => {
    disposed = true;
    window.clearInterval(cdpTimer);
    window.clearInterval(annotateTimer);
    resizeObserver?.disconnect();
    for (const timer of fitTimers.values()) window.clearTimeout(timer);
    fitTimers.clear();
    document.removeEventListener("pointerdown", closeMenuOutside, true);
    document.removeEventListener("keydown", onMenuKey, true);
    window.removeEventListener("workbench:browser-open", openFromCommand);
    offStatus();
    offWorkspace();
    offLocale();
    tabs.clear();
    order.length = 0;
    frame.innerHTML = "";
  };
}
