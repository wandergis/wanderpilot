import { iconSvg } from "@wanderpilot/plugin-api/icons";
import { isNewerVersion } from "@wanderpilot/plugin-api/version";
import {
  Check,
  ChevronRight,
  Copy,
  Download,
  Folder,
  Pencil,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  TriangleAlert,
  X,
} from "lucide";
import { PAGE_CSS, pageHeader } from "../../shared/page.mjs";
import { EN, ZH_CN } from "./locales.mjs";
import { isMarketSkillInstalled } from "./skill-market.mjs";

// lucide glyphs. The hand-drawn set here mixed viewBox sizes and stroke
// widths within a single map, so icons in one row had different weights.
const ICONS = {
  check: iconSvg(Check, { size: 12 }),
  warn: iconSvg(TriangleAlert, { size: 13 }),
  close: iconSvg(X, { size: 15 }),
  search: iconSvg(Search, { size: 14 }),
  plus: iconSvg(Plus, { size: 13 }),
  import: iconSvg(Download, { size: 13 }),
  refresh: iconSvg(RotateCw, { size: 13 }),
  folder: iconSvg(Folder, { size: 13 }),
  spark: iconSvg(Sparkles, { size: 13 }),
  copy: iconSvg(Copy, { size: 13 }),
  pencil: iconSvg(Pencil, { size: 13 }),
  chevron: iconSvg(ChevronRight, { size: 10 }),
};


const STYLE = `${PAGE_CSS}
[data-pw-ui="customize"] { display:flex; height:100%; min-height:0; color:var(--color-text); }
[data-pw-ui="customize"] { flex-direction:column; }
[data-pw-ui="customize"] .cu-shell { display:grid; grid-template-columns:minmax(0,1fr); flex:1; min-height:0; padding:18px 26px 20px; }
[data-pw-ui="customize"] .cu-main { display:flex; flex-direction:column; min-width:0; min-height:0; flex:1; }
[data-pw-ui="customize"] .cu-toolbar { display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding:0 4px 12px 0; }
[data-pw-ui="customize"] .cu-search { position:relative; flex:1; max-width:320px; }
[data-pw-ui="customize"] .cu-search svg { position:absolute; left:10px; top:50%; transform:translateY(-50%); color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-search input { width:100%; box-sizing:border-box; padding:7px 10px 7px 30px; border:1px solid var(--color-border); border-radius:7px; background:var(--color-code-bg); color:var(--color-text); font:11.5px var(--font-ui); outline:none; }
[data-pw-ui="customize"] .cu-search input:focus { border-color:var(--color-border-strong); box-shadow:0 0 0 2px var(--color-accent-soft); }
[data-pw-ui="customize"] .cu-chip { padding:5px 10px; border:1px solid var(--color-border); border-radius:999px; background:transparent; color:var(--color-text-muted); font:11px var(--font-ui); }
[data-pw-ui="customize"] .cu-chip.active { border-color:var(--color-border-strong); color:var(--color-text); background:var(--color-selection); }
[data-pw-ui="customize"] .cu-tabs { display:flex; align-items:center; gap:2px; flex-basis:100%; border-bottom:1px solid var(--color-border); margin-bottom:4px; }
[data-pw-ui="customize"] .cu-tab { padding:6px 10px 7px; border:none; border-bottom:2px solid transparent; margin-bottom:-1px; background:transparent; color:var(--color-text-muted); font:500 11.5px var(--font-ui); cursor:pointer; }
[data-pw-ui="customize"] .cu-tab:hover { color:var(--color-text); }
[data-pw-ui="customize"] .cu-tab.active { color:var(--color-text); border-bottom-color:var(--color-accent); font-weight:600; }
[data-pw-ui="customize"] .cu-dsh-home { display:inline-flex; align-items:center; gap:6px; max-width:min(46vw,520px); padding:5px 9px; border:1px solid var(--color-border); border-radius:6px; background:var(--color-code-bg); font:10.5px var(--font-mono); color:var(--color-text-muted); }
[data-pw-ui="customize"] .cu-dsh-home span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="customize"] .cu-dsh-sources { display:inline-flex; gap:4px; }
[data-pw-ui="customize"] .cu-skill-market-search { flex:1; max-width:420px; }
[data-pw-ui="customize"] .cu-dsh-home-field { display:inline-flex; align-items:center; gap:7px; flex:1; min-width:260px; max-width:min(52vw,560px); padding:0 10px; border:1px solid var(--color-border); border-radius:7px; background:var(--color-code-bg); color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-dsh-home-field:focus-within { border-color:var(--color-border-strong); box-shadow:0 0 0 2px var(--color-accent-soft); }
[data-pw-ui="customize"] .cu-dsh-home-field input { flex:1; min-width:0; padding:7px 0; border:none; background:transparent; color:var(--color-text); font:11.5px var(--font-mono); outline:none; }
[data-pw-ui="customize"] .cu-dsh-market-search { flex:1; min-width:220px; max-width:420px; padding:7px 10px; border:1px solid var(--color-border); border-radius:7px; background:var(--color-code-bg); color:var(--color-text); font:11.5px var(--font-ui); outline:none; }
[data-pw-ui="customize"] .cu-dsh-market-search:focus { border-color:var(--color-border-strong); box-shadow:0 0 0 2px var(--color-accent-soft); }
[data-pw-ui="customize"] .cu-dsh-select { padding:6px 8px; border:1px solid var(--color-border); border-radius:7px; background:var(--color-code-bg); color:var(--color-text); font:11.5px var(--font-ui); outline:none; }
[data-pw-ui="customize"] .cu-dsh-select:focus { border-color:var(--color-accent); }
[data-pw-ui="customize"] .cu-dsh-market-list { display:flex; flex-direction:column; }
[data-pw-ui="customize"] .cu-dsh-card { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:10px; padding:10px 12px; border-bottom:1px solid var(--color-border); }
[data-pw-ui="customize"] .cu-dsh-card:last-child { border-bottom:none; }
[data-pw-ui="customize"] .cu-dsh-card:hover { background:var(--color-selection); }
[data-pw-ui="customize"] .cu-dsh-card input[type="checkbox"] { margin:0; accent-color:var(--color-accent); }
[data-pw-ui="customize"] .cu-dsh-card-main { min-width:0; }
[data-pw-ui="customize"] .cu-dsh-group-note { margin:0 0 4px; }
[data-pw-ui="customize"] .cu-dsh-row-actions { display:flex; gap:4px; align-items:center; flex:none; }
[data-pw-ui="customize"] .cu-dsh-row-actions .cu-btn { padding:0 7px; height:22px; font-size:10.5px; }
[data-pw-ui="customize"] .cu-dsh-blocker { display:flex; gap:5px; align-items:flex-start; margin-top:5px; padding:4px 6px; border-left:2px solid var(--color-warning); background:color-mix(in srgb, var(--color-warning) 8%, transparent); font-size:10px; line-height:1.5; color:var(--color-text-dim); border-radius:2px; }
[data-pw-ui="customize"] .cu-dsh-blocker svg { flex:none; margin-top:1.5px; color:var(--color-warning); }
[data-pw-ui="customize"] .cu-dsh-reasons { display:flex; flex-direction:column; gap:2px; margin-top:4px; font-size:10px; line-height:1.5; color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-tag.cu-dsh-auto { border-color:color-mix(in srgb, var(--color-success) 55%, transparent); color:var(--color-success); }
[data-pw-ui="customize"] .cu-tag.cu-dsh-partial { border-color:color-mix(in srgb, var(--color-warning) 55%, transparent); color:var(--color-warning); }
[data-pw-ui="customize"] .cu-tag.cu-dsh-port { border-color:color-mix(in srgb, var(--color-accent) 55%, transparent); color:var(--color-accent); }
[data-pw-ui="customize"] .cu-dsh-contents { display:flex; flex-wrap:wrap; gap:4px; margin-top:4px; }
/* The compatibility list is the one part of a card a user should read before
   installing, so it gets a marker column rather than a badge: a check reads at
   a glance where a word has to be parsed. */
[data-pw-ui="customize"] .cu-dsh-card-compat { display:inline-flex; align-items:center; gap:6px; margin-top:3px; font:9.5px var(--font-mono); }
[data-pw-ui="customize"] .cu-dsh-card-compat[data-status="native"] { color:var(--color-success); }
[data-pw-ui="customize"] .cu-dsh-card-compat[data-status="partial"] { color:var(--color-warning); }
[data-pw-ui="customize"] .cu-dsh-card-compat[data-status="none"] { color:var(--color-danger); }
[data-pw-ui="customize"] .cu-dsh-card-fetched { margin-left:4px; padding:0 4px; border:1px solid currentColor; border-radius:3px; opacity:.6; }
[data-pw-ui="customize"] .cu-dsh-compat { margin-top:6px; }
[data-pw-ui="customize"] .cu-dsh-compat summary { display:inline-flex; align-items:center; gap:6px; cursor:pointer; font:10.5px var(--font-ui); color:var(--color-text-muted); }
[data-pw-ui="customize"] .cu-dsh-compat summary:hover { color:var(--color-text); }
[data-pw-ui="customize"] .cu-dsh-compat-count { font:9.5px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-dsh-compat ul { margin:5px 0 0; padding:0; list-style:none; display:flex; flex-direction:column; gap:3px; }
[data-pw-ui="customize"] .cu-dsh-cap { display:grid; grid-template-columns:12px minmax(0,1fr); gap:7px; align-items:baseline; font:10.5px/1.5 var(--font-ui); }
[data-pw-ui="customize"] .cu-dsh-cap-mark { font:10px var(--font-mono); text-align:center; }
[data-pw-ui="customize"] .cu-dsh-cap[data-status="native"] .cu-dsh-cap-mark { color:var(--color-success); }
[data-pw-ui="customize"] .cu-dsh-cap[data-status="partial"] .cu-dsh-cap-mark { color:var(--color-warning); }
[data-pw-ui="customize"] .cu-dsh-cap[data-status="none"] .cu-dsh-cap-mark { color:var(--color-danger); }
[data-pw-ui="customize"] .cu-dsh-cap-name { color:var(--color-text); }
[data-pw-ui="customize"] .cu-dsh-cap-note { display:block; color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-dsh-cap-src { display:block; font:9.5px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-dsh-chip { padding:1px 5px; border:1px solid var(--color-border); border-radius:4px; font:9px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-btn { display:inline-flex; align-items:center; gap:6px; padding:6px 11px; border:1px solid var(--color-border-strong); border-radius:7px; background:var(--color-panel-raised); color:var(--color-text); font:600 11.5px var(--font-ui); cursor:pointer; }
[data-pw-ui="customize"] .cu-btn:hover { border-color:var(--color-accent); }
[data-pw-ui="customize"] .cu-btn.ghost { border-color:var(--color-border); background:transparent; color:var(--color-text-muted); font-weight:500; }
[data-pw-ui="customize"] .cu-btn.ghost:hover { color:var(--color-text); }
/*
 * 安装中：一个 11px 的转圈 + 「安装中…」。
 *
 * 转圈的意义不是「装饰」—— 它让「还在动」这件事在视觉上成立。纯文字
 * 「安装中…」看三秒就会让怀疑它卡住了。
 *
 * 用 currentColor 描边，跟着按钮的前景色走（primary 按钮上是白字白圈）。
 */
[data-pw-ui="customize"] .cu-btn.is-busy { cursor:default; opacity:.85; }
[data-pw-ui="customize"] .cu-spinner {
  width:11px; height:11px; flex:none; border-radius:50%;
  border:1.6px solid color-mix(in oklab, currentColor 28%, transparent);
  border-top-color:currentColor;
  animation:cu-spin .7s linear infinite;
}
@keyframes cu-spin { to { transform:rotate(360deg); } }
/* 系统设置里关掉动效时不要转 —— 那是个会让人不适的无意义动画 */
@media (prefers-reduced-motion: reduce) {
  [data-pw-ui="customize"] .cu-spinner { animation:none; border-top-color:transparent; }
}
[data-pw-ui="customize"] .cu-icon-btn { display:grid; place-items:center; width:28px; height:28px; border:1px solid transparent; border-radius:6px; background:transparent; color:var(--color-text-dim); cursor:pointer; padding:0; }
[data-pw-ui="customize"] .cu-icon-btn:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="customize"] .cu-body { flex:1; min-height:0; overflow:auto; padding:0 4px 4px 0; }
[data-pw-ui="customize"] .cu-group { margin:6px 0 14px; font:600 10.5px var(--font-ui); letter-spacing:.14em; text-transform:uppercase; color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-source-note { margin:2px 0 14px; font-size:11.5px; line-height:1.5; color:var(--color-text-muted); }
/* Market cards: a grid, because every item here is something you have not got
   yet — the job is browsing and comparing, not scanning a list you manage. */
[data-pw-ui="customize"] .cu-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(268px,1fr)); gap:10px; padding:0 2px 4px; }
[data-pw-ui="customize"] .cu-card { display:flex; flex-direction:column; gap:9px; padding:12px; border:1px solid var(--color-border); border-radius:10px; background:var(--color-surface); transition:border-color .12s ease, background .12s ease; }
[data-pw-ui="customize"] .cu-card:hover { border-color:var(--color-border-strong); background:var(--color-surface-hover, var(--color-surface)); }
/* An installed card keeps full contrast. Dimming the whole card said "unavailable"
   — which is the opposite of what just happened — and it made the one card you
   had acted on the hardest to read. The state lives in the chip instead. */
[data-pw-ui="customize"] .cu-card.is-installed { border-color:color-mix(in oklab, var(--color-success) 32%, var(--color-border)); }
[data-pw-ui="customize"] .cu-card-head { display:flex; align-items:center; gap:10px; min-width:0; }
[data-pw-ui="customize"] .cu-tile-lg { width:36px; height:36px; font-size:13px; flex:none; }
[data-pw-ui="customize"] .cu-card-title { min-width:0; }
[data-pw-ui="customize"] .cu-card-sub { margin-top:2px; font:10.5px var(--font-mono); color:var(--color-text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="customize"] .cu-card-desc { flex:1; font:11.5px/1.55 var(--font-ui); color:var(--color-text-muted); display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; }
[data-pw-ui="customize"] .cu-card-foot { display:flex; align-items:center; gap:6px; }
[data-pw-ui="customize"] .cu-card-tags { flex:1; display:flex; gap:4px; flex-wrap:wrap; min-width:0; }
/* The installed state reads as a settled fact, not a faded button: same box as
   the primary action so the card does not change height, but flat and quiet so
   nothing invites a second click. */
[data-pw-ui="customize"] .cu-card-state { display:inline-flex; align-items:center; gap:5px; padding:5px 9px; border:1px solid color-mix(in oklab, var(--color-success) 38%, transparent); border-radius:6px; background:color-mix(in oklab, var(--color-success) 9%, transparent); font:10.5px var(--font-ui); color:var(--color-success); }
[data-pw-ui="customize"] .cu-btn-primary { border-color:var(--color-accent); background:var(--color-accent); color:var(--color-accent-contrast, #fff); }
[data-pw-ui="customize"] .cu-btn-primary:hover { filter:brightness(1.08); }
[data-pw-ui="customize"] .cu-row { display:grid; grid-template-columns:32px minmax(0,1fr) auto; gap:11px; align-items:center; padding:7px 10px; border:1px solid transparent; border-radius:8px; }
[data-pw-ui="customize"] .cu-row + .cu-row { margin-top:2px; }
[data-pw-ui="customize"] .cu-row:hover { background:var(--color-selection); }
[data-pw-ui="customize"] .cu-row.off { opacity:.6; }
/* The name is the affordance, so it has to look like one without turning the
   whole row into a link — the switch and the buttons live here too. */
[data-pw-ui="customize"] .cu-name-toggle { font:inherit; color:inherit; background:none; border:0; padding:0; cursor:pointer; text-align:left; border-bottom:1px dashed var(--color-border-strong); }
[data-pw-ui="customize"] .cu-name-toggle:hover { border-bottom-color:var(--color-accent); color:var(--color-accent); }
[data-pw-ui="customize"] .cu-name-toggle:focus-visible { outline:2px solid var(--color-accent); outline-offset:2px; border-radius:3px; }
/* A distinctly darker panel than the row behind it, so the body reads as an
   inset. 240px is roughly a screen of prose — enough to judge the skill without
   pushing every other row out of view. */
/* A dialog rather than an inline expansion: a few thousand characters inside a
   row pushes every neighbour off screen, and comparing two skills becomes a
   scroll-and-lose-your-place exercise. */
[data-pw-ui="customize"] .cu-doc-layer { position:fixed; inset:0; z-index:var(--z-app-blocking); display:flex; align-items:center; justify-content:center; padding:32px; background:color-mix(in srgb, var(--color-canvas) 82%, transparent); }
[data-pw-ui="customize"] .cu-doc { display:flex; flex-direction:column; width:min(720px, 100%); max-height:min(78vh, 720px); border:1px solid var(--color-border-strong); border-radius:11px; background:var(--color-panel-raised); box-shadow:0 18px 48px var(--color-shadow); overflow:hidden; }
[data-pw-ui="customize"] .cu-doc-head { display:flex; align-items:center; gap:10px; padding:12px 12px 10px 16px; border-bottom:1px solid var(--color-border); }
[data-pw-ui="customize"] .cu-doc-title { flex:1; min-width:0; font:600 13px var(--font-ui); color:var(--color-text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="customize"] .cu-doc-close { display:inline-flex; align-items:center; justify-content:center; width:var(--panel-control-size,20px); height:var(--panel-control-size,20px); border:0; border-radius:5px; background:transparent; color:var(--color-text-muted); cursor:pointer; }
[data-pw-ui="customize"] .cu-doc-close:hover { background:var(--color-selection); color:var(--color-text); }
/* The path is the only thing here that says which skill this is, so it is a
   readable row rather than a caption: full width, click-to-copy, and the name never
   truncates. Hover says it is copyable; the toast confirms it happened. */
[data-pw-ui="customize"] .cu-doc-meta { display:flex; align-items:center; gap:0; width:100%; min-width:0; padding:7px 16px; border:0; border-bottom:1px solid var(--color-border); background:transparent; font:10.5px var(--font-mono); color:var(--color-text-muted); text-align:left; cursor:pointer; }
[data-pw-ui="customize"] .cu-doc-meta:hover { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="customize"] .cu-doc-dir { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--color-text-muted); }
[data-pw-ui="customize"] .cu-doc-name { flex:none; color:var(--color-text); }
[data-pw-ui="customize"] .cu-doc-body { flex:1; min-height:0; overflow:auto; padding:14px 18px 16px; font:11.5px/1.7 var(--font-ui); color:var(--color-text-muted); }
[data-pw-ui="customize"] .cu-doc-body h3,
[data-pw-ui="customize"] .cu-doc-body h4,
[data-pw-ui="customize"] .cu-doc-body h5 { margin:14px 0 5px; color:var(--color-text); font-size:12px; font-weight:600; }
[data-pw-ui="customize"] .cu-doc-body h3:first-child { margin-top:0; }
[data-pw-ui="customize"] .cu-doc-body p { margin:0 0 8px; }
[data-pw-ui="customize"] .cu-doc-body ul,
[data-pw-ui="customize"] .cu-doc-body ol { margin:0 0 8px; padding-left:18px; }
[data-pw-ui="customize"] .cu-doc-body li { margin-bottom:3px; }
[data-pw-ui="customize"] .cu-doc-body code { font-family:var(--font-mono); font-size:10.5px; background:var(--color-selection); border-radius:3px; padding:1px 4px; }
[data-pw-ui="customize"] .cu-doc-body pre { margin:0 0 8px; padding:9px 11px; border-radius:6px; background:var(--color-code-bg); overflow:auto; }
[data-pw-ui="customize"] .cu-doc-body pre code { background:none; padding:0; }
[data-pw-ui="customize"] .cu-doc-body table { border-collapse:collapse; margin:0 0 10px; font-size:10.5px; width:100%; table-layout:fixed; }
[data-pw-ui="customize"] .cu-doc-body th,
[data-pw-ui="customize"] .cu-doc-body td { border:1px solid var(--color-border); padding:4px 8px; text-align:left; vertical-align:top; overflow-wrap:anywhere; }
[data-pw-ui="customize"] .cu-doc-body th { background:var(--color-selection); color:var(--color-text); font-weight:600; }
[data-pw-ui="customize"] .cu-tile { display:grid; place-items:center; width:32px; height:32px; border:1px solid var(--color-border); border-radius:8px; background:var(--color-code-bg); font:500 12px var(--font-mono); color:var(--color-text-muted); text-transform:uppercase; }
[data-pw-ui="customize"] .cu-name { display:flex; align-items:center; gap:7px; font:600 12.5px var(--font-ui); }
[data-pw-ui="customize"] .cu-name-alt { font:400 10.5px var(--font-ui); color:var(--color-text-dim); letter-spacing:.02em; }
[data-pw-ui="customize"] .cu-tag { font:9px var(--font-mono); color:var(--color-text-dim); border:1px solid var(--color-border); border-radius:4px; padding:1px 4px; text-transform:uppercase; letter-spacing:.05em; }
[data-pw-ui="customize"] .cu-desc { margin-top:2px; font-size:11px; line-height:1.45; color:var(--color-text-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="customize"] .cu-meta { margin-top:3px; font:10px var(--font-mono); color:var(--color-text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="customize"] .cu-actions { display:flex; align-items:center; gap:6px; }
[data-pw-ui="customize"] .cu-switch { width:30px; height:17px; border-radius:999px; border:1px solid var(--color-border-strong); background:var(--color-panel); position:relative; cursor:pointer; padding:0; }
[data-pw-ui="customize"] .cu-switch span { position:absolute; top:2px; left:2px; width:11px; height:11px; border-radius:50%; background:var(--color-text-dim); transition:transform .14s ease, background .14s ease; }
[data-pw-ui="customize"] .cu-switch[aria-checked="true"] { background:var(--color-accent-soft); border-color:var(--color-accent); }
[data-pw-ui="customize"] .cu-switch[aria-checked="true"] span { transform:translateX(13px); background:var(--color-accent); }
[data-pw-ui="customize"] .cu-remove { border:1px solid transparent; border-radius:5px; background:transparent; color:var(--color-text-dim); font:10.5px var(--font-ui); padding:3px 7px; cursor:pointer; }
[data-pw-ui="customize"] .cu-remove:hover { border-color:var(--color-border); color:var(--color-text); background:var(--color-selection); }
[data-pw-ui="customize"] .cu-remove.confirm { border-color:var(--color-danger); color:var(--color-danger); }
[data-pw-ui="customize"] .cu-empty { padding:26px 6px; color:var(--color-text-dim); font-size:11.5px; line-height:1.7; }
[data-pw-ui="customize"] .cu-form { display:grid; gap:6px; margin:2px 0 14px; padding:12px; border:1px solid var(--color-border); border-radius:9px; background:var(--color-code-bg); }
[data-pw-ui="customize"] .cu-form .row { display:flex; gap:6px; }
[data-pw-ui="customize"] .cu-input { flex:1; min-width:0; box-sizing:border-box; padding:6px 9px; border:1px solid var(--color-border); border-radius:6px; background:var(--color-panel); color:var(--color-text); font:11.5px var(--font-ui); outline:none; }
[data-pw-ui="customize"] .cu-input:focus { border-color:var(--color-accent); }
[data-pw-ui="customize"] .cu-note { margin:10px 0 0; font-size:10.5px; line-height:1.6; color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-caps { display:flex; flex-wrap:wrap; gap:4px; margin-top:4px; }
[data-pw-ui="customize"] .cu-cap { font:9px var(--font-mono); color:var(--color-text-dim); border:1px solid var(--color-border); border-radius:4px; padding:1px 4px; }
[data-pw-ui="customize"] .cu-cap.lazy { border-style:dashed; }
[data-pw-ui="customize"] .cu-config { margin:0 0 6px 43px; }
[data-pw-ui="customize"] .cu-tag-button { background:transparent; cursor:pointer; }
[data-pw-ui="customize"] .cu-tag-button:hover { border-color:var(--color-danger); color:var(--color-danger); }
[data-pw-ui="customize"] .cu-tag-error { border-color:var(--color-danger); color:var(--color-danger); }
[data-pw-ui="customize"] .cu-error-row { align-items:flex-start; }
[data-pw-ui="customize"] .cu-error-body { display:grid; gap:8px; margin:4px 0 8px 43px; }
[data-pw-ui="customize"] .cu-error-hint { margin:8px 0 4px 43px; }
[data-pw-ui="customize"] .cu-error-label { font:600 10.5px var(--font-ui); letter-spacing:.14em; text-transform:uppercase; color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-error-pre { margin:0; padding:10px 12px; border:1px solid var(--color-border); border-radius:8px; background:var(--color-code-bg); color:var(--color-text); font:10px/1.55 var(--font-mono); white-space:pre-wrap; overflow-wrap:anywhere; max-height:320px; overflow:auto; }
[data-pw-ui="customize"] .cu-error-message { border-color:var(--color-danger); color:var(--color-danger); }
[data-pw-ui="customize"] .cu-error-stack > summary { margin-bottom:6px; font:10px var(--font-ui); color:var(--color-text-dim); cursor:pointer; }
[data-pw-ui="customize"] .cu-error-caps { display:flex; flex-wrap:wrap; gap:4px; margin:0 0 8px 43px; }
[data-pw-ui="customize"] .cu-logs { margin:0 0 8px 43px; border:1px solid var(--color-border); border-radius:8px; background:var(--color-code-bg); }
[data-pw-ui="customize"] .cu-logs-head { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 10px; border-bottom:1px solid var(--color-border); font:600 10px var(--font-ui); letter-spacing:.12em; text-transform:uppercase; color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-logs-tools { display:flex; gap:6px; }
[data-pw-ui="customize"] .cu-logs-tools .cu-btn { padding:2px 7px; font-size:10px; }
[data-pw-ui="customize"] .cu-logs-empty { padding:12px 10px; font-size:10.5px; color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-log { display:grid; grid-template-columns:44px 58px minmax(0,1fr); gap:8px; align-items:baseline; padding:4px 10px; border-top:1px solid var(--color-border); font:10px/1.5 var(--font-mono); }
[data-pw-ui="customize"] .cu-log:first-of-type { border-top:none; }
[data-pw-ui="customize"] .cu-log-level { text-transform:uppercase; color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-log-level.warn { color:var(--color-warning, #d29922); }
[data-pw-ui="customize"] .cu-log-level.error { color:var(--color-danger); }
[data-pw-ui="customize"] .cu-log-time { color:var(--color-text-dim); font-variant-numeric:tabular-nums; }
[data-pw-ui="customize"] .cu-log-msg { color:var(--color-text); white-space:pre-wrap; overflow-wrap:anywhere; }
[data-pw-ui="customize"] .cu-log-detail { grid-column:2 / -1; margin:2px 0 4px; padding:5px 7px; border-radius:5px; background:var(--color-panel); color:var(--color-text-muted); font:10.5px/1.45 var(--font-mono); white-space:pre-wrap; overflow-wrap:anywhere; }
[data-pw-ui="customize"] .cu-config > summary { display:inline-flex; align-items:center; gap:6px; padding:3px 4px; list-style:none; cursor:pointer; font:10.5px var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-config > summary::-webkit-details-marker { display:none; }
[data-pw-ui="customize"] .cu-config > summary::before { content:""; width:5px; height:5px; border-right:1.5px solid currentColor; border-bottom:1.5px solid currentColor; transform:rotate(-45deg); }
[data-pw-ui="customize"] .cu-config[open] > summary::before { transform:rotate(45deg); }
[data-pw-ui="customize"] .cu-config > summary:hover { color:var(--color-text); }
[data-pw-ui="customize"] .cu-config-grid { display:grid; gap:8px; margin-top:4px; padding:10px 12px; border:1px solid var(--color-border); border-radius:8px; background:var(--color-code-bg); }
[data-pw-ui="customize"] .cu-config-field { display:grid; grid-template-columns:minmax(110px,.55fr) minmax(0,1fr); gap:10px; align-items:center; }
[data-pw-ui="customize"] .cu-config-text { min-width:0; }
[data-pw-ui="customize"] .cu-config-label { font:600 11px var(--font-ui); color:var(--color-text); }
[data-pw-ui="customize"] .cu-config-desc { margin-top:2px; font-size:10px; line-height:1.5; color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-config-field input, [data-pw-ui="customize"] .cu-config-field select { width:100%; box-sizing:border-box; padding:5px 8px; border:1px solid var(--color-border); border-radius:6px; background:var(--color-panel); color:var(--color-text); font:11px var(--font-ui); outline:none; }
[data-pw-ui="customize"] .cu-config-field input:focus, [data-pw-ui="customize"] .cu-config-field select:focus { border-color:var(--color-accent); }
[data-pw-ui="customize"] .cu-config-check { display:flex; align-items:center; gap:7px; font:11px var(--font-ui); color:var(--color-text); }
[data-pw-ui="customize"] .cu-config-check input { width:auto; margin:0; }
[data-pw-ui="customize"] .cu-config-foot { display:flex; justify-content:flex-end; }
[data-pw-ui="customize"] .cu-profile { margin-top:20px; padding-top:14px; border-top:1px solid var(--color-border); }
[data-pw-ui="customize"] .cu-profile-group { border:1px solid var(--color-border); border-radius:7px; background:var(--color-code-bg); margin-bottom:6px; overflow:hidden; }
[data-pw-ui="customize"] .cu-profile-group > summary { display:flex; align-items:center; gap:8px; padding:7px 10px; list-style:none; cursor:pointer; font:600 11px var(--font-ui); color:var(--color-text-muted); }
[data-pw-ui="customize"] .cu-profile-group > summary::-webkit-details-marker { display:none; }
[data-pw-ui="customize"] .cu-profile-group > summary::before { content:""; width:5px; height:5px; flex:none; border-right:1.5px solid var(--color-text-dim); border-bottom:1.5px solid var(--color-text-dim); transform:rotate(-45deg); }
[data-pw-ui="customize"] .cu-profile-group[open] > summary::before { transform:rotate(45deg); }
[data-pw-ui="customize"] .cu-profile-count { margin-left:auto; font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="customize"] .cu-profile-list { margin:0; padding:0 10px 7px; list-style:none; }
[data-pw-ui="customize"] .cu-profile-path { display:flex; gap:6px; padding:5px 0; border-top:1px solid color-mix(in srgb, var(--color-border) 65%, transparent); font:10px/1.55 var(--font-mono); color:var(--color-text-muted); }
[data-pw-ui="customize"] .cu-profile-path:first-child { border-top:0; }
[data-pw-ui="customize"] .cu-profile-path code { min-width:0; overflow-wrap:anywhere; word-break:break-word; }
[data-pw-ui="customize"] .cu-profile-empty { padding:5px 10px 8px; font:10.5px/1.6 var(--font-ui); color:var(--color-text-dim); white-space:pre-line; }
[data-pw-ui="customize"] .mcp-form { gap:10px; }
[data-pw-ui="customize"] .mcp-form-head { display:flex; align-items:center; justify-content:space-between; gap:10px; }
[data-pw-ui="customize"] .mcp-form-title { font:600 12px var(--font-ui); }
[data-pw-ui="customize"] .mcp-modes, [data-pw-ui="customize"] .mcp-segment { display:inline-flex; align-self:flex-start; width:fit-content; padding:2px; border:1px solid var(--color-border); border-radius:7px; background:var(--color-panel); }
[data-pw-ui="customize"] .mcp-modes button, [data-pw-ui="customize"] .mcp-segment button { border:0; background:transparent; color:var(--color-text-muted); font:11px var(--font-ui); padding:4px 11px; border-radius:5px; cursor:pointer; }
[data-pw-ui="customize"] .mcp-modes button:hover, [data-pw-ui="customize"] .mcp-segment button:hover { color:var(--color-text); }
[data-pw-ui="customize"] .mcp-modes button.active, [data-pw-ui="customize"] .mcp-segment button.active { background:var(--color-panel-raised); color:var(--color-text); box-shadow:0 1px 2px color-mix(in srgb, var(--color-text) 10%, transparent); }
[data-pw-ui="customize"] .mcp-field { display:flex; flex-direction:column; gap:4px; }
[data-pw-ui="customize"] .mcp-label { font:600 10px var(--font-ui); letter-spacing:.06em; text-transform:uppercase; color:var(--color-text-dim); }
[data-pw-ui="customize"] .mcp-hint { font-size:10.5px; line-height:1.5; color:var(--color-text-dim); }
[data-pw-ui="customize"] .mcp-pairs { display:flex; flex-direction:column; gap:4px; }
[data-pw-ui="customize"] .mcp-pair { display:grid; grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr) 26px; gap:4px; align-items:center; }
[data-pw-ui="customize"] .mcp-pair .cu-icon-btn { width:26px; height:26px; }
[data-pw-ui="customize"] .mcp-add-row { align-self:flex-start; padding:3px 8px; font-size:10.5px; }
[data-pw-ui="customize"] .mcp-timeout .cu-input { max-width:120px; }
[data-pw-ui="customize"] .mcp-json { min-height:160px; resize:vertical; font:11px/1.55 var(--font-mono); white-space:pre; }
[data-pw-ui="customize"] .mcp-error { display:none; padding:6px 8px; border:1px solid var(--color-danger); border-radius:6px; color:var(--color-danger); font-size:11px; line-height:1.5; }
[data-pw-ui="customize"] .mcp-error.visible { display:block; }
[data-pw-ui="customize"] .mcp-form-foot { display:flex; justify-content:flex-end; }
[data-pw-ui="customize"] .cu-mcp-tools { margin-top:6px; }
[data-pw-ui="customize"] .cu-mcp-tools > summary { display:inline-flex; align-items:center; gap:5px; list-style:none; cursor:pointer; font:10.5px var(--font-ui); color:var(--color-text-muted); }
[data-pw-ui="customize"] .cu-mcp-tools > summary::-webkit-details-marker { display:none; }
[data-pw-ui="customize"] .cu-mcp-tools > summary:hover { color:var(--color-text); }
[data-pw-ui="customize"] .cu-mcp-tools > summary i { width:6px; height:6px; border-radius:50%; background:var(--color-success); }
[data-pw-ui="customize"] .cu-mcp-tools > summary svg { color:var(--color-text-dim); transition:transform .15s ease; }
[data-pw-ui="customize"] .cu-mcp-tools[open] > summary svg { transform:rotate(90deg); }
[data-pw-ui="customize"] .cu-row:has(.cu-mcp-tools[open]) { align-items:start; }
[data-pw-ui="customize"] .cu-row:has(.cu-mcp-tools[open]) .cu-tile,
[data-pw-ui="customize"] .cu-row:has(.cu-mcp-tools[open]) .cu-actions { margin-top:2px; }
[data-pw-ui="customize"] .cu-mcp-tools ul { display:flex; flex-direction:column; gap:7px; margin:7px 0 1px; padding:0 0 0 11px; list-style:none; border-left:1px solid var(--color-border); }
[data-pw-ui="customize"] .cu-mcp-tools li { display:flex; flex-direction:column; gap:2px; }
[data-pw-ui="customize"] .cu-mcp-tools li b { font:500 11px var(--font-mono); color:var(--color-text); }
[data-pw-ui="customize"] .cu-mcp-tools li span { font:10.5px/1.55 var(--font-ui); color:var(--color-text-muted); }
`;

const SECTIONS = ["plugins", "skills", "extensions", "mcp"];

const sectionTitle = (id, t) => t(`customize.section.${id}`);
const sectionDescription = (id, t) => t(`customize.desc.${id}`);

const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const monogram = (name) => escapeHtml(String(name ?? "?").trim().slice(0, 1) || "?");

/**
 * Renders a SKILL.md well enough to read it.
 *
 * Deliberately not a markdown library. The point is to answer "what does this
 * skill actually do", and a SKILL.md is headings, lists, paragraphs, inline
 * code and fenced blocks — four constructs. Adding a parser (and its update
 * surface) to show a file that ships inside the app is not a good trade.
 *
 * Every branch escapes first and wraps second, so the only HTML that appears is
 * the tags this function writes. No raw pass-through, which is what makes a
 * hand-written renderer acceptable here at all.
 */
export const renderSkillMarkdown = (source) => {
  // Bold first, then code. The reverse order wraps the backticks in <code>
  // before the bold pass can see them, and `[^*]+` cannot match across the tag
  // that produced — `**不要用 \`| head\` 之类的**` silently stayed literal.
  // The bold body is lazy so it stops at the first closing `**` rather than the
  // last one in the line.
  const inline = (text) =>
    escapeHtml(text)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");

  /**
   * Joins soft-wrapped paragraph lines.
   *
   * A SKILL.md written in an 80-column editor breaks a bold sentence across
   * lines: `**不要用` on one, `…限制输出**` on the next. Rendering line by line
   * never closes that span, so the asterisks survive into the output — which is
   * exactly what happened to data-analysis.
   *
   * Only plain prose is joined. Headings, list items, table rows and fences
   * keep their own lines because their leading character means something.
   */
  const foldParagraphs = (input) => {
    const isStructural = (line) => /^\s*(?:#{1,6}\s|[-*]\s|\d+\.\s|\||```)/.test(line);
    const folded = [];
    let inFence = false;
    for (const line of input) {
      if (line.startsWith("```")) {
        inFence = !inFence;
        folded.push(line);
        continue;
      }
      const previous = folded[folded.length - 1];
      const joins =
        !inFence &&
        previous !== undefined &&
        previous.trim() !== "" &&
        line.trim() !== "" &&
        !isStructural(line) &&
        !isStructural(previous);
      if (joins) folded[folded.length - 1] = `${previous} ${line.trim()}`;
      else folded.push(line);
    }
    return folded;
  };

  const out = [];
  let list = null;
  let fence = null;
  // Tables are collected before emitting because the separator row decides how
  // many columns the header has; a row-by-row emitter cannot know that yet.
  let table = null;
  // Frontmatter is a leading `---` block. Tracking it explicitly beats sniffing
  // `key: value` lines, which also appear in ordinary prose and in code.
  const lines = String(source ?? "").split("\n");
  let start = 0;
  if (lines[0]?.trim() === "---") {
    const close = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
    if (close > 0) start = close + 1;
  }

  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  const closeTable = () => {
    if (!table) return;
    const [head, ...rows] = table;
    // `\|` is a literal pipe inside a cell, not a column break. Splitting first
    // chopped a row like `| a | \| x \|` into four cells against a two-column
    // header, which threw off that row and any alignment after it. Latent until
    // a table actually contained a pipe — data-analysis is the first one that does.
    const cells = (line) => {
      const PIPE = "\u0000";
      return line
        .replace(/^\||\|$/g, "")
        .replace(/\\\|/g, PIPE)
        .split("|")
        .map((cell) => cell.trim().replaceAll(PIPE, "|"));
    };
    out.push(`<table><thead><tr>${cells(head).map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>`);
    for (const row of rows) {
      out.push(`<tr>${cells(row).map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`);
    }
    out.push("</tbody></table>");
    table = null;
  };

  const closeFence = () => {
    if (fence) out.push(`<pre><code>${escapeHtml(fence.join("\n"))}</code></pre>`);
    fence = null;
  };

  for (const line of foldParagraphs(lines.slice(start))) {
    // `| a | b |` and the `|---|---|` separator. The separator carries no
    // content, so it is dropped rather than turned into an empty row.
    if (line.trim().startsWith("|")) {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue;
      closeList();
      table = table ?? [];
      table.push(line.trim());
      continue;
    }
    if (table) closeTable();

    if (line.startsWith("```")) {
      if (fence) closeFence();
      else {
        closeList();
        fence = [];
      }
      continue;
    }
    if (fence) {
      fence.push(line);
      continue;
    }
    if (!line.trim()) {
      closeList();
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      closeList();
      const level = Math.min(heading[1].length + 2, 6);
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      if (list !== "ul") {
        closeList();
        out.push("<ul>");
        list = "ul";
      }
      out.push(`<li>${inline(bullet[1])}</li>`);
      continue;
    }
    const ordered = /^\s*\d+\.\s+(.*)$/.exec(line);
    if (ordered) {
      if (list !== "ol") {
        closeList();
        out.push("<ol>");
        list = "ol";
      }
      out.push(`<li>${inline(ordered[1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${inline(line)}</p>`);
  }
  closeFence();
  closeTable();
  closeList();
  return out.join("");
};
/** English manifest name is the primary label; the localized name becomes a subtitle. */
const primaryName = (plugin) => plugin.nameEnglish ?? plugin.name;
const secondaryName = (plugin) =>
  plugin.nameEnglish && plugin.nameEnglish !== plugin.name ? plugin.name : "";

/**
 * Builds the first message for a repair session. The agent gets the plugin
 * folder, failure and recent logs, so it can start from evidence instead of
 * asking the user to paste the error page back.
 */
export const repairPrompt = (plugin, logs, locale) => {
  const zh = locale === "zh-CN";
  const tail = (logs ?? []).slice(-40);
  const logText = tail
    .map(
      (entry) =>
        `[${entry.at}] ${String(entry.level).toUpperCase()} ${entry.message}${entry.detail ? ` | ${entry.detail}` : ""}`,
    )
    .join("\n");
  const capabilities = (plugin.capabilities ?? []).join(", ") || (zh ? "无" : "none");
  const parts = zh
    ? [
        `插件 ${plugin.id}（${plugin.name} v${plugin.version}）加载失败，请修复它。先读 plugin-development 技能，再动手改代码。`,
        "",
        `- 插件目录：${plugin.dir}`,
        `- 来源：${plugin.source}`,
        `- 声明能力：${capabilities}`,
        `- 错误：${plugin.error ?? "（没有错误信息）"}`,
        plugin.errorStack ? `\n堆栈：\n\`\`\`\n${plugin.errorStack}\n\`\`\`` : "",
        logText ? `\n最近的插件日志：\n\`\`\`\n${logText}\n\`\`\`` : "",
        "",
        "要求：",
        "1. 先定位根因（清单、main.mjs、ui 入口、构建产物），说清为什么失败，再改。",
        "2. 只改与该插件相关的文件；新增用户可见文案同时补英文与 zh-CN，图标用 Lucide 或内联 SVG。",
        "3. 插件目录可能不在当前仓库，按上面的绝对路径直接读写。",
        "4. 改完运行 pnpm typecheck 与最相关的单测；涉及 UI 时用当前构建重新截图。",
        "5. 最后说明改了什么、为什么，以及需要我在 Customize → Plugins 点 Reload 复验的步骤。",
      ]
    : [
        `Plugin ${plugin.id} (${plugin.name} v${plugin.version}) failed to load. Fix it. Read the plugin-development skill before editing code.`,
        "",
        `- Plugin folder: ${plugin.dir}`,
        `- Source: ${plugin.source}`,
        `- Declared capabilities: ${capabilities}`,
        `- Error: ${plugin.error ?? "(no error message)"}`,
        plugin.errorStack ? `\nStack trace:\n\`\`\`\n${plugin.errorStack}\n\`\`\`` : "",
        logText ? `\nRecent plugin logs:\n\`\`\`\n${logText}\n\`\`\`` : "",
        "",
        "Requirements:",
        "1. Find the root cause first (manifest, main.mjs, UI entry, build output) and explain it before changing code.",
        "2. Touch only files that belong to this plugin; add new user-facing copy to both English and zh-CN, and use Lucide or inline SVG for icons.",
        "3. The plugin folder may live outside this repository; read and edit the absolute path above directly.",
        "4. Run pnpm typecheck and the most relevant unit tests afterwards; rebuild and retake screenshots when UI is involved.",
        "5. Finish by explaining what changed, why, and the Reload steps I should follow in Customize → Plugins.",
      ];
  return parts.filter(Boolean).join("\n");
};

export function mount(root, api) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const panel = root.closest(".overlay-panel");
  const overlayId = [...(panel?.classList ?? [])]
    .find((token) => token.startsWith("overlay-") && token !== "overlay-panel")
    ?.slice("overlay-".length);
  // The activity rail owns section switching, so this page never renders a
  // second navigator of its own.
  const requested = SECTIONS.includes(overlayId) ? overlayId : panel?.dataset.overlaySection;
  let active = SECTIONS.includes(requested) ? requested : "plugins";
  let plugins = [];
  let skills = [];
  let extensions = [];
  let servers = [];
  let liveTools = [];
  let native = {};
  let catalog = [];
  /** Search text for the market tab, kept apart from the installed list's `query`. */
  let marketQuery = "";
  let hideInternals = false;
  /** Unfinished features. Off in a shipped build; the DSH market rides on this. */
  let experimental = false;
  const pluginSettings = new Map();
  const pluginLogs = new Map();
  const logsOpen = new Set();
  /** Profile resource groups that the user expanded; collapsed by default. */
  const openProfileGroups = new Set();
  let errorView = "";
  let pluginScope = "all";
  /** Plugins page sub-tabs; dsh import lives inline instead of a separate page. */
  let pluginTab = "installed";
  const dsh = {
    report: undefined,
    busy: false,
    error: "",
    loaded: false,
    loading: false,
    /** Which source the Experimental tab is showing. */
    // dsh-imported plugins belong here rather than in the main plugin tab: the
    // main tab is about everything the workbench runs, this one is about what
    // came across from dsh and what state it is in.
    source: "installed",
    /** Editable dsh home; the main process persists the last accepted value. */
    home: "",
    market: {
      query: "",
      category: "",
      page: undefined,
      loading: false,
      error: "",
      warnings: [],
      // Packages currently being downloaded, by npm name. Per-item rather than a
      // single flag: with one flag the button that was clicked looks identical
      // to every other one, so the only feedback was "nothing happened".
      fetching: new Set(),
      items: [],
    },
  };
  let skillScope = "all";
  /** Skills page has two sources: the installed roots and skills.sh. */
  let skillSource = "installed";
  const skillMarket = {
    query: "",
    items: [],
    loading: false,
    error: "",
    busy: "",
  };
  /** Registry rows for skills this app installed from skills.sh. */
  let installedMarketSkills = [];
  let checkingSkillUpdates = false;
  let query = "";
  let busy = false;
  let pendingRemove = "";
  let formOpen = false;
  let mcpPoll;
  let mcpMode = "form";
  let mcpJson = "";
  /** Name of the stored server being edited; empty while creating one. */
  let mcpEditing = "";
  let mcpDraft = {
    name: "",
    description: "",
    transport: "stdio",
    commandLine: "",
    url: "",
    timeout: "",
    env: [{ key: "", value: "" }],
    headers: [{ key: "", value: "" }],
  };

  root.dataset.pwUi = "customize";
  const initial = SECTIONS.find((id) => id === active);
  root.innerHTML = `
    <style>${STYLE}</style>
    ${pageHeader({
      title: sectionTitle(initial, t),
      subtitle: sectionDescription(initial, t),
      closeLabel: t("customize.close"),
    })}
    <div class="cu-shell">
    <div class="cu-main">
      <div class="cu-toolbar" data-role="toolbar"></div>
      <div class="cu-body" data-role="body"></div>
    </div>
    </div>
  `;

  const title = root.querySelector(".pw-page-title");
  const description = root.querySelector(".pw-page-sub");
  const toolbar = root.querySelector('[data-role="toolbar"]');
  const body = root.querySelector('[data-role="body"]');

  root.querySelector('[data-action="close"]').addEventListener("click", () => api.ui.closeOverlay());

  const contributions = (plugin) => {
    const parts = [
      [plugin.contributions.commands.length, "command"],
      [plugin.contributions.ui.length, "panel"],
      [plugin.contributions.chatBlocks.length, "card"],
      [plugin.contributions.context.length, "provider"],
      [plugin.contributions.themes.length, "theme"],
      [plugin.contributions.skills.length, "skill"],
      [plugin.contributions.tools.length, "tool"],
      [plugin.contributions.providers.length, "provider"],
    ].filter(([count]) => count > 0);
    return parts.length === 0
      ? t("customize.contrib.none")
      : parts
          .map(([count, label]) =>
            t("customize.contrib.unit", {
              count,
              unit: t(`customize.unit.${label}`),
            }),
          )
          .join(" · ");
  };

  const matches = (value) => value.toLowerCase().includes(query.trim().toLowerCase());

  /** Registry entries carry English metadata plus optional locale overrides. */
  /**
   * A category slug as the user should read it.
   *
   * Registry entries carry a stable lowercase slug (`developer`) and the label
   * comes from the dictionary, so adding a language never means editing data and
   * renaming a category never means editing every locale. An unknown slug is shown
   * as written rather than hidden — a third-party market may add its own.
   */
  const categoryLabel = (slug) => {
    if (!slug) return t("customize.marketOther");
    const key = `customize.category.${slug}`;
    const label = t(key);
    return label === key ? slug : label;
  };

  const registryText = (entry) => {
    const override = entry.nls?.[api.i18n.locale] ?? {};
    return {
      nameAlt: override.name && override.name !== entry.name ? override.name : "",
      description: override.description ?? entry.description,
      category: override.category ?? entry.category,
    };
  };

  const load = async () => {
    const [
      pluginList,
      skillList,
      harnessSnapshot,
      serverList,
      catalogList,
      capabilities,
      settings,
      marketSkills,
    ] =
      await Promise.all([
        api.services.plugins.list(),
        api.services.agent.skills(),
        api.services.harness.list(),
        api.services.agent.mcpServers(),
        api.services.catalog.list(),
        api.services.agent.capabilities(),
        api.services.settings.get(),
        api.services.skillMarket.installed(),
      ]);
    plugins = pluginList;
    skills = skillList;
    extensions = harnessSnapshot.packages;
    liveTools = harnessSnapshot.liveTools;
    servers = serverList;
    native = capabilities.native ?? {};
    catalog = catalogList;
    installedMarketSkills = marketSkills;
    hideInternals = settings?.distribution?.hideInternals === true;
    experimental = settings?.distribution?.experimental === true;
    // A hidden tab cannot stay selected. Reaching this state means the setting
    // was on when the tab was chosen — a dev build, or the override — and this
    // load turned it off. Falling back to the market keeps the page on something
    // real instead of rendering the DSH view behind no tab.
    if (!experimental && pluginTab === "experimental") pluginTab = "market";
    pluginSettings.clear();
    await Promise.all(
      pluginList
        .filter(
          (plugin) =>
            plugin.configuration?.properties &&
            Object.keys(plugin.configuration.properties).length > 0,
        )
        .map(async (plugin) => {
          try {
            pluginSettings.set(plugin.id, await api.services.plugins.settings(plugin.id));
          } catch {
            pluginSettings.set(plugin.id, {});
          }
        }),
    );
  };

  const paintHeader = () => {
    title.textContent = sectionTitle(active, t);
    description.textContent =
      active === "plugins" && pluginTab === "market"
        ? t("customize.market.subtitle")
        : active === "plugins" && pluginTab === "experimental" && experimental
          ? t("customize.dsh.subtitle")
          : active === "extensions" && hideInternals
            ? t("customize.desc.extensionsShipped")
            : sectionDescription(active, t);
  };

  const dshTabs = () => `
    <div class="cu-tabs" role="tablist">
      <button class="cu-tab${pluginTab === "market" ? " active" : ""}" type="button" role="tab" aria-selected="${pluginTab === "market"}" data-plugin-tab="market">${escapeHtml(t("customize.tab.market"))}</button>
      <button class="cu-tab${pluginTab === "installed" ? " active" : ""}" type="button" role="tab" aria-selected="${pluginTab === "installed"}" data-plugin-tab="installed">${escapeHtml(t("customize.tab.plugins"))}</button>
      ${experimental ? `<button class="cu-tab${pluginTab === "experimental" ? " active" : ""}" type="button" role="tab" aria-selected="${pluginTab === "experimental"}" data-plugin-tab="experimental">${escapeHtml(t("customize.tab.experimental"))}</button>` : ""}
    </div>`;

  const dshImportable = (items) =>
    items.filter(
      (item) =>
        !item.installed &&
        (item.kind === "mcp" ||
          ((item.kind === "skill" || item.kind === "theme") && item.classification !== "port")),
    );

  /**
   * The one line that decides whether installing is worth it.
   *
   * A capability that cannot survive belongs next to the install button, not
   * inside a collapsed breakdown. dsh-theme-holo installs, reports active with
   * no error, and does nothing — every reason was known at scan time.
   */
  /**
   * The id a package will have once installed, mirroring dshPluginId in the
   * importer: `dsh-theme-holo` -> `dsh.theme-holo`.
   */
  const dshPluginIdOf = (name) =>
    `dsh.${String(name).toLowerCase().replace(/^dsh[-.]/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`;

  /**
   * Ids present in the workbench right now.
   *
   * A function, not a Set: `plugins` is reassigned by every load(), and a Set
   * built once at mount time kept answering with the list from before the
   * install — which is why the market row went on offering 获取 for a package
   * that was already on disk.
   */
  const installedIds = () => new Set((plugins ?? []).map((plugin) => plugin.id));

  const marketBlocker = (caps) => {
    const blockers = (caps ?? []).filter((cap) => cap.status === "none");
    if (blockers.length === 0) return "";
    return `<div class="cu-dsh-blocker">${ICONS.warn}<span>${escapeHtml(blockers[0].note ?? blockers[0].capability)}</span></div>`;
  };

  const dshRow = (item) => {
    const badge = { auto: "auto", partial: "partial", port: "port" }[item.classification];
    const actions = [];
    if (item.installed) {
      // Still installed, and this row has no other action — so without a remove
      // button here the package could be imported but never taken out again.
      // That bit hardest on the partially-compatible ones: they install, do
      // little, and the only place offering "remove" lived in the other view.
      const id = dshPluginIdOf(item.packageName ?? item.name);
      actions.push(
        `<span class="cu-tag cu-dsh-auto">${escapeHtml(t("customize.dsh.installed"))}</span>`,
        `<button class="cu-btn ghost" type="button" data-dsh-remove="${escapeHtml(id)}">${escapeHtml(t("customize.dsh.installed.remove"))}</button>`,
      );
    } else if (item.kind === "mcp") {
      actions.push(
        `<button class="cu-btn" type="button" data-dsh-import="${escapeHtml(item.id)}" ${dsh.busy ? "disabled" : ""}>${escapeHtml(t("customize.dsh.mergeMcp"))}</button>`,
      );
    } else if (item.kind !== "plugin") {
      actions.push(
        `<button class="cu-btn" type="button" data-dsh-import="${escapeHtml(item.id)}" ${dsh.busy ? "disabled" : ""}>${escapeHtml(item.classification === "partial" ? t("customize.dsh.importAssets") : t("customize.dsh.import"))}</button>`,
      );
    }
    if (item.portPrompt) {
      actions.push(
        `<button class="cu-btn ghost" type="button" data-dsh-copy="${escapeHtml(item.id)}" title="${escapeHtml(t("customize.dsh.copyPrompt"))}" aria-label="${escapeHtml(t("customize.dsh.copyPrompt"))}">${ICONS.copy}</button>`,
        `<button class="cu-btn ghost" type="button" data-dsh-port="${escapeHtml(item.id)}">${ICONS.spark}<span>${escapeHtml(item.kind === "plugin" ? t("customize.dsh.portSession") : t("customize.dsh.portRest"))}</span></button>`,
      );
    }
    const contents = (item.contents ?? [])
      .map((content) => `<span class="cu-dsh-chip">${escapeHtml(content)}</span>`)
      .join("");
    // Already installed, so the decision is behind the user; saying "this cannot
    // work" about something that is on disk is noise.
    const blocker = item.installed ? "" : marketBlocker(item.compatibility);
    const reasons = (item.reasons ?? [])
      .map((reason) => `<div>${escapeHtml(reason)}</div>`)
      .join("");
    // Per-capability breakdown. The chips above say what is in the package;
    // this says what will actually survive the crossing, which is the question
    // worth answering before installing.
    const caps = (item.compatibility ?? [])
      .map(
        (cap) => `
        <li class="cu-dsh-cap" data-status="${escapeHtml(cap.status)}">
          <span class="cu-dsh-cap-mark" aria-hidden="true">${cap.status === "native" ? "✓" : cap.status === "partial" ? "◐" : "✕"}</span>
          <span class="cu-dsh-cap-body">
            <span class="cu-dsh-cap-name">${escapeHtml(cap.capability)}</span>
            ${cap.note ? `<span class="cu-dsh-cap-note">${escapeHtml(cap.note)}</span>` : ""}
            ${cap.source ? `<span class="cu-dsh-cap-src">${escapeHtml(cap.source)}</span>` : ""}
          </span>
        </li>`,
      )
      .join("");
    const compat = caps
      ? `<details class="cu-dsh-compat"><summary>${escapeHtml(t("customize.dsh.compat"))}<span class="cu-dsh-compat-count">${escapeHtml(t("customize.dsh.compatCount", { usable: (item.compatibility ?? []).filter((c) => c.status !== "none").length, total: (item.compatibility ?? []).length }))}</span></summary><ul>${caps}</ul></details>`
      : "";
    return `
      <div class="cu-row" data-dsh-item="${escapeHtml(item.id)}">
        <div class="cu-tile">${monogram(item.name)}</div>
        <div>
          <div class="cu-name">
            <span>${escapeHtml(item.name)}</span>
            ${item.version ? `<span class="cu-name-alt">${escapeHtml(t("customize.dsh.version", { version: item.version }))}</span>` : ""}
            <span class="cu-tag cu-dsh-${escapeHtml(item.classification)}">${escapeHtml(badge ? t(`customize.dsh.${badge}`) : item.classification)}</span>
            ${item.kind === "mcp" ? '<span class="cu-tag">MCP</span>' : ""}
          </div>
          ${item.description ? `<div class="cu-desc" title="${escapeHtml(item.description)}">${escapeHtml(item.description)}</div>` : ""}
          ${reasons ? `<div class="cu-dsh-reasons">${reasons}</div>` : ""}
          ${contents ? `<div class="cu-dsh-contents">${contents}</div>` : ""}
          ${blocker}
          ${compat}
        </div>
        <div class="cu-actions">${actions.join("")}</div>
      </div>`;
  };

  const dshGroup = (key, items) => {
    if (items.length === 0) return "";
    return `
      <div class="cu-group">${escapeHtml(t(`customize.dsh.group.${key}`))}</div>
      <p class="cu-note cu-dsh-group-note">${escapeHtml(t(`customize.dsh.group.${key}.desc`))}</p>
      ${items.map(dshRow).join("")}`;
  };

  /** One row in the 已安装 view: what it is, whether it runs, what to do next. */
  const dshInstalledRow = (plugin) => {
    const caps = plugin.capabilities ?? [];
    const parts = [];
    if (caps.some((cap) => cap === "ui" || cap?.kind === "ui")) parts.push(t("customize.dsh.installed.hasPanels"));
    return `
      <div class="cu-row" data-dsh-installed="${escapeHtml(plugin.id)}">
        <div class="cu-tile">${monogram(plugin.name)}</div>
        <div>
          <div class="cu-name">
            <span>${escapeHtml(plugin.name)}</span>
            <span class="cu-name-alt">${escapeHtml(t("customize.dsh.version", { version: plugin.version }))}</span>
            <span class="cu-tag" data-status="${escapeHtml(plugin.status)}">${escapeHtml(
              plugin.status === "active"
                ? t("customize.dsh.installed.active")
                : plugin.enabled
                  ? plugin.status
                  : t("customize.dsh.installed.off"),
            )}</span>
          </div>
          ${plugin.description ? `<div class="cu-desc">${escapeHtml(plugin.description)}</div>` : ""}
          ${plugin.error ? `<div class="cu-dsh-blocker">${ICONS.warn}<span>${escapeHtml(plugin.error)}</span></div>` : ""}
          <div class="cu-dsh-contents"><span class="cu-dsh-chip">${escapeHtml(plugin.id)}</span></div>
        </div>
        <div class="cu-dsh-row-actions">
          <button class="cu-btn ghost" type="button" data-dsh-toggle="${escapeHtml(plugin.id)}" data-next="${plugin.enabled ? "off" : "on"}">${escapeHtml(
            plugin.enabled ? t("customize.dsh.installed.disable") : t("customize.dsh.installed.enable"),
          )}</button>
          <button class="cu-btn ghost" type="button" data-dsh-reload="${escapeHtml(plugin.id)}">${escapeHtml(t("customize.dsh.installed.reload"))}</button>
          <button class="cu-btn ghost" type="button" data-dsh-remove="${escapeHtml(plugin.id)}">${escapeHtml(t("customize.dsh.installed.remove"))}</button>
        </div>
      </div>`;
  };

  const dshLocaleText = (value) => {
    if (!value) return "";
    const key = api.i18n.locale === "zh-CN" ? "zh" : "en";
    return value[key] || value.en || value.zh || "";
  };

  const dshSourceChips = () => `
    <div class="cu-dsh-sources">
      <button class="cu-chip${dsh.source === "installed" ? " active" : ""}" type="button" data-dsh-source="installed">${escapeHtml(t("customize.dsh.source.installed"))}</button>
      <button class="cu-chip${dsh.source === "market" ? " active" : ""}" type="button" data-dsh-source="market">${escapeHtml(t("customize.dsh.source.market"))}</button>
      <button class="cu-chip${dsh.source === "local" ? " active" : ""}" type="button" data-dsh-source="local">${escapeHtml(t("customize.dsh.source.local"))}</button>
    </div>`;

  const paintDshToolbar = () => {
    if (dsh.source === "market") {
      const page = dsh.market.page;
      const categories = (page?.categories ?? [])
        .map(
          (category) =>
            `<option value="${escapeHtml(category.id)}" ${dsh.market.category === category.id ? "selected" : ""}>${escapeHtml(dshLocaleText(category.title) || category.id)}</option>`,
        )
        .join("");
      toolbar.innerHTML = `
        ${dshTabs()}
        ${dshSourceChips()}
        <input class="cu-dsh-market-search" data-role="dsh-market-search" value="${escapeHtml(dsh.market.query)}" placeholder="${escapeHtml(t("customize.dsh.market.search"))}" spellcheck="false" />
        <select class="cu-dsh-select" data-role="dsh-market-category" aria-label="${escapeHtml(t("customize.dsh.market.category"))}">
          <option value="">${escapeHtml(t("customize.dsh.market.allCategories"))}</option>
          ${categories}
        </select>
        <button class="cu-btn ghost" type="button" data-dsh-action="market-refresh" title="${escapeHtml(t("customize.dsh.market.refreshIndex"))}" aria-label="${escapeHtml(t("customize.dsh.market.refreshIndex"))}" ${dsh.market.loading ? "disabled" : ""}>${ICONS.refresh}</button>
      `;
      return;
    }
    const report = dsh.report;
    const importable = report ? dshImportable(report.items) : [];
    toolbar.innerHTML = `
      ${dshTabs()}
      ${dshSourceChips()}
      <label class="cu-dsh-home-field">${ICONS.folder}<input data-role="dsh-home" value="${escapeHtml(dsh.home || report?.home || "")}" placeholder="${escapeHtml(t("customize.dsh.homePlaceholder"))}" spellcheck="false" /></label>
      <button class="cu-btn ghost" type="button" data-dsh-action="pick-home" ${dsh.busy ? "disabled" : ""}>${escapeHtml(t("customize.dsh.browse"))}</button>
      <button class="cu-btn ghost" type="button" data-dsh-action="refresh" ${dsh.busy ? "disabled" : ""}>${ICONS.refresh}<span>${escapeHtml(t("customize.dsh.refresh"))}</span></button>
      ${
        importable.length > 0
          ? `<button class="cu-btn" type="button" data-dsh-action="import-all" ${dsh.busy ? "disabled" : ""}>${ICONS.import}<span>${escapeHtml(t("customize.dsh.importAvailable"))} · ${importable.length}</span></button>`
          : ""
      }
    `;
  };

  const paintDshBody = () => {
    if (dsh.source === "installed") {
      // What this app is actually running that came from dsh. The main plugin
      // tab lists everything; this one answers "what did the import give me,
      // and is it working".
      const imported = (plugins ?? []).filter((plugin) => plugin.source === "installed");
      if (imported.length === 0) {
        body.innerHTML = `<div class="cu-empty">${escapeHtml(t("customize.dsh.installed.empty"))}</div>`;
        return;
      }
      body.innerHTML = `
        ${dsh.error ? `<p class="cu-note cu-error-message">${escapeHtml(dsh.error)}</p>` : ""}
        <div class="cu-group">${escapeHtml(t("customize.dsh.installed.group", { count: imported.length }))}</div>
        ${imported.map(dshInstalledRow).join("")}`;
      return;
    }

    if (dsh.source === "market") {
      const market = dsh.market;
      const page = market.page;
      const fetched = market.items.length > 0 ? dshGroup("market", market.items) : "";
      if (market.loading && !page) {
        body.innerHTML = `<div class="cu-empty">${escapeHtml(t("customize.dsh.market.loading"))}</div>`;
        return;
      }
      if (market.error && !page) {
        body.innerHTML = `<div class="cu-empty">${escapeHtml(market.error)}</div>`;
        return;
      }
      const entries = page?.entries ?? [];
      body.innerHTML = `
        ${fetched}
        ${
          market.warnings.length > 0
            ? `<p class="cu-note">${escapeHtml(t("customize.dsh.warning"))}: ${market.warnings.slice(0, 3).map(escapeHtml).join(" · ")}</p>`
            : ""
        }
        ${
          page
            ? `<p class="cu-note">${escapeHtml(t("customize.dsh.market.total", { count: page.total }))}${
                page.cached ? ` · ${escapeHtml(t("customize.dsh.market.cached"))}` : ""
              }</p>`
            : ""
        }
        ${
          entries.length === 0 && !market.loading
            ? `<div class="cu-empty">${escapeHtml(t("customize.dsh.market.empty"))}</div>`
            : ""
        }
        <div class="cu-dsh-market-list">
          ${entries
            .map((entry) => {
              const title = dshLocaleText(entry.title);
              const description = dshLocaleText(entry.description);
              const category = entry.category
                ? dshLocaleText(
                    page?.categories.find((row) => row.id === entry.category)?.title,
                  ) || entry.category
                : "";
              const requirement = entry.engines?.dsh ?? "";
              // Compatibility is only knowable after the tarball is fetched, so
              // an un-fetched entry shows nothing. Once fetched, say how much of
              // it survives — that is the number worth deciding on.
              const fetched = dsh.market.items.find((item) => item.packageName === entry.name);
              // An installed package is not something to fetch again.
              //
              // `fetched.installed` alone is not enough: an entry that has never
              // been fetched has no inspection result, so the row kept offering
              // 获取 for packages that were already on disk — and kept offering
              // it after every refresh. The plugin id derives from the package
              // name deterministically, so the live plugin list answers this
              // without a download.
              const isInstalled =
                fetched?.installed === true || installedIds().has(dshPluginIdOf(entry.name));
              const caps = fetched?.compatibility ?? [];
              // "Usable" is native *or* partial: a theme whose colours transfer
              // but whose scanlines do not is still worth installing, and
              // counting only `native` reported 0/2 for exactly that case.
              const native = caps.filter((cap) => cap.status === "native").length;
              const usable = caps.filter((cap) => cap.status !== "none").length;
              const compatLine = caps.length
                ? `<div class="cu-dsh-card-compat" data-status="${
                    native === caps.length ? "native" : usable > 0 ? "partial" : "none"
                  }">${escapeHtml(t("customize.dsh.compatCount", { usable, total: caps.length }))}${
                    fetched ? `<span class="cu-dsh-card-fetched">${escapeHtml(t("customize.dsh.fetched"))}</span>` : ""
                  }</div>`
                : "";
              return `
                <div class="cu-dsh-card">

                  <div class="cu-dsh-card-main">
                    <div class="cu-name">
                      <span>${escapeHtml(entry.name)}</span>
                      <span class="cu-name-alt">${escapeHtml(t("customize.dsh.version", { version: entry.version }))}</span>
                      ${category ? `<span class="cu-tag">${escapeHtml(category)}</span>` : ""}
                      ${requirement ? `<span class="cu-tag">DSH ${escapeHtml(requirement)}</span>` : ""}
                    </div>
                    ${description ? `<div class="cu-desc" title="${escapeHtml(description)}">${escapeHtml(description)}</div>` : ""}
                    ${title && title !== entry.name ? `<div class="cu-meta">${escapeHtml(title)}</div>` : ""}
                    ${compatLine}
                    ${marketBlocker(caps)}
                  </div>
                  ${
                    isInstalled
                      ? `<span class="cu-tag cu-dsh-auto">${escapeHtml(t("customize.dsh.installed"))}</span>`
                      : fetched
                        ? // Downloaded. Import is the next step and used to live
                          // only in the local view — which scans a dsh profile,
                          // so the package just fetched was not there. The
                          // backend already merges market items into the import
                          // path; only the button was missing.
                          `<button class="cu-btn" type="button" data-dsh-import="${escapeHtml(fetched.id)}" ${dsh.busy ? "disabled" : ""}>${escapeHtml(t("customize.dsh.market.importNow"))}</button>`
                        : (() => {
                            const busy = dsh.market.fetching.has(entry.name);
                            return `<button class="cu-btn ghost" type="button" data-dsh-fetch="${escapeHtml(entry.name)}" ${busy || dsh.busy ? "disabled" : ""}>${busy ? escapeHtml(t("customize.dsh.market.fetching")) : escapeHtml(t("customize.dsh.market.fetch"))}</button>`;
                          })()
                  }
                </div>`;
            })
            .join("")}
        </div>
        ${market.error ? `<p class="cu-note cu-error-message">${escapeHtml(market.error)}</p>` : ""}
      `;
      return;
    }
    const report = dsh.report;
    if (!report) {
      body.innerHTML = `<div class="cu-empty">${escapeHtml(dsh.error || t("customize.dsh.loading"))}</div>`;
      return;
    }
    body.innerHTML = `
      ${
        report.warnings.length > 0
          ? `<p class="cu-note cu-error-message">${escapeHtml(t("customize.dsh.warning"))}: ${report.warnings.map(escapeHtml).join(" · ")}</p>`
          : ""
      }
      ${
        report.items.length === 0
          ? `<div class="cu-empty">${escapeHtml(t("customize.dsh.empty"))}<br><span class="cu-meta">${escapeHtml(t("customize.dsh.emptyHint", { home: report.home }))}</span></div>`
          : ""
      }
      ${dshGroup("auto", report.items.filter((item) => item.classification === "auto" && item.kind !== "mcp"))}
      ${dshGroup("partial", report.items.filter((item) => item.classification === "partial"))}
      ${dshGroup("port", report.items.filter((item) => item.classification === "port"))}
      ${dshGroup("mcp", report.items.filter((item) => item.kind === "mcp"))}
      ${dsh.error ? `<p class="cu-note cu-error-message">${escapeHtml(dsh.error)}</p>` : ""}
    `;
  };

  const restoreMarketSearch = () => {
    const input = toolbar.querySelector('[data-role="dsh-market-search"]');
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  };

  const paintDsh = () => {
    paintDshToolbar();
    paintDshBody();
    if (dsh.source === "local" && !dsh.loaded && !dsh.loading && !dsh.error) {
      void scanDsh({ repaint: false });
    }
    if (dsh.source === "market" && !dsh.market.page && !dsh.market.loading && !dsh.market.error) {
      void loadMarket();
    }
    wire();
  };

  const scanDsh = async ({ repaint = true, home } = {}) => {
    if (dsh.loading) return;
    const target = typeof home === "string" ? home.trim() : dsh.home;
    dsh.home = target;
    dsh.loading = true;
    dsh.busy = true;
    dsh.error = "";
    if (repaint) paintPlugins();
    try {
      dsh.report = await api.services.dshImport.scan(target ? { home: target } : {});
      dsh.home = dsh.report.home;
      dsh.loaded = true;
    } catch (error) {
      dsh.error = error instanceof Error ? error.message : String(error);
    } finally {
      dsh.loading = false;
      dsh.busy = false;
      if (active === "plugins" && pluginTab === "experimental") paintPlugins();
    }
  };

  let marketTimer;
  /** A search/category change during the first index load must not be dropped. */
  let marketPending;
  const loadMarket = async ({ refresh = false, preserveFocus = false } = {}) => {
    if (dsh.market.loading) {
      marketPending = { refresh, preserveFocus };
      return;
    }
    dsh.market.loading = true;
    dsh.market.error = "";
    if (!preserveFocus) paintPlugins();
    try {
      dsh.market.page = await api.services.dshImport.market({
        query: dsh.market.query,
        category: dsh.market.category || undefined,
        limit: 60,
        refresh,
      });
      dsh.market.warnings = dsh.market.page.warnings ?? [];
    } catch (error) {
      dsh.market.error = error instanceof Error ? error.message : String(error);
    } finally {
      dsh.market.loading = false;
      if (active === "plugins" && pluginTab === "experimental") paintPlugins();
      if (preserveFocus) restoreMarketSearch();
      if (marketPending) {
        const next = marketPending;
        marketPending = undefined;
        void loadMarket(next);
      }
    }
  };

  /**
   * Downloads one package.
   *
   * One at a time on purpose: `npm pack` is already the slow step, and fetching
   * several made the list show a single global busy flag — the button the user
   * clicked was indistinguishable from every other one, so the only visible
   * feedback was "nothing happened" and they clicked again.
   */
  const fetchDshMarket = async (names) => {
    const targets = [...new Set(names)].filter(Boolean);
    if (targets.length === 0 || dsh.busy) return;
    dsh.busy = true;
    dsh.error = "";
    for (const name of targets) dsh.market.fetching.add(name);
    paintPlugins();
    try {
      const result = await api.services.dshImport.fetchMarket(targets);
      const merged = new Map(dsh.market.items.map((item) => [item.id, item]));
      for (const item of result.items) merged.set(item.id, item);
      dsh.market.items = [...merged.values()];
      // The item is downloaded, not selected — the selection set is gone now
      // that fetching is single-item.
      if (result.warnings.length > 0) dsh.market.warnings = result.warnings;
      api.ui.toast(
        t("customize.dsh.market.fetched", { count: result.items.length }),
        result.items.length === 0 ? "warning" : "success",
      );
    } catch (error) {
      dsh.market.error = error instanceof Error ? error.message : String(error);
    } finally {
      for (const name of targets) dsh.market.fetching.delete(name);
      dsh.busy = false;
      paintPlugins();
    }
  };

  const runDshImport = async (ids) => {
    if (ids.length === 0 || dsh.busy) return;
    dsh.busy = true;
    dsh.error = "";
    paintPlugins();
    try {
      const result = await api.services.dshImport.import({ ids });
      // The whole snapshot predates the install, not just the plugin list:
      // `plugins`, the catalog and the skills all read from it. Refreshing one
      // field left the counters saying "已安装 · 0" while the host reported 1.
      await load();
      const target = dsh.home.trim();
      dsh.report = await api.services.dshImport.scan(target ? { home: target } : {});
      dsh.home = dsh.report.home;
      dsh.loaded = true;
      const settled = new Set([...result.imported, ...(result.skipped ?? []).map((row) => row.id)]);
      dsh.market.items = dsh.market.items.filter((item) => !settled.has(item.id));
      const skipped = (result.skipped ?? []).map((item) => item.reason).filter(Boolean);
      api.ui.toast(
        t("customize.dsh.done", { count: result.imported.length }),
        result.skipped.length > 0 ? "warning" : "success",
      );
      if (skipped.length > 0) dsh.error = skipped.join(" · ");
      for (const warning of result.warnings ?? []) api.ui.toast(warning, "info");

      // A theme written to disk is not a theme in effect. Importing one is an
      // explicit intent, so put it on instead of making the user guess that it
      // landed in the theme picker — but say what was replaced, and how to get
      // it back.
      const themeIds = result.themeIds ?? [];
      if (themeIds.length > 0) {
        const [next] = themeIds;
        try {
          // `themes.list()` is a Promise — calling `.find` on it threw
          // "is not a function", which the catch below turned into a friendly
          // message and the theme was never applied. Ask the service for the
          // active id instead of guessing it off the list.
          const back = await api.services.themes.active().catch(() => "");
          await api.services.themes.apply(next);
          api.ui.toast(
            back && back !== next
              ? t("customize.dsh.themeApplied", { name: next, back })
              : t("customize.dsh.themeAppliedNoBack", { name: next }),
            "success",
          );
        } catch (error) {
          // Keep it on screen: a toast is gone before anyone reads it, and this
          // is the line that explains "imported but nothing looks different".
          dsh.error = t("customize.dsh.themeApplyFailed", { name: next }) +
            " · " + (error instanceof Error ? error.message : String(error));
        }
      }
    } catch (error) {
      dsh.error = error instanceof Error ? error.message : String(error);
    } finally {
      dsh.busy = false;
      paintPlugins();
    }
  };

  const findDsh = (id) =>
    dsh.report?.items.find((item) => item.id === id) ??
    dsh.market.items.find((item) => item.id === id);

  const copyDshPrompt = async (item) => {
    if (!item?.portPrompt) return;
    await api.ui.clipboard.writeText(item.portPrompt);
    api.ui.toast(t("customize.dsh.copied"), "success");
  };

  const portDsh = async (item) => {
    if (!item?.portPrompt) return;
    const confirmed = await api.ui.confirm({
      title: t("customize.dsh.portSession"),
      message: item.name,
      confirmLabel: t("customize.dsh.portSession"),
      cancelLabel: t("customize.dsh.cancel"),
    });
    if (!confirmed) return;
    api.ui.closeOverlay();
    await api.services.sessions.create();
    await api.services.agent.prompt(item.portPrompt);
  };

  /**
   * The market view.
   *
   * A grid of cards rather than the rows the installed list uses: here every item
   * is something you have not got yet, so the job is browsing and comparing, not
   * scanning a list of things you manage. Cards carry the picture, the pitch and
   * one action.
   */
  /** Whether the installed copy of a catalog entry is currently enabled. */
  const installedOn = (id) => plugins.find((plugin) => plugin.id === id)?.enabled !== false;

  const paintMarket = () => {
    // `matches` reads the installed list's `query`, so the market filters on its
    // own text rather than borrowing a helper that would silently search the
    // wrong string.
    const needle = marketQuery.trim().toLowerCase();
    const entries = catalog.filter((entry) => {
      if (!needle) return true;
      const text = registryText(entry);
      const haystack = [
        entry.id,
        entry.name,
        text.nameAlt,
        text.description,
        text.category,
        ...(entry.keywords ?? []),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
    const installedIds = new Set(plugins.map((plugin) => plugin.id));

    toolbar.innerHTML = `
      ${dshTabs()}
      <label class="cu-search">${ICONS.search}<input data-role="market-search" placeholder="${t("customize.marketSearch")}" spellcheck="false" value="${escapeHtml(marketQuery)}" /></label>
      <button class="cu-btn" type="button" data-action="refresh-market">${ICONS.refresh}<span>${escapeHtml(t("customize.marketRefresh"))}</span></button>
    `;

    if (entries.length === 0) {
      body.innerHTML = `<div class="cu-empty">${escapeHtml(marketQuery ? t("customize.marketNoMatch") : t("customize.marketEmpty"))}</div>`;
      wire();
      return;
    }

    // Group by category so a growing market still reads as sections rather than
    // one undifferentiated wall. Sorted so the order does not depend on the
    // registry's own ordering.
    const groups = new Map();
    for (const entry of entries) {
      const category = categoryLabel(registryText(entry).category);
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category).push(entry);
    }

    const card = (entry) => {
      const text = registryText(entry);
      const installed = installedIds.has(entry.id) || entry.installed;
      // An installed card offers Update only when the catalog is ahead of what is
      // on disk. Same version means there is nothing to do, and a button that says
      // Install on an installed plugin is how you get "directory already exists".
      const updateable = installed && isNewerVersion(entry.version, entry.installedVersion);
      const size = typeof entry.size === "number" ? `${Math.round(entry.size / 1024)} KB` : "";
      const capabilityTags = (entry.capabilities ?? [])
        .map((capability) => `<span class="cu-tag">${escapeHtml(capability)}</span>`)
        .join("");
      return `
        <div class="cu-card${installed ? " is-installed" : ""}" data-catalog="${escapeHtml(entry.id)}">
          <div class="cu-card-head">
            <div class="cu-tile cu-tile-lg">${monogram(text.nameAlt || entry.name)}</div>
            <div class="cu-card-title">
              <div class="cu-name-main">${escapeHtml(text.nameAlt || entry.name)}</div>
              <div class="cu-card-sub">${escapeHtml(entry.id)}${entry.version ? ` · v${escapeHtml(entry.version)}` : ""}${size ? ` · ${size}` : ""}</div>
            </div>
          </div>
          <div class="cu-card-desc">${escapeHtml(text.description)}</div>
          <div class="cu-card-foot">
            <div class="cu-card-tags">${capabilityTags}</div>
            ${
              updateable
                ? `<button class="cu-btn cu-btn-primary" type="button" data-catalog-install="${escapeHtml(entry.id)}">${escapeHtml(t("customize.marketUpdate"))}</button>`
                : installed
                  ? // The same controls the installed list has, in the same order:
                    // this card is the place you are looking at the plugin, so
                    // sending someone to another tab to switch it off is a detour
                    // with no purpose.
                    `<span class="cu-card-state">${ICONS.check}<span>${escapeHtml(entry.installedVersion ? `v${entry.installedVersion}` : t("customize.marketInstalled"))}</span></span>
                     <button class="cu-switch" type="button" role="switch" aria-checked="${installedOn(entry.id)}" data-market-toggle="${escapeHtml(entry.id)}" title="${escapeHtml(t("customize.toggle", { name: text.nameAlt || entry.name }))}" aria-label="${escapeHtml(t("customize.toggle", { name: text.nameAlt || entry.name }))}"><span></span></button>`
                  : `<button class="cu-btn cu-btn-primary" type="button" data-catalog-install="${escapeHtml(entry.id)}">${escapeHtml(t("customize.install"))}</button>`
            }
          </div>
        </div>`;
    };

    body.innerHTML = [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([category, group]) => `
        <div class="cu-group">${escapeHtml(category)} · ${group.length}</div>
        <div class="cu-grid">${group.map(card).join("")}</div>`,
      )
      .join("");
    wire();
  };

  const paintPlugins = () => {
    if (pluginTab === "market") {
      paintMarket();
      return;
    }
    if (pluginTab === "experimental" && experimental) {
      paintDsh();
      return;
    }
    const builtin = hideInternals ? [] : plugins.filter((plugin) => plugin.source === "builtin");
    const installed = plugins.filter((plugin) => plugin.source === "installed");
    const managed = hideInternals ? installed : plugins;
    const available = catalog.filter((entry) => {
      const text = registryText(entry);
      return (
        !entry.installed &&
        matches(`${entry.name} ${text.nameAlt} ${text.description} ${entry.id} ${text.category}`)
      );
    });
    const scopeChip = (scope, count) =>
      `<button class="cu-chip${pluginScope === scope ? " active" : ""}" type="button" data-scope="${scope}">${escapeHtml(t(`customize.chip.${scope}`, { count }))}</button>`;
    toolbar.innerHTML = `
      ${dshTabs()}
      <label class="cu-search">${ICONS.search}<input data-role="search" placeholder="${t("customize.searchPlugins")}" spellcheck="false" value="${escapeHtml(query)}" /></label>
      ${scopeChip("all", managed.length + catalog.filter((entry) => !entry.installed).length)}
      ${hideInternals ? "" : scopeChip("builtin", builtin.length)}
      ${scopeChip("installed", installed.length)}
      <button class="cu-btn" type="button" data-action="add">${ICONS.plus}<span>${escapeHtml(t("customize.addPlugin"))}</span></button>
    `;
    const scoped =
      pluginScope === "builtin" ? builtin : pluginScope === "installed" ? installed : managed;
    const visible = scoped.filter((plugin) =>
      matches(
        `${primaryName(plugin)} ${plugin.name} ${plugin.id} ${plugin.description ?? ""}`,
      ),
    );
    const visibleAvailable = pluginScope === "all" ? available : [];
    const pluginConfig = (plugin) => {
      const schema = plugin.configuration;
      const entries = Object.entries(schema?.properties ?? {});
      if (entries.length === 0) return "";
      const values = pluginSettings.get(plugin.id) ?? {};
      const fields = entries
        .map(([key, property]) => {
          const current = values[key] ?? property.default ?? "";
          const description = property.description
            ? `<div class="cu-config-desc">${escapeHtml(property.description)}</div>`
            : "";
          let control;
          if (property.type === "boolean") {
            control = `<label class="cu-config-check"><input type="checkbox" data-config-key="${escapeHtml(key)}" data-config-type="boolean" ${current === true ? "checked" : ""} /><span>${escapeHtml(t("customize.enabled"))}</span></label>`;
          } else if (property.enum) {
            control = `<select data-config-key="${escapeHtml(key)}" data-config-type="${escapeHtml(property.type)}">${property.enum
              .map(
                (option) =>
                  `<option value="${escapeHtml(option)}" ${String(option) === String(current) ? "selected" : ""}>${escapeHtml(option)}</option>`,
              )
              .join("")}</select>`;
          } else {
            const numeric =
              property.type === "number"
                ? `${property.minimum !== undefined ? ` min="${property.minimum}"` : ""}${property.maximum !== undefined ? ` max="${property.maximum}"` : ""}`
                : "";
            control = `<input type="${property.type === "number" ? "number" : "text"}" data-config-key="${escapeHtml(key)}" data-config-type="${escapeHtml(property.type)}" value="${escapeHtml(current)}"${numeric} spellcheck="false" />`;
          }
          return `<div class="cu-config-field"><div class="cu-config-text"><div class="cu-config-label">${escapeHtml(property.title ?? key)}</div>${description}</div>${control}</div>`;
        })
        .join("");
      return `<details class="cu-config"><summary>${escapeHtml(t("customize.settings"))}${schema?.title ? ` · ${escapeHtml(schema.title)}` : ""}</summary><div class="cu-config-grid">${fields}<div class="cu-config-foot"><button class="cu-btn ghost" type="button" data-config-save="${escapeHtml(plugin.id)}">${escapeHtml(t("customize.saveSettings"))}</button></div></div></details>`;
    };
    const pluginConsole = (plugin) => {
      if (!logsOpen.has(plugin.id)) return "";
      const logs = pluginLogs.get(plugin.id);
      const list = (logs ?? [])
        .slice(-100)
        .map(
          (entry) => `
          <div class="cu-log">
            <span class="cu-log-level ${escapeHtml(entry.level)}">${escapeHtml(entry.level)}</span>
            <span class="cu-log-time">${escapeHtml(String(entry.at ?? "").slice(11, 19))}</span>
            <span class="cu-log-msg">${escapeHtml(entry.message)}</span>
            ${entry.detail ? `<pre class="cu-log-detail">${escapeHtml(entry.detail)}</pre>` : ""}
          </div>`,
        )
        .join("");
      return `<div class="cu-logs" data-logs-panel="${escapeHtml(plugin.id)}">
        <div class="cu-logs-head">
          <span>${escapeHtml(t("customize.logs"))}</span>
          <div class="cu-logs-tools">
            <button class="cu-btn ghost" type="button" data-logs-refresh="${escapeHtml(plugin.id)}">${escapeHtml(t("customize.logsRefresh"))}</button>
            <button class="cu-btn ghost" type="button" data-logs-clear="${escapeHtml(plugin.id)}">${escapeHtml(t("customize.logsClear"))}</button>
          </div>
        </div>
        ${logs === undefined ? `<div class="cu-logs-empty">${escapeHtml(t("customize.logsLoading"))}</div>` : logs.length === 0 ? `<div class="cu-logs-empty">${escapeHtml(t("customize.logsEmpty"))}</div>` : list}
      </div>`;
    };
    const pluginRow = (plugin) => `
        <div class="cu-row${plugin.enabled ? "" : " off"}" data-plugin="${escapeHtml(plugin.id)}">
          <div class="cu-tile">${monogram(primaryName(plugin))}</div>
          <div>
            <div class="cu-name"><span class="cu-name-main">${escapeHtml(primaryName(plugin))}</span>${secondaryName(plugin) ? `<span class="cu-name-alt">${escapeHtml(secondaryName(plugin))}</span>` : ""}<span class="cu-tag">${escapeHtml(plugin.source)}</span>${plugin.status === "error" ? `<button class="cu-tag cu-tag-button" type="button" data-error="${escapeHtml(plugin.id)}">${escapeHtml(t("customize.error"))}</button>` : ""}${plugin.status === "inactive" ? `<span class="cu-tag">${escapeHtml(t("customize.lazy"))}</span>` : ""}</div>
            <div class="cu-desc">${escapeHtml(plugin.description ?? plugin.id)}</div>
            <div class="cu-meta">${escapeHtml(plugin.id)} · v${escapeHtml(plugin.version)} · ${escapeHtml(contributions(plugin))}</div>
            ${
              (plugin.capabilities ?? []).length > 0
                ? `<div class="cu-caps">${plugin.capabilities.map((cap) => `<span class="cu-cap">${escapeHtml(cap)}</span>`).join("")}</div>`
                : ""
            }
          </div>
          <div class="cu-actions">
            ${plugin.status === "error" || plugin.source === "installed" ? `<button class="cu-btn ghost" type="button" data-reload="${escapeHtml(plugin.id)}">${escapeHtml(t("customize.reload"))}</button>` : ""}
            ${plugin.source === "installed" || plugin.status === "error" || logsOpen.has(plugin.id) ? `<button class="cu-btn ghost${logsOpen.has(plugin.id) ? " active" : ""}" type="button" data-logs="${escapeHtml(plugin.id)}">${escapeHtml(t("customize.logs"))}${pluginLogs.get(plugin.id)?.length ? ` · ${pluginLogs.get(plugin.id).length}` : ""}</button>` : ""}
            <button class="cu-switch" type="button" role="switch" aria-checked="${plugin.enabled}" data-toggle="${escapeHtml(plugin.id)}" title="${escapeHtml(t("customize.toggle", { name: primaryName(plugin) }))}" aria-label="${escapeHtml(t("customize.toggle", { name: primaryName(plugin) }))}"><span></span></button>
            ${plugin.source === "installed" ? `<button class="cu-remove${pendingRemove === plugin.id ? " confirm" : ""}" type="button" data-remove="${escapeHtml(plugin.id)}">${pendingRemove === plugin.id ? escapeHtml(t("customize.confirm")) : escapeHtml(t("customize.remove"))}</button>` : ""}
          </div>
        </div>
        ${pluginConsole(plugin)}
        ${pluginConfig(plugin)}`;
    const paintError = (plugin) => {
      toolbar.innerHTML = `
        <button class="cu-btn ghost" type="button" data-error-back>${escapeHtml(t("customize.errorPage.back"))}</button>
        <span class="cu-chip active">${escapeHtml(t("customize.errorPage.title"))}</span>
      `;
      const stack = plugin.errorStack
        ? `<details class="cu-error-stack" open><summary>${escapeHtml(t("customize.errorPage.stack"))}</summary><pre class="cu-error-pre">${escapeHtml(plugin.errorStack)}</pre></details>`
        : "";
      body.innerHTML = `
        <div data-plugin="${escapeHtml(plugin.id)}" data-plugin-error-page>
          <div class="cu-row cu-error-row">
            <div class="cu-tile">${monogram(primaryName(plugin))}</div>
            <div>
              <div class="cu-name"><span class="cu-name-main">${escapeHtml(primaryName(plugin))}</span>${secondaryName(plugin) ? `<span class="cu-name-alt">${escapeHtml(secondaryName(plugin))}</span>` : ""}<span class="cu-tag">${escapeHtml(plugin.source)}</span><span class="cu-tag cu-tag-error">${escapeHtml(t("customize.error"))}</span></div>
              <div class="cu-meta">${escapeHtml(plugin.id)} · v${escapeHtml(plugin.version)}</div>
              <div class="cu-meta">${escapeHtml(t("customize.errorPage.path"))}: ${escapeHtml(plugin.dir)}</div>
            </div>
            <div class="cu-actions">
              <button class="cu-btn" type="button" data-fix="${escapeHtml(plugin.id)}">${escapeHtml(t("customize.errorPage.fix"))}</button>
              <button class="cu-btn" type="button" data-reload="${escapeHtml(plugin.id)}">${escapeHtml(t("customize.reload"))}</button>
              <button class="cu-btn ghost" type="button" data-toggle="${escapeHtml(plugin.id)}">${escapeHtml(plugin.enabled ? t("customize.disable") : t("customize.enable"))}</button>
            </div>
          </div>
          <p class="cu-note cu-error-hint">${escapeHtml(t("customize.errorPage.fixHint"))}</p>
          <div class="cu-error-body">
            <div class="cu-error-label">${escapeHtml(t("customize.errorPage.message"))}</div>
            <pre class="cu-error-pre cu-error-message">${escapeHtml(plugin.error ?? "")}</pre>
            ${stack}
          </div>
          ${pluginConsole(plugin)}
          ${
            (plugin.capabilities ?? []).length > 0
              ? `<div class="cu-error-caps">${plugin.capabilities.map((cap) => `<span class="cu-cap">${escapeHtml(cap)}</span>`).join("")}</div>`
              : ""
          }
        </div>
      `;
      wire();
    };
    if (errorView) {
      const failed = plugins.find((plugin) => plugin.id === errorView);
      if (failed && failed.status === "error") {
        paintError(failed);
        return;
      }
      errorView = "";
    }
    body.innerHTML = `
      ${formOpen ? installForm() : ""}
      ${(() => {
        if (visible.length === 0) return "";
        // `all` shows two kinds of plugin that behave differently: the ones that
        // shipped with the app and cannot be removed, and the ones this person
        // chose to add. Listing them as one run made the boundary invisible —
        // you could not tell which rows you were allowed to delete.
        if (pluginScope !== "all") {
          return `<div class="cu-group">${escapeHtml(t(`customize.group.${pluginScope}`, { count: visible.length + visibleAvailable.length }))}</div>${visible.map((plugin) => pluginRow(plugin)).join("")}`;
        }
        const shipped = visible.filter((plugin) => plugin.source !== "installed");
        const added = visible.filter((plugin) => plugin.source === "installed");
        const section = (list, key) =>
          list.length === 0
            ? ""
            : `<div class="cu-group">${escapeHtml(t(key, { count: list.length }))}</div>${list.map((plugin) => pluginRow(plugin)).join("")}`;
        return section(shipped, "customize.group.builtin") + section(added, "customize.group.installed");
      })()}
      ${
        visible.length === 0 && visibleAvailable.length === 0
          ? `<div class="cu-empty">${escapeHtml(
              pluginScope === "installed" && !query
                ? t("customize.empty.installed")
                : t("customize.empty.plugins", { query }),
            )}</div>`
          : ""
      }
      ${
        visibleAvailable.length > 0
          ? `<div class="cu-group">${escapeHtml(t("customize.group.available", { count: visibleAvailable.length }))}</div>${visibleAvailable.map((entry) => catalogRow(entry)).join("")}`
          : ""
      }
      <p class="cu-note">${escapeHtml(t("customize.note.disable"))}</p>
    `;
    wire();
  };

  /**
   * Registry entries that are not installed yet sit at the bottom of the same
   * list instead of opening a separate marketplace page.
   */
  const catalogRow = (entry) => {
    const text = registryText(entry);
    return `
      <div class="cu-row" data-catalog="${escapeHtml(entry.id)}">
        <div class="cu-tile">${monogram(entry.name)}</div>
        <div>
          <div class="cu-name"><span class="cu-name-main">${escapeHtml(entry.name)}</span>${text.nameAlt ? `<span class="cu-name-alt">${escapeHtml(text.nameAlt)}</span>` : ""}<span class="cu-tag">registry</span>${entry.version ? `<span class="cu-tag">v${escapeHtml(entry.version)}</span>` : ""}</div>
          <div class="cu-desc">${escapeHtml(text.description)}</div>
          <div class="cu-meta">${escapeHtml(entry.id)} · ${escapeHtml(text.category)}</div>
        </div>
        <div class="cu-actions">
          <button class="cu-btn" type="button" data-catalog-install="${escapeHtml(entry.id)}">${ICONS.plus}<span>${escapeHtml(t("customize.install"))}</span></button>
        </div>
      </div>`;
  };

  const installForm = () => `
    <div class="cu-form">
      <div class="row">
        <input class="cu-input" data-field="path" placeholder="${t("customize.pluginPathPlaceholder")}" spellcheck="false" />
        <button class="cu-btn" type="button" data-action="browse">${ICONS.folder}<span>${escapeHtml(t("customize.browse"))}</span></button>
        <button class="cu-btn" type="button" data-action="install">${escapeHtml(t("customize.install"))}</button>
      </div>
      <p class="cu-form-note">${escapeHtml(t("customize.installNote"))}</p>
    </div>
  `;

  const skillSourceChips = () => `
    <div class="cu-dsh-sources">
      <button class="cu-chip${skillSource === "installed" ? " active" : ""}" type="button" data-skill-source="installed">${escapeHtml(t("customize.skills.source.installed"))}</button>
      <button class="cu-chip${skillSource === "market" ? " active" : ""}" type="button" data-skill-source="market">skills.sh</button>
    </div>`;

  const formatInstalls = (count) => {
    try {
      return new Intl.NumberFormat(api.i18n.locale, {
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(count);
    } catch {
      return String(count);
    }
  };

  const skillIsInstalled = (item) => isMarketSkillInstalled(item, installedMarketSkills);

  let skillMarketTimer;
  let skillMarketPending;
  const restoreSkillMarketSearch = () => {
    const input = toolbar.querySelector('[data-role="skill-market-search"]');
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  };

  const loadSkillMarket = async ({ preserveFocus = false } = {}) => {
    const needle = skillMarket.query.trim();
    if (needle.length < 2) {
      skillMarket.items = [];
      skillMarket.error = "";
      skillMarket.loading = false;
      paintSkills();
      if (preserveFocus) restoreSkillMarketSearch();
      return;
    }
    if (skillMarket.loading) {
      skillMarketPending = { preserveFocus };
      return;
    }
    skillMarket.loading = true;
    skillMarket.error = "";
    if (!preserveFocus) paintSkills();
    try {
      skillMarket.items = await api.services.skillMarket.search(needle, 40);
    } catch (error) {
      skillMarket.items = [];
      skillMarket.error = error instanceof Error ? error.message : String(error);
    } finally {
      skillMarket.loading = false;
      paintSkills();
      if (preserveFocus) restoreSkillMarketSearch();
      if (skillMarketPending) {
        const next = skillMarketPending;
        skillMarketPending = undefined;
        void loadSkillMarket(next);
      }
    }
  };

  const installSkillMarket = async (id, scope) => {
    const item = skillMarket.items.find((row) => row.id === id);
    if (!item || !item.installable || skillMarket.busy) return;
    skillMarket.busy = `${id}:${scope}`;
    skillMarket.error = "";
    paintSkills();
    try {
      const result = await api.services.skillMarket.install({
        marketId: item.id,
        source: item.source,
        slug: item.slug,
        name: item.name,
        scope,
      });
      api.ui.toast(t("customize.skills.market.done", { name: result.name }), "success");
      await load();
    } catch (error) {
      skillMarket.error = error instanceof Error ? error.message : String(error);
    } finally {
      skillMarket.busy = "";
      paintSkills();
    }
  };

  const checkSkillUpdates = async () => {
    if (checkingSkillUpdates) return;
    checkingSkillUpdates = true;
    paintSkills();
    try {
      const result = await api.services.skillMarket.checkUpdates();
      installedMarketSkills = result.skills;
      const updates = result.skills.filter((skill) => skill.updateAvailable).length;
      api.ui.toast(
        updates > 0
          ? t("customize.skills.market.updates", { count: updates })
          : t("customize.skills.market.upToDate"),
        updates > 0 ? "info" : "success",
      );
      for (const warning of (result.warnings ?? []).slice(0, 2)) {
        api.ui.toast(warning, "warning");
      }
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
    } finally {
      checkingSkillUpdates = false;
      paintSkills();
    }
  };

  const updateMarketSkill = async (path) => {
    const entry = installedMarketSkills.find((skill) => skill.path === path);
    const confirmed = await api.ui.confirm({
      title: t("customize.skills.market.updateTitle"),
      message: entry?.name ?? path,
      confirmLabel: t("customize.skills.market.updateConfirm"),
      cancelLabel: t("customize.dsh.cancel"),
    });
    if (!confirmed) return;
    try {
      const result = await api.services.skillMarket.update(path);
      await load();
      api.ui.toast(t("customize.skills.market.updated", { name: result.name }), "success");
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
    } finally {
      paintSkills();
    }
  };

  const removeMarketSkill = async (path) => {
    if (pendingRemove !== `skill:${path}`) {
      pendingRemove = `skill:${path}`;
      paintSkills();
      return;
    }
    pendingRemove = "";
    const entry = installedMarketSkills.find((skill) => skill.path === path);
    try {
      installedMarketSkills = await api.services.skillMarket.remove(path);
      await load();
      api.ui.toast(
        t("customize.skills.market.removed", { name: entry?.name ?? path }),
        "success",
      );
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
    } finally {
      paintSkills();
    }
  };

  const paintSkillMarket = () => {
    toolbar.innerHTML = `
      ${skillSourceChips()}
      <label class="cu-search cu-skill-market-search">${ICONS.search}<input data-role="skill-market-search" placeholder="${escapeHtml(t("customize.skills.market.search"))}" spellcheck="false" value="${escapeHtml(skillMarket.query)}" /></label>
    `;
    const needle = skillMarket.query.trim();
    const rows = skillMarket.items
      .map((item) => {
        const installed = skillIsInstalled(item);
        const busyProfile = skillMarket.busy === `${item.id}:profile`;
        const busyProject = skillMarket.busy === `${item.id}:project`;
        const disabled = Boolean(skillMarket.busy);
        const actions = installed
          ? `<span class="cu-tag cu-dsh-auto">${escapeHtml(t("customize.skills.market.installed"))}</span>`
          : item.installable
            ? `<button class="cu-btn ghost" type="button" data-skill-install="profile" data-skill-market-id="${escapeHtml(item.id)}" ${disabled ? "disabled" : ""}>${busyProfile ? escapeHtml(t("customize.skills.market.installing")) : escapeHtml(t("customize.skills.market.profile"))}</button>
               <button class="cu-btn ghost" type="button" data-skill-install="project" data-skill-market-id="${escapeHtml(item.id)}" ${disabled ? "disabled" : ""}>${busyProject ? escapeHtml(t("customize.skills.market.installing")) : escapeHtml(t("customize.skills.market.project"))}</button>`
            : `<span class="cu-tag">${escapeHtml(t("customize.skills.market.unsupported"))}</span>`;
        return `
          <div class="cu-row">
            <div class="cu-tile">${monogram(item.name)}</div>
            <div>
              <div class="cu-name"><span>${escapeHtml(item.name)}</span><span class="cu-tag">${escapeHtml(item.source)}</span></div>
              <div class="cu-meta">${escapeHtml(t("customize.skills.market.installs", { count: formatInstalls(item.installs) }))}</div>
            </div>
            <div class="cu-actions">${actions}</div>
          </div>`;
      })
      .join("");
    body.innerHTML = `
      <p class="cu-source-note">${escapeHtml(t("customize.skills.market.note"))}</p>
      ${
        needle.length < 2
          ? `<div class="cu-empty">${escapeHtml(t("customize.skills.market.hint"))}</div>`
          : skillMarket.loading && skillMarket.items.length === 0
            ? `<div class="cu-empty">${escapeHtml(t("customize.skills.market.loading"))}</div>`
            : skillMarket.items.length === 0 && !skillMarket.error
              ? `<div class="cu-empty">${escapeHtml(t("customize.skills.market.empty"))}</div>`
              : rows
      }
      ${
        skillMarket.error
          ? `<p class="cu-note cu-error-message">${escapeHtml(skillMarket.error)}</p>`
          : ""
      }
    `;
    wire();
  };

  const paintSkills = () => {
    if (skillSource === "market") {
      paintSkillMarket();
      return;
    }
    const counts = { all: skills.length };
    for (const origin of ["project", "profile", "shared", "plugin"]) {
      counts[origin] = skills.filter((skill) => skill.origin === origin).length;
    }
    const chip = (scope, key) =>
      `<button class="cu-chip${skillScope === scope ? " active" : ""}" type="button" data-skill-scope="${scope}">${escapeHtml(t(key, { count: counts[scope] ?? 0 }))}</button>`;
    toolbar.innerHTML = `
      ${skillSourceChips()}
      <label class="cu-search">${ICONS.search}<input data-role="search" placeholder="${t("customize.searchSkills")}" spellcheck="false" value="${escapeHtml(query)}" /></label>
      ${chip("all", "customize.chip.all")}
      ${chip("project", "customize.chip.skillProject")}
      ${chip("profile", "customize.chip.skillProfile")}
      ${chip("shared", "customize.chip.skillShared")}
      ${chip("plugin", "customize.chip.skillPlugin")}
      <span class="cu-chip active">${escapeHtml(t("customize.skills.count", { enabled: skills.filter((skill) => skill.enabled).length, total: skills.length }))}</span>
      ${
        installedMarketSkills.length > 0
          ? `<button class="cu-btn ghost" type="button" data-skill-action="check-updates" ${checkingSkillUpdates ? "disabled" : ""}>${ICONS.refresh}<span>${escapeHtml(checkingSkillUpdates ? t("customize.skills.market.checking") : t("customize.skills.market.checkUpdates"))}</span></button>`
          : ""
      }
    `;
    const rank = { project: 0, profile: 1, shared: 2, plugin: 3 };
    const scoped = (skillScope === "all" ? skills : skills.filter((skill) => skill.origin === skillScope))
      .slice()
      .sort(
        (left, right) =>
          (rank[left.origin] ?? 9) - (rank[right.origin] ?? 9) ||
          left.name.localeCompare(right.name),
      );
    const visible = scoped.filter((skill) =>
      matches(`${skill.name} ${skill.description ?? ""} ${skill.baseDir}`),
    );
    const tracked = new Map(installedMarketSkills.map((entry) => [entry.path, entry]));
    body.innerHTML = `
      <p class="cu-source-note">${escapeHtml(t(`customize.skillScope.${skillScope}`))}</p>
      <div class="cu-group">${escapeHtml(t("customize.group.skills", { count: visible.length }))}</div>
      ${
        visible.length === 0
          ? `<div class="cu-empty">${escapeHtml(t("customize.empty.skills", { query }))}</div>`
          : visible
              .map((skill) => {
                const marketEntry = tracked.get(skill.baseDir);
                return `
        <div class="cu-row${skill.enabled ? "" : " off"}">
          <div class="cu-tile">${monogram(skill.name)}</div>
          <div>
            <div class="cu-name">
              <button class="cu-name-toggle" type="button" data-skill-open="${escapeHtml(skill.baseDir)}" title="${escapeHtml(t("customize.skills.viewBody"))}">${escapeHtml(skill.name)}</button><span class="cu-tag">${escapeHtml(t(`customize.skillTag.${skill.origin}`))}</span>${marketEntry ? '<span class="cu-tag">skills.sh</span>' : ""}${marketEntry?.updateAvailable ? `<span class="cu-tag cu-dsh-partial">${escapeHtml(t("customize.skills.market.hasUpdate"))}</span>` : ""}
            </div>
            ${skill.description ? `<div class="cu-desc">${escapeHtml(skill.description)}</div>` : ""}
            <div class="cu-meta" title="${escapeHtml(skill.baseDir)}">${escapeHtml(skill.baseDir)}</div>
          </div>
          <div class="cu-actions">
            ${marketEntry?.updateAvailable ? `<button class="cu-btn" type="button" data-skill-update="${escapeHtml(skill.baseDir)}">${escapeHtml(t("customize.skills.market.update"))}</button>` : ""}
            ${marketEntry ? `<button class="cu-remove${pendingRemove === `skill:${skill.baseDir}` ? " confirm" : ""}" type="button" data-skill-remove="${escapeHtml(skill.baseDir)}">${pendingRemove === `skill:${skill.baseDir}` ? escapeHtml(t("customize.confirm")) : escapeHtml(t("customize.skills.market.remove"))}</button>` : ""}
            <button class="cu-switch" type="button" role="switch" aria-checked="${skill.enabled}" data-skill="${escapeHtml(skill.baseDir)}" title="${escapeHtml(t("customize.toggle", { name: skill.name }))}" aria-label="${escapeHtml(t("customize.toggle", { name: skill.name }))}"><span></span></button>
          </div>
        </div>`;
              })
              .join("")
      }
      <p class="cu-note">${escapeHtml(t("customize.note.skills"))}</p>
    `;
    wire();
  };

  const mcpModeSwitch = () => `
    <div class="mcp-modes" role="tablist" aria-label="${t("customize.editorMode")}">
      <button type="button" role="tab" aria-selected="${mcpMode === "form"}" class="${mcpMode === "form" ? "active" : ""}" data-mcp-mode="form">${escapeHtml(t("customize.mode.form"))}</button>
      <button type="button" role="tab" aria-selected="${mcpMode === "json"}" class="${mcpMode === "json" ? "active" : ""}" data-mcp-mode="json">JSON</button>
    </div>
  `;

  const pairRows = (kind, rows, keyPlaceholder, valuePlaceholder) => `
    ${rows
      .map(
        (row, index) => `
      <div class="mcp-pair" data-${kind}-row="${index}">
        <input class="cu-input" data-${kind}-key="${index}" value="${escapeHtml(row.key)}" placeholder="${keyPlaceholder}" spellcheck="false" />
        <input class="cu-input" data-${kind}-value="${index}" value="${escapeHtml(row.value)}" placeholder="${valuePlaceholder}" spellcheck="false" />
        <button class="cu-icon-btn" type="button" data-${kind}-remove="${index}" title="${t("customize.removeRow")}" aria-label="${t("customize.removeRow")}">${ICONS.close}</button>
      </div>`,
      )
      .join("")}
    <button class="cu-btn ghost mcp-add-row" type="button" data-${kind}-add="1">${ICONS.plus}<span>${escapeHtml(t("customize.addRow"))}</span></button>
  `;

  const serverForm = () => `
    <div class="cu-form mcp-form">
      <div class="mcp-form-head">
        <span class="mcp-form-title">${escapeHtml(
          mcpEditing ? t("customize.editServer", { name: mcpEditing }) : t("customize.newServer"),
        )}</span>
        ${mcpModeSwitch()}
      </div>
      <label class="mcp-field">
        <span class="mcp-label">${escapeHtml(t("customize.field.name"))}</span>
        <input class="cu-input" data-field="name" value="${escapeHtml(mcpDraft.name)}" placeholder="${t("customize.mcpNamePlaceholder")}" spellcheck="false" />
        <span class="mcp-hint">${escapeHtml(t("customize.mcp.nameHint"))}</span>
      </label>
      <label class="mcp-field">
        <span class="mcp-label">${escapeHtml(t("customize.field.description"))}</span>
        <input class="cu-input" data-field="description" value="${escapeHtml(mcpDraft.description)}" placeholder="${t("customize.mcpDescriptionPlaceholder")}" spellcheck="false" />
      </label>
      <div class="mcp-field">
        <span class="mcp-label">${escapeHtml(t("customize.transport"))}</span>
        <div class="mcp-segment" role="group" aria-label="${t("customize.transport")}">
          <button type="button" class="${mcpDraft.transport === "stdio" ? "active" : ""}" data-mcp-transport="stdio">${escapeHtml(t("customize.transport.command"))}</button>
          <button type="button" class="${mcpDraft.transport === "http" ? "active" : ""}" data-mcp-transport="http">HTTP</button>
        </div>
        <span class="mcp-hint">${escapeHtml(t("customize.mcp.transportHint"))}</span>
      </div>
      ${
        mcpDraft.transport === "stdio"
          ? `
      <label class="mcp-field">
        <span class="mcp-label">${escapeHtml(t("customize.field.command"))}</span>
        <input class="cu-input" data-field="commandLine" value="${escapeHtml(mcpDraft.commandLine)}" placeholder="npx -y @modelcontextprotocol/server-github" spellcheck="false" />
        <span class="mcp-hint">${escapeHtml(t("customize.mcp.commandHint"))}</span>
      </label>
      <div class="mcp-field">
        <span class="mcp-label">${escapeHtml(t("customize.field.environment"))}</span>
        <div class="mcp-pairs">
          ${pairRows("env", mcpDraft.env, "NAME", "value or \${NAME}")}
        </div>
        <span class="mcp-hint">${escapeHtml(t("customize.mcp.envHint"))}</span>
      </div>`
          : `
      <label class="mcp-field">
        <span class="mcp-label">URL</span>
        <input class="cu-input" data-field="url" value="${escapeHtml(mcpDraft.url)}" placeholder="https://example.com/mcp" spellcheck="false" />
      </label>
      <div class="mcp-field">
        <span class="mcp-label">${escapeHtml(t("customize.field.headers"))}</span>
        <div class="mcp-pairs">
          ${pairRows("headers", mcpDraft.headers, "Authorization", "Bearer \${TOKEN}")}
        </div>
        <span class="mcp-hint">${escapeHtml(t("customize.mcp.headersHint"))}</span>
      </div>`
      }
      <label class="mcp-field mcp-timeout">
        <span class="mcp-label">${escapeHtml(t("customize.field.timeout"))}</span>
        <input class="cu-input" data-field="timeout" value="${escapeHtml(mcpDraft.timeout)}" placeholder="60" inputmode="numeric" spellcheck="false" />
        <span class="mcp-hint">${escapeHtml(t("customize.mcp.timeoutHint"))}</span>
      </label>
      <div class="mcp-form-foot">
        ${
          mcpEditing
            ? `<button class="cu-btn ghost" type="button" data-mcp-cancel>${escapeHtml(t("customize.cancelEdit"))}</button>`
            : ""
        }
        <button class="cu-btn" type="button" data-mcp-save="form">${escapeHtml(t("customize.saveServer"))}</button>
      </div>
    </div>
  `;

  const jsonForm = () => `
    <div class="cu-form mcp-form">
      <div class="mcp-form-head">
        <span class="mcp-form-title">${escapeHtml(
          mcpEditing ? t("customize.editServer", { name: mcpEditing }) : t("customize.newServer"),
        )}</span>
        ${mcpModeSwitch()}
      </div>
      <textarea class="cu-input mcp-json" data-field="mcp-json" rows="10" spellcheck="false" placeholder='{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_TOKEN": "\${GITHUB_TOKEN}" }
    }
  }
}'>${escapeHtml(mcpJson)}</textarea>
      <span class="mcp-hint">${escapeHtml(t("customize.mcp.jsonHint"))}</span>
      <div class="mcp-error" data-role="mcp-error" role="alert"></div>
      <div class="mcp-form-foot">
        <button class="cu-btn" type="button" data-mcp-save="json">${escapeHtml(t("customize.saveServer"))}</button>
      </div>
    </div>
  `;

  /**
   * Pi connects MCP servers in the background after a session boots, so the
   * first paint often has no tool lists yet. Poll briefly instead of asking the
   * user to reopen the page.
   */
  const startMcpPoll = () => {
    if (mcpPoll) return;
    let ticks = 0;
    mcpPoll = setInterval(async () => {
      ticks += 1;
      const pending = servers.some(
        (server) => server.enabled && (server.tools ?? []).length === 0,
      );
      if (!root.isConnected || active !== "mcp" || !pending || ticks > 8) {
        clearInterval(mcpPoll);
        mcpPoll = undefined;
        return;
      }
      try {
        const next = await api.services.agent.mcpServers();
        if (JSON.stringify(next) === JSON.stringify(servers)) return;
        servers = next;
        const focused = document.activeElement;
        const typing =
          root.contains(focused) && (focused?.tagName === "INPUT" || focused?.tagName === "TEXTAREA");
        if (active === "mcp" && !formOpen && !typing) paintBody();
      } catch {
        /* the engine may still be booting; the next tick retries */
      }
    }, 2500);
  };

  const paintMcp = () => {
    toolbar.innerHTML = `
      <label class="cu-search">${ICONS.search}<input data-role="search" placeholder="${t("customize.searchServers")}" spellcheck="false" value="${escapeHtml(query)}" /></label>
      <span class="cu-chip active">${escapeHtml(t("customize.appProfile"))}</span>
      <button class="cu-btn" type="button" data-action="add">${formOpen ? escapeHtml(t("customize.cancel")) : `${ICONS.plus}<span>${escapeHtml(t("customize.addServer"))}</span>`}</button>
    `;
    const visible = servers.filter((server) =>
      matches(`${server.name} ${server.description ?? ""} ${server.command ?? server.url ?? ""}`),
    );
    /**
     * Tool counts come from the running session, which connects MCP servers in
     * the background; a server that just started shows its list a moment later.
     */
    const toolsBlock = (server) => {
      const tools = server.tools ?? [];
      if (tools.length === 0) return "";
      const label = t(
        tools.length === 1 ? "customize.mcp.tools.one" : "customize.mcp.tools.other",
        { count: tools.length },
      );
      return `<details class="cu-mcp-tools">
        <summary><i></i>${escapeHtml(label)}${ICONS.chevron}</summary>
        <ul>${tools
          .map(
            (tool) =>
              `<li><b>${escapeHtml(tool.name)}</b>${
                tool.description ? `<span>${escapeHtml(tool.description)}</span>` : ""
              }</li>`,
          )
          .join("")}</ul>
      </details>`;
    };
    body.innerHTML = `
      ${formOpen ? (mcpMode === "json" ? jsonForm() : serverForm()) : ""}
      <div class="cu-group">${escapeHtml(t("customize.group.servers", { count: visible.length }))}</div>
      ${
        visible.length === 0
          ? `<div class="cu-empty">${escapeHtml(t("customize.empty.mcp"))}</div>`
          : visible
              .map(
                (server) => `
        <div class="cu-row${server.enabled ? "" : " off"}">
          <div class="cu-tile">${monogram(server.name)}</div>
          <div>
            <div class="cu-name">${escapeHtml(server.name)}<span class="cu-tag">${escapeHtml(server.transport)}</span></div>
            ${server.description ? `<div class="cu-desc">${escapeHtml(server.description)}</div>` : ""}
            <div class="cu-meta" title="${escapeHtml(server.command || server.url || "")}">${escapeHtml(server.command ? [server.command, ...(server.args ?? [])].join(" ") : server.url ?? "")}</div>
            ${toolsBlock(server)}
          </div>
          <div class="cu-actions">
            <button class="cu-icon-btn" type="button" data-mcp-edit="${escapeHtml(server.name)}" title="${escapeHtml(t("customize.editServerAction"))}" aria-label="${escapeHtml(t("customize.editServerAction"))}">${ICONS.pencil}</button>
            <button class="cu-switch" type="button" role="switch" aria-checked="${server.enabled}" data-mcp-toggle="${escapeHtml(server.name)}" aria-label="${escapeHtml(t("customize.toggle", { name: server.name }))}"><span></span></button>
            <button class="cu-remove${pendingRemove === `mcp:${server.name}` ? " confirm" : ""}" type="button" data-mcp-remove="${escapeHtml(server.name)}">${pendingRemove === `mcp:${server.name}` ? escapeHtml(t("customize.confirm")) : escapeHtml(t("customize.remove"))}</button>
          </div>
        </div>`,
              )
              .join("")
      }
      <p class="cu-note">${escapeHtml(t("customize.note.mcp"))}</p>
    `;
    wire();
    startMcpPoll();
  };

  const extensionForm = () => `
    <div class="cu-form">
      <div class="row">
        <input class="cu-input" data-field="extension" placeholder="${escapeHtml(t("customize.extensions.installedHint"))}" spellcheck="false" />
        <button class="cu-btn" type="button" data-action="install-extension">${t("customize.extensions.install")}</button>
      </div>
      <p class="cu-note">${t("customize.extensions.formNote")}</p>
    </div>
  `;

  const profileGroup = (label, paths, open = openProfileGroups.has(label)) => {
    const unique = [...new Set(paths.filter(Boolean))].sort();
    return `<details class="cu-profile-group" data-profile-group="${escapeHtml(label)}"${open ? " open" : ""}>
      <summary><span>${escapeHtml(label)}</span><span class="cu-profile-count">${unique.length}</span></summary>
      ${
        unique.length === 0
          ? `<div class="cu-profile-empty">${escapeHtml(t("settings.none"))}</div>`
          : `<ul class="cu-profile-list">${unique
              .map(
                (path) =>
                  `<li class="cu-profile-path"><code>${escapeHtml(path)}</code></li>`,
              )
              .join("")}</ul>`
      }
    </details>`;
  };

  const paintExtensions = () => {
    const shown = hideInternals ? extensions.filter((entry) => entry.kind !== "bundled") : extensions;
    toolbar.innerHTML = `
      <label class="cu-search">${ICONS.search}<input data-role="search" placeholder="${t("customize.extensions.search")}" spellcheck="false" value="${escapeHtml(query)}" /></label>
      <span class="cu-chip active">${
        hideInternals
          ? t("customize.extensions.installedCount", { count: shown.length })
          : t("customize.extensions.enabledCount", {
              enabled: shown.filter((entry) => entry.enabled).length,
              tools: liveTools.length,
            })
      }</span>
      <button class="cu-btn" type="button" data-action="add">${formOpen ? escapeHtml(t("customize.cancel")) : `${ICONS.plus}<span>${t("customize.extensions.add")}</span>`}</button>
    `;
    const visible = shown.filter((entry) =>
      matches(`${entry.title} ${entry.name} ${entry.description} ${entry.path}`),
    );
    body.innerHTML = `
      ${formOpen ? extensionForm() : ""}
      <div class="cu-group">${
        hideInternals
          ? t("customize.extensions.groupInstalled", { count: visible.length })
          : t("customize.extensions.group", { count: visible.length })
      }</div>
      ${
        visible.length === 0
          ? `<div class="cu-empty">${escapeHtml(
              hideInternals
                ? t("customize.extensions.emptyInstalled")
                : t("customize.extensions.empty", { query }),
            )}</div>`
          : visible
              .map((entry) => {
                const live = entry.tools.some((tool) => liveTools.includes(tool));
                return `
        <div class="cu-row${entry.enabled ? "" : " off"}" data-extension="${escapeHtml(entry.id)}">
          <div class="cu-tile">${monogram(entry.title)}</div>
          <div>
            <div class="cu-name">${escapeHtml(entry.title)}<span class="cu-tag">${escapeHtml(entry.kind)}</span>${entry.enabled && live ? `<span class="cu-tag">${t("customize.extensions.live")}</span>` : ""}${entry.available ? "" : `<span class="cu-tag">${t("customize.extensions.missing")}</span>`}</div>
            <div class="cu-desc">${escapeHtml(entry.description)}</div>
            <div class="cu-meta">${escapeHtml(entry.name)}${entry.version ? ` · v${escapeHtml(entry.version)}` : ""}${entry.tools.length ? ` · ${escapeHtml(entry.tools.join(", "))}` : ""}</div>
          </div>
          <div class="cu-actions">
            <button class="cu-switch" type="button" role="switch" aria-checked="${entry.enabled}" data-extension-toggle="${escapeHtml(entry.id)}" title="${escapeHtml(t("customize.toggle", { name: entry.title }))}" aria-label="${escapeHtml(t("customize.toggle", { name: entry.title }))}"${entry.available ? "" : " disabled"}><span></span></button>
            ${entry.removable ? `<button class="cu-remove${pendingRemove === `ext:${entry.id}` ? " confirm" : ""}" type="button" data-extension-remove="${escapeHtml(entry.id)}">${pendingRemove === `ext:${entry.id}` ? t("customize.extensions.confirm") : t("customize.extensions.remove")}</button>` : ""}
          </div>
        </div>`;
              })
              .join("")
      }
      <p class="cu-note">${t(
        hideInternals ? "customize.extensions.noteInstalled" : "customize.extensions.note",
      )}</p>
      ${hideInternals ? "" : `<section class="cu-profile">
        <div class="cu-group">${t("customize.extensions.profileTitle")}</div>
        <p class="cu-note">${t("customize.extensions.profileNote")}</p>
        ${profileGroup(
          t("customize.extensions.packageRoots"),
          extensions.map((entry) => entry.path),
        )}
        ${profileGroup(
          t("customize.extensions.localExtensions"),
          native.extensionPaths ?? [],
        )}
        ${profileGroup(t("settings.skillRoots"), native.skillPaths ?? [])}
        ${profileGroup(t("settings.promptRoots"), native.promptPaths ?? [])}
        ${profileGroup(t("settings.themeRoots"), native.themePaths ?? [])}
        ${
          native.diagnostics?.length
            ? `<details class="cu-profile-group"><summary><span>${t(
                `settings.loaderNotes.${native.diagnostics.length === 1 ? "one" : "other"}`,
                { count: native.diagnostics.length },
              )}</span></summary><div class="cu-profile-empty">${escapeHtml(
                native.diagnostics.join("\n"),
              )}</div></details>`
            : ""
        }
      </section>`}
    `;
    wire();
  };

  /**
   * Toolbar-only wiring. Rebinding is safe because `paintDshToolbar()` replaces
   * the toolbar nodes; the market list is left untouched so search focus and
   * scroll position survive a checkbox toggle.
   */
  const wireDshToolbar = () => {
    for (const tab of toolbar.querySelectorAll("[data-plugin-tab]")) {
      tab.addEventListener("click", () => {
        pluginTab = tab.dataset.pluginTab;
        paintHeader();
        paintPlugins();
      });
    }
    for (const chip of toolbar.querySelectorAll("[data-dsh-source]")) {
      chip.addEventListener("click", () => {
        const source = chip.dataset.dshSource;
        if (source === dsh.source) return;
        dsh.source = source;
        paintPlugins();
      });
    }
    const homeInput = toolbar.querySelector('[data-role="dsh-home"]');
    if (homeInput) {
      const commitHome = () => {
        const next = homeInput.value.trim();
        if (next && next !== dsh.home) void scanDsh({ home: next });
      };
      homeInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commitHome();
        }
      });
      homeInput.addEventListener("blur", commitHome);
    }
    toolbar
      .querySelector('[data-dsh-action="pick-home"]')
      ?.addEventListener("click", async () => {
        try {
          const picked = await api.services.dshImport.pickHome();
          if (picked) await scanDsh({ home: picked });
        } catch (error) {
          dsh.error = error instanceof Error ? error.message : String(error);
          paintPlugins();
        }
      });
    toolbar
      .querySelector('[data-dsh-action="refresh"]')
      ?.addEventListener("click", () => void scanDsh());
    toolbar
      .querySelector('[data-dsh-action="import-all"]')
      ?.addEventListener("click", () =>
        void runDshImport(dshImportable(dsh.report?.items ?? []).map((item) => item.id)),
      );
    const marketInput = toolbar.querySelector('[data-role="dsh-market-search"]');
    if (marketInput) {
      clearTimeout(marketTimer);
      marketInput.addEventListener("input", () => {
        dsh.market.query = marketInput.value;
        clearTimeout(marketTimer);
        marketTimer = setTimeout(() => void loadMarket({ preserveFocus: true }), 300);
      });
    }
    toolbar
      .querySelector('[data-role="dsh-market-category"]')
      ?.addEventListener("change", (event) => {
        dsh.market.category = event.target.value;
        void loadMarket();
      });
    toolbar
      .querySelector('[data-dsh-action="market-refresh"]')
      ?.addEventListener("click", () => void loadMarket({ refresh: true }));
    toolbar
  };

  const wire = () => {
    const search = toolbar.querySelector('[data-role="search"]');
    if (search) {
      search.addEventListener("input", (event) => {
        query = event.target.value;
        paintBody();
        const next = toolbar.querySelector('[data-role="search"]');
        next?.focus();
        next?.setSelectionRange(query.length, query.length);
      });
    }
    for (const group of body.querySelectorAll("[data-profile-group]")) {
      group.addEventListener("toggle", () => {
        if (group.open) openProfileGroups.add(group.dataset.profileGroup);
        else openProfileGroups.delete(group.dataset.profileGroup);
      });
    }
    toolbar.querySelector('[data-action="add"]')?.addEventListener("click", () => {
      formOpen = !formOpen;
      if (formOpen && active === "mcp") resetMcpDraft();
      paintBody();
    });
    wireDshToolbar();
    // The market's own controls. Bound here rather than in `wireDshToolbar`
    // because that one only ever touches the tabs it knows about.
    for (const toggle of body.querySelectorAll("[data-market-toggle]")) {
      toggle.addEventListener("click", async () => {
        if (busy) return;
        busy = true;
        const plugin = plugins.find((entry) => entry.id === toggle.dataset.marketToggle);
        try {
          if (!plugin) return;
          if (plugin.enabled) await api.services.plugins.disable(plugin.id);
          else await api.services.plugins.enable(plugin.id);
          await load();
          paint();
        } catch (error) {
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        } finally {
          busy = false;
        }
      });
    }
    const marketInput = toolbar.querySelector('[data-role="market-search"]');
    marketInput?.addEventListener("input", () => {
      marketQuery = marketInput.value;
      const caret = marketInput.selectionStart ?? marketQuery.length;
      paintMarket();
      const next = toolbar.querySelector('[data-role="market-search"]');
      next?.focus();
      next?.setSelectionRange(caret, caret);
    });
    toolbar.querySelector('[data-action="refresh-market"]')?.addEventListener("click", () => {
      void (async () => {
        catalog = await api.services.catalog.list();
        paintMarket();
      })();
    });
    for (const button of body.querySelectorAll("[data-dsh-fetch]")) {
      button.addEventListener("click", () => void fetchDshMarket([button.dataset.dshFetch]));
    }
    for (const button of body.querySelectorAll("[data-dsh-toggle]")) {
      button.addEventListener("click", () => {
        const id = button.getAttribute("data-dsh-toggle");
        const next = button.getAttribute("data-next") === "on";
        if (!id) return;
        dsh.busy = true;
        button.disabled = true;
        (next ? api.services.plugins.activate(id) : api.services.plugins.deactivate(id))
          .then(async () => {
            plugins = await api.services.plugins.list();
            api.ui.toast(
              t("customize.dsh.installed.toggled", { id, state: next ? t("customize.dsh.installed.on") : t("customize.dsh.installed.off") }),
              "success",
            );
          })
          .catch((error) => {
            api.ui.toast(error instanceof Error ? error.message : String(error), "error");
          })
          .finally(() => {
            dsh.busy = false;
            paintPlugins();
          });
      });
    }
    for (const button of body.querySelectorAll("[data-dsh-import]")) {
      button.addEventListener("click", () => void runDshImport([button.dataset.dshImport]));
    }
    // The three actions on an imported plugin. All three refresh the whole
    // snapshot rather than patching one field: enable/disable changes the
    // capability lists too, and a half-updated view lies about what is running.
    const withPluginAction = (selector, run) => {
      for (const button of body.querySelectorAll(selector)) {
        button.addEventListener("click", async () => {
          const id = button.getAttribute(selector.slice(1, -1));
          if (!id) return;
          button.disabled = true;
          try {
            await run(id);
            await load();
            paintPlugins();
          } catch (error) {
            api.ui.toast(error instanceof Error ? error.message : String(error), "error");
            button.disabled = false;
          }
        });
      }
    };
    withPluginAction("[data-dsh-toggle]", (id) => {
      const button = body.querySelector(`[data-dsh-toggle="${id}"]`);
      return button?.getAttribute("data-next") === "on"
        ? api.services.plugins.activate(id)
        : api.services.plugins.deactivate(id);
    });
    withPluginAction("[data-dsh-reload]", (id) => api.services.plugins.reload(id));
    withPluginAction("[data-dsh-remove]", async (id) => {
      await api.services.plugins.uninstall(id);
      api.ui.toast(t("customize.dsh.installed.removed", { id }), "success");
    });
    for (const button of body.querySelectorAll("[data-dsh-copy]")) {
      button.addEventListener("click", () => void copyDshPrompt(findDsh(button.dataset.dshCopy)));
    }
    for (const button of body.querySelectorAll("[data-dsh-port]")) {
      button.addEventListener("click", () => void portDsh(findDsh(button.dataset.dshPort)));
    }
    for (const chip of toolbar.querySelectorAll("[data-scope]")) {
      chip.addEventListener("click", () => {
        pluginScope = chip.dataset.scope;
        query = "";
        paintPlugins();
      });
    }
    for (const chip of toolbar.querySelectorAll("[data-skill-scope]")) {
      chip.addEventListener("click", () => {
        skillScope = chip.dataset.skillScope;
        query = "";
        paintSkills();
      });
    }
    for (const chip of toolbar.querySelectorAll("[data-skill-source]")) {
      chip.addEventListener("click", () => {
        const source = chip.dataset.skillSource;
        if (source === skillSource) return;
        skillSource = source;
        paintSkills();
      });
    }
    const marketSearch = toolbar.querySelector('[data-role="skill-market-search"]');
    if (marketSearch) {
      clearTimeout(skillMarketTimer);
      marketSearch.addEventListener("input", () => {
        skillMarket.query = marketSearch.value;
        clearTimeout(skillMarketTimer);
        skillMarketTimer = setTimeout(
          () => void loadSkillMarket({ preserveFocus: true }),
          350,
        );
      });
    }
    for (const button of body.querySelectorAll("[data-skill-install]")) {
      button.addEventListener("click", () =>
        void installSkillMarket(
          button.dataset.skillMarketId,
          button.dataset.skillInstall,
        ),
      );
    }
    toolbar
      .querySelector('[data-skill-action="check-updates"]')
      ?.addEventListener("click", () => void checkSkillUpdates());
    for (const button of body.querySelectorAll("[data-skill-update]")) {
      button.addEventListener("click", () => void updateMarketSkill(button.dataset.skillUpdate));
    }
    for (const button of body.querySelectorAll("[data-skill-remove]")) {
      button.addEventListener("click", () => void removeMarketSkill(button.dataset.skillRemove));
    }
    for (const button of body.querySelectorAll("[data-catalog-install]")) {
      button.addEventListener("click", async () => {
        /*
         * 安装有状态可见。
         *
         * 以前只 `disabled = true` —— 文字不变、颜色不变，看起来就是「点了
         * 没反应」。而一个带 runtime 的插件（GIS 那个 7 MB）要装几十秒，
         * 这期间用户唯一能做的是反复点同一个按钮或者以为坏了。
         *
         * 现在：文字换成「安装中…」、加一个自旋标记、按钮保持 disabled。
         * 状态写在 `data-busy` 上而不是直接改 textContent —— `paint()` 会
         * 整体重画，改过的文字会被冲掉，而 data 属性在重画前一直有效。
         */
        if (button.dataset.busy === "1") return;
        button.dataset.busy = "1";
        const label = button.textContent;
        const updating = /update|更新/i.test(label ?? "");
        button.disabled = true;
        button.classList.add("is-busy");
        button.innerHTML = `<span class="cu-spinner" aria-hidden="true"></span>${escapeHtml(
          t(updating ? "customize.updating" : "customize.installing"),
        )}`;
        try {
          await api.services.catalog.install(button.dataset.catalogInstall);
          await load();
          paint();
          api.ui.toast(t("customize.installedFromRegistry"), "success");
        } catch (error) {
          // 失败要恢复可点，否则只能重开页面。
          button.disabled = false;
          button.classList.remove("is-busy");
          button.innerHTML = escapeHtml(label ?? "");
          button.dataset.busy = "";
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        }
      });
    }
    // A zip and a folder are both valid installs — `installFromPath` already
    // branched on the extension — but the only way to name one was to type its
    // path. A downloaded package has no reason to live somewhere you memorised.
    const browse = () => {
      void (async () => {
        const picked = await api.ui.pickFile({
          title: t("customize.browseTitle"),
          filters: [
            { name: t("customize.filterZip"), extensions: ["zip"] },
            { name: t("customize.filterAll"), extensions: ["*"] },
          ],
        });
        const path = picked?.[0];
        if (path) await install(path);
      })();
    };
    toolbar.querySelector('[data-action="browse"]')?.addEventListener("click", browse);
    body.querySelector('[data-action="browse"]')?.addEventListener("click", browse);
    toolbar.querySelector('[data-action="install"]')?.addEventListener("click", () => void install());
    body.querySelector('[data-action="install"]')?.addEventListener("click", () => void install());
    toolbar
      .querySelector('[data-action="install-extension"]')
      ?.addEventListener("click", () => void installExtension());
    body
      .querySelector('[data-action="install-extension"]')
      ?.addEventListener("click", () => void installExtension());
    for (const button of body.querySelectorAll("[data-mcp-mode]")) {
      button.addEventListener("click", () => {
        readMcpDraft();
        mcpMode = button.dataset.mcpMode;
        paintBody();
      });
    }
    for (const button of body.querySelectorAll("[data-mcp-transport]")) {
      button.addEventListener("click", () => {
        readMcpDraft();
        mcpDraft.transport = button.dataset.mcpTransport;
        paintBody();
      });
    }
    const pairEvent = (selector, target) => {
      for (const button of body.querySelectorAll(selector)) {
        button.addEventListener("click", () => {
          readMcpDraft();
          if (selector.includes("add")) target.push({ key: "", value: "" });
          else target.splice(Number(button.dataset.envRemove ?? button.dataset.headersRemove), 1);
          if (target.length === 0) target.push({ key: "", value: "" });
          paintBody();
        });
      }
    };
    pairEvent("[data-env-add]", mcpDraft.env);
    pairEvent("[data-env-remove]", mcpDraft.env);
    pairEvent("[data-headers-add]", mcpDraft.headers);
    pairEvent("[data-headers-remove]", mcpDraft.headers);
    const jsonInput = body.querySelector('[data-field="mcp-json"]');
    jsonInput?.addEventListener("input", () => {
      mcpJson = jsonInput.value;
      const error = body.querySelector('[data-role="mcp-error"]');
      if (error) error.textContent = "";
    });
    body
      .querySelector("[data-mcp-save]")
      ?.addEventListener("click", (event) => void saveServer(event.currentTarget.dataset.mcpSave));
    body.querySelector("[data-mcp-cancel]")?.addEventListener("click", () => {
      formOpen = false;
      resetMcpDraft();
      paint();
    });

    for (const toggle of body.querySelectorAll("[data-extension] [data-extension-toggle]")) {
      toggle.addEventListener("click", async () => {
        if (busy) return;
        busy = true;
        toggle.disabled = true;
        try {
          const snapshot = await api.services.harness.setEnabled(
            toggle.dataset.extensionToggle,
            toggle.getAttribute("aria-checked") !== "true",
          );
          extensions = snapshot.packages;
          liveTools = snapshot.liveTools;
          paint();
        } catch (error) {
          toggle.disabled = false;
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        } finally {
          busy = false;
        }
      });
    }
    for (const button of body.querySelectorAll("[data-extension-remove]")) {
      button.addEventListener("click", async () => {
        const id = button.dataset.extensionRemove;
        if (pendingRemove !== `ext:${id}`) {
          pendingRemove = `ext:${id}`;
          paintBody();
          return;
        }
        pendingRemove = "";
        try {
          const snapshot = await api.services.harness.remove(id);
          extensions = snapshot.packages;
          liveTools = snapshot.liveTools;
          paint();
          api.ui.toast(t("customize.extensions.removed"), "success");
        } catch (error) {
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        }
      });
    }

    for (const button of body.querySelectorAll("[data-reload]")) {
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          const id = button.dataset.reload;
          const plugin = plugins.find((entry) => entry.id === id);
          await api.services.plugins.reload(id);
          await load();
          paint();
          api.ui.toast(t("customize.reloaded", { name: plugin?.name ?? id }), "success");
        } catch (error) {
          button.disabled = false;
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        }
      });
    }
    for (const button of body.querySelectorAll("[data-fix]")) {
      button.addEventListener("click", async () => {
        if (busy) return;
        busy = true;
        button.disabled = true;
        const plugin = plugins.find((entry) => entry.id === button.dataset.fix);
        try {
          if (!plugin) return;
          let logs = pluginLogs.get(plugin.id);
          if (logs === undefined) {
            logs = await api.services.plugins.logs(plugin.id).catch(() => []);
            pluginLogs.set(plugin.id, logs);
          }
          await api.services.sessions.create();
          api.ui.closeOverlay();
          await api.services.agent.prompt(repairPrompt(plugin, logs, api.i18n.locale));
        } catch (error) {
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        } finally {
          busy = false;
          button.disabled = false;
        }
      });
    }
    for (const button of body.querySelectorAll("[data-error]")) {
      button.addEventListener("click", () => {
        const id = button.dataset.error;
        errorView = id;
        logsOpen.add(id);
        if (!pluginLogs.has(id)) {
          pluginLogs.set(id, undefined);
          void api.services.plugins
            .logs(id)
            .then((entries) => {
              pluginLogs.set(id, entries);
            })
            .catch(() => {
              pluginLogs.set(id, []);
            })
            .finally(() => {
              if (errorView === id) paintPlugins();
            });
        }
        paintPlugins();
      });
    }
    for (const button of root.querySelectorAll("[data-error-back]")) {
      button.addEventListener("click", () => {
        errorView = "";
        paintPlugins();
      });
    }
    for (const button of body.querySelectorAll("[data-logs]")) {
      button.addEventListener("click", async () => {
        const id = button.dataset.logs;
        if (logsOpen.has(id)) {
          logsOpen.delete(id);
          paintBody();
          return;
        }
        logsOpen.add(id);
        pluginLogs.set(id, undefined);
        paintBody();
        try {
          pluginLogs.set(id, await api.services.plugins.logs(id));
        } catch {
          pluginLogs.set(id, []);
        }
        if (logsOpen.has(id)) paintBody();
      });
    }
    for (const button of body.querySelectorAll("[data-logs-refresh]")) {
      button.addEventListener("click", async () => {
        const id = button.dataset.logsRefresh;
        button.disabled = true;
        try {
          pluginLogs.set(id, await api.services.plugins.logs(id));
          paintBody();
        } catch (error) {
          button.disabled = false;
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        }
      });
    }
    for (const button of body.querySelectorAll("[data-logs-clear]")) {
      button.addEventListener("click", async () => {
        const id = button.dataset.logsClear;
        try {
          await api.services.plugins.clearLogs(id);
          pluginLogs.set(id, []);
          paintBody();
        } catch (error) {
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        }
      });
    }
    // Clicking a skill name opens its SKILL.md in a dialog. Inline expansion was
    // the first attempt and read badly: a 3 000-character document pushed every
    // other row off screen, and comparing two skills meant opening one, losing
    // your place, scrolling, opening the other.
    for (const open of body.querySelectorAll("[data-skill-open]")) {
      open.addEventListener("click", () => void openSkillDocument(open.dataset.skillOpen));
    }

    for (const toggle of body.querySelectorAll("[data-toggle]")) {
      toggle.addEventListener("click", async () => {
        if (busy) return;
        busy = true;
        const plugin = plugins.find((entry) => entry.id === toggle.dataset.toggle);
        if (!plugin) {
          busy = false;
          return;
        }
        try {
          if (plugin.enabled) await api.services.plugins.disable(plugin.id);
          else await api.services.plugins.enable(plugin.id);
          await load();
          paint();
        } catch (error) {
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        } finally {
          busy = false;
        }
      });
    }
    for (const button of body.querySelectorAll("[data-config-save]")) {
      button.addEventListener("click", async () => {
        const id = button.dataset.configSave;
        const details = button.closest(".cu-config");
        const patch = {};
        for (const field of details?.querySelectorAll("[data-config-key]") ?? []) {
          const type = field.dataset.configType;
          patch[field.dataset.configKey] =
            type === "boolean" ? field.checked : type === "number" ? Number(field.value) : field.value;
        }
        button.disabled = true;
        try {
          await api.services.plugins.setSettings(id, patch);
          pluginSettings.set(id, await api.services.plugins.settings(id));
          api.ui.toast(t("customize.settingsSaved"), "success");
        } catch (error) {
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        } finally {
          button.disabled = false;
        }
      });
    }
    for (const button of body.querySelectorAll("[data-remove]")) {
      button.addEventListener("click", async () => {
        const id = button.dataset.remove;
        if (pendingRemove !== id) {
          pendingRemove = id;
          paintBody();
          return;
        }
        pendingRemove = "";
        try {
          await api.services.plugins.uninstall(id);
          await load();
          paint();
          api.ui.toast(t("customize.pluginRemoved"), "success");
        } catch (error) {
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        }
      });
    }
    for (const toggle of body.querySelectorAll("[data-skill]")) {
      toggle.addEventListener("click", async () => {
        toggle.disabled = true;
        try {
          skills = await api.services.agent.setSkillEnabled(
            toggle.dataset.skill,
            toggle.getAttribute("aria-checked") !== "true",
          );
          paint();
        } catch (error) {
          toggle.disabled = false;
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        }
      });
    }
    for (const toggle of body.querySelectorAll("[data-mcp-toggle]")) {
      toggle.addEventListener("click", async () => {
        const server = servers.find((entry) => entry.name === toggle.dataset.mcpToggle);
        if (!server) return;
        toggle.disabled = true;
        try {
          servers = await api.services.agent.saveMcpServer({
            name: server.name,
            transport: server.transport === "unknown" ? "stdio" : server.transport,
            command: server.command,
            url: server.url,
            args: (server.args ?? []).join(" "),
            description: server.description,
            // Carrying these through matters: saveMcpServer rewrites the whole
            // entry, so omitting them erased env/headers/timeout on every toggle.
            ...(server.env ? { env: server.env } : {}),
            ...(server.headers ? { headers: server.headers } : {}),
            ...(typeof server.timeout === "number" ? { timeout: server.timeout } : {}),
            enabled: !server.enabled,
          });
          paint();
        } catch (error) {
          toggle.disabled = false;
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        }
      });
    }
    for (const button of body.querySelectorAll("[data-mcp-edit]")) {
      button.addEventListener("click", () => {
        const server = servers.find((entry) => entry.name === button.dataset.mcpEdit);
        if (!server) return;
        const stdio = server.transport !== "http";
        mcpEditing = server.name;
        mcpDraft = {
          name: server.name,
          description: server.description ?? "",
          transport: stdio ? "stdio" : "http",
          commandLine: stdio
            ? [server.command, ...(server.args ?? [])].filter(Boolean).join(" ")
            : "",
          url: stdio ? "" : server.url ?? "",
          timeout: typeof server.timeout === "number" ? String(server.timeout) : "",
          env: toRows(server.env),
          headers: toRows(server.headers),
        };
        mcpMode = "form";
        formOpen = true;
        paint();
        // Bring the form into view rather than leaving the user to find it.
        body.querySelector(".mcp-form")?.scrollIntoView({ block: "nearest" });
      });
    }
    for (const button of body.querySelectorAll("[data-mcp-remove]")) {
      button.addEventListener("click", async () => {
        const name = button.dataset.mcpRemove;
        if (pendingRemove !== `mcp:${name}`) {
          pendingRemove = `mcp:${name}`;
          paintBody();
          return;
        }
        pendingRemove = "";
        try {
          servers = await api.services.agent.removeMcpServer(name);
          paint();
          api.ui.toast(t("customize.removed", { name }), "success");
        } catch (error) {
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        }
      });
    }
  };

  /**
   * Installs from a path, or from whatever is in the field.
   *
   * `picked` is what the native dialog returned. Taking it as an argument rather
   * than writing it into the DOM first means the install runs on the value the
   * user actually chose, even if the field is unmounted by the repaint.
   */
  const install = async (picked) => {
    const input = body.querySelector('[data-field="path"]');
    const value = picked?.trim() || input?.value.trim();
    if (!value) {
      input?.focus();
      return;
    }
    try {
      await api.services.plugins.install(value);
      formOpen = false;
      pluginScope = "all";
      await load();
      paint();
      api.ui.toast(t("customize.pluginInstalled"), "success");
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
    }
  };

  const readMcpDraft = () => {
    if (!formOpen || mcpMode !== "form") return;
    const value = (field) => body.querySelector(`[data-field="${field}"]`)?.value ?? "";
    mcpDraft.name = value("name");
    mcpDraft.description = value("description");
    mcpDraft.commandLine = value("commandLine");
    mcpDraft.url = value("url");
    mcpDraft.timeout = value("timeout");
    const rows = (kind) =>
      [...body.querySelectorAll(`[data-${kind}-row]`)].map((row) => {
        const index = row.dataset[`${kind}Row`];
        return {
          key: body.querySelector(`[data-${kind}-key="${index}"]`)?.value ?? "",
          value: body.querySelector(`[data-${kind}-value="${index}"]`)?.value ?? "",
        };
      });
    // Only the visible transport's rows exist in the DOM; keep the other set
    // so switching Command ↔ HTTP does not wipe rows the user already typed.
    if (body.querySelector("[data-env-row]")) mcpDraft.env = rows("env");
    if (body.querySelector("[data-headers-row]")) mcpDraft.headers = rows("headers");
  };

  /** Stored env/header maps become rows; keep one empty row to type into. */
  const toRows = (map) => {
    const rows = Object.entries(map ?? {}).map(([key, value]) => ({ key, value: String(value) }));
    return rows.length > 0 ? rows : [{ key: "", value: "" }];
  };

  const resetMcpDraft = () => {
    mcpEditing = "";
    mcpDraft = {
      name: "",
      description: "",
      transport: "stdio",
      commandLine: "",
      url: "",
      timeout: "",
      env: [{ key: "", value: "" }],
      headers: [{ key: "", value: "" }],
    };
    mcpJson = "";
    mcpMode = "form";
  };

  const saveServer = async (mode) => {
    try {
      if (mode === "json") {
        servers = await api.services.agent.saveMcpServerJson(mcpJson);
      } else {
        readMcpDraft();
        const pairs = (rows) =>
          Object.fromEntries(
            rows.map((row) => [row.key.trim(), row.value]).filter(([key]) => key),
          );
        const timeout = mcpDraft.timeout.trim() ? Number(mcpDraft.timeout) : undefined;
        servers = await api.services.agent.saveMcpServer({
          name: mcpDraft.name.trim(),
          ...(mcpEditing && mcpEditing !== mcpDraft.name.trim() ? { previousName: mcpEditing } : {}),
          transport: mcpDraft.transport,
          commandLine: mcpDraft.transport === "stdio" ? mcpDraft.commandLine : undefined,
          url: mcpDraft.transport === "http" ? mcpDraft.url.trim() : undefined,
          env: mcpDraft.transport === "stdio" ? pairs(mcpDraft.env) : undefined,
          headers: mcpDraft.transport === "http" ? pairs(mcpDraft.headers) : undefined,
          timeout: Number.isFinite(timeout) ? timeout : undefined,
          description: mcpDraft.description.trim(),
        });
      }
      formOpen = false;
      resetMcpDraft();
      paint();
      api.ui.toast(t("customize.mcpSaved"), "success");
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).replace(
        /^Error invoking remote method '[^']+': (Error: )?/,
        "",
      );
      const box = body.querySelector('[data-role="mcp-error"]');
      if (box) {
        box.textContent = message;
        box.classList.add("visible");
      } else {
        api.ui.toast(message, "error");
      }
    }
  };

  const installExtension = async () => {
    const input = body.querySelector('[data-field="extension"]');
    const value = input?.value.trim();
    if (!value) {
      input?.focus();
      return;
    }
    const button = body.querySelector('[data-action="install-extension"]');
    if (button) button.disabled = true;
    try {
      const snapshot = await api.services.harness.install(value);
      extensions = snapshot.packages;
      liveTools = snapshot.liveTools;
      formOpen = false;
      paint();
      api.ui.toast(t("customize.extensions.installed"), "success");
    } catch (error) {
      if (button) button.disabled = false;
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
    }
  };

  const paintBody = () => {
    if (active === "plugins") paintPlugins();
    else if (active === "skills") paintSkills();
    else if (active === "extensions") paintExtensions();
    else paintMcp();
  };

  /**
   * The SKILL.md of one skill, in a dialog over the page.
   *
   * A document of a few thousand characters does not belong inside a row: it
   * pushes every neighbour off screen and there is no way to compare two skills
   * without losing your place each time. A dialog keeps the list intact behind
   * it, and closed is closed.
   *
   * Built here rather than in `paint` because it is transient — nothing else
   * on the page needs to know that a skill is being read.
   */
  let skillDialog = null;

  const closeSkillDialog = () => {
    if (!skillDialog) return false;
    skillDialog.remove();
    skillDialog = null;
    return true;
  };

  /**
   * Splits a skill path so the part that matters survives a narrow window.
   *
   * A skill's identity is its last segment; truncating from the right turns
   * `…/skills/design-playful-app-icons` into `…/skills/design-playful-app-ic…`, which
   * names nothing. The directory may ellipsize, the name may not.
   */
  const parentOf = (path) => {
    const cut = path.lastIndexOf("/");
    return cut > 0 ? `${path.slice(0, cut)}/` : "";
  };
  const baseName = (path) => path.slice(path.lastIndexOf("/") + 1) || path;

  const openSkillDocument = async (baseDir) => {
    const skill = skills.find((entry) => entry.baseDir === baseDir);
    closeSkillDialog();

    const layer = document.createElement("div");
    layer.className = "cu-doc-layer";
    layer.innerHTML = `
      <div class="cu-doc" role="dialog" aria-modal="true" aria-label="${escapeHtml(skill?.name ?? baseDir)}">
        <div class="cu-doc-head">
          <div class="cu-doc-title">${escapeHtml(skill?.name ?? "")}</div>
          <button class="cu-doc-close" type="button" data-doc-close aria-label="${escapeHtml(t("customize.skills.closeDoc"))}">${ICONS.close}</button>
        </div>
        <button class="cu-doc-meta" type="button" data-doc-path title="${escapeHtml(t("customize.skills.copyPath"))}" aria-label="${escapeHtml(t("customize.skills.copyPath"))}">
          <span class="cu-doc-dir">${escapeHtml(parentOf(baseDir))}</span><span class="cu-doc-name">${escapeHtml(baseName(baseDir))}</span>
        </button>
        <div class="cu-doc-body"><div class="cu-skill-loading">${escapeHtml(t("customize.skills.loading"))}</div></div>
      </div>`;
    root.append(layer);
    skillDialog = layer;

    const bodyEl = layer.querySelector(".cu-doc-body");
    layer.querySelector("[data-doc-close]").addEventListener("click", closeSkillDialog);
    layer.querySelector("[data-doc-path]")?.addEventListener("click", async () => {
      await api.ui.clipboard.writeText(baseDir);
      api.ui.toast(t("customize.skills.copiedPath"), "success");
    });
    // Clicking the backdrop closes; clicks inside the sheet must not.
    layer.addEventListener("click", (event) => {
      if (event.target === layer) closeSkillDialog();
    });
    layer.querySelector(".cu-doc")?.focus?.();

    try {
      bodyEl.innerHTML = renderSkillMarkdown(await api.services.agent.skillFile(baseDir));
    } catch (error) {
      bodyEl.innerHTML = `<div class="cu-skill-loading">${escapeHtml(
        error instanceof Error ? error.message : String(error),
      )}</div>`;
    }
  };

  const paint = () => {
    paintHeader();
    paintBody();
  };

  /** Escape unwinds one layer at a time: error detail → confirmation → inline form. */
  const dismissLayer = () => {
    // The dialog sits above everything, so it unwinds first.
    if (closeSkillDialog()) return true;
    if (errorView) {
      errorView = "";
      paint();
      return true;
    }
    if (pendingRemove) {
      pendingRemove = "";
      paintBody();
      return true;
    }
    if (formOpen) {
      formOpen = false;
      if (active === "mcp") resetMcpDraft();
      paintBody();
      return true;
    }
    return false;
  };
  const onEscape = (event) => {
    if (event.key !== "Escape" || event.isComposing || !dismissLayer()) return;
    event.preventDefault();
    event.stopPropagation();
  };
  root.addEventListener("keydown", onEscape, true);

  void (async () => {
    await load();
    paint();
  })();
}
