import { PAGE_CSS, pageHeader, sectionHeader } from "../../shared/page.mjs";
import { DEFAULT_TERMINAL_FONT, TERMINAL_FONT_NAMES } from "../../shared/fonts.mjs";
import {
  EDITOR_CSS,
  bindProviderForm as bindProviderEditor,
  capabilityMarks,
  createProviderDraft,
  providerTile,
  renderProviderForm,
} from "../../providers/ui/editor.mjs";
import {
  IMPORT_CSS,
  bindImportPanel,
  renderImportPanel,
} from "../../providers/ui/import-panel.mjs";
import { findPreset, presetDraft } from "../../providers/presets.mjs";

const ICONS = {
  copy: '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="7" y="7" width="8" height="8" rx="1.4"/><path d="M5 12.5V5.4A1.4 1.4 0 0 1 6.4 4h7.1"/></svg>',
  check:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 10.5 3.4 3.4 7.6-8"/></svg>',
  search:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8.8" cy="8.8" r="4.6"/><path d="m12.2 12.2 3.3 3.3"/></svg>',
  bolt:
    '<svg viewBox="0 0 20 20" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 2.5 4.8 11h4.4l-.2 6.5L15.2 9h-4.4z"/></svg>',
  sliders:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M3 5h8M15 5h2M3 10h3M10 10h7M3 15h9M16 15h1"/><circle cx="13" cy="5" r="1.8"/><circle cx="8" cy="10" r="1.8"/><circle cx="14" cy="15" r="1.8"/></svg>',
  pencil:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16h3l8.4-8.4a1.8 1.8 0 0 0-2.5-2.5L4.5 13.5 4 16Z"/></svg>',
  chevron:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5.5 8 4.5 4.4L14.5 8"/></svg>',
};

const STYLE = `${PAGE_CSS}${EDITOR_CSS}${IMPORT_CSS}
[data-pw-ui="settings"] { display:flex; flex-direction:column; height:100%; min-height:0; }
[data-pw-ui="settings"] .set-grid { display:grid; grid-template-columns:184px minmax(0,1fr); gap:24px; flex:1; min-height:0; padding:18px 26px 20px; }
[data-pw-ui="settings"] .set-nav { display:flex; flex-direction:column; gap:2px; border-right:1px solid var(--color-border); padding-right:16px; }
[data-pw-ui="settings"] .set-nav button { display:flex; align-items:center; gap:8px; border:0; background:transparent; color:var(--color-text-muted); font:12px/1 var(--font-ui); padding:8px 10px; border-radius:6px; text-align:left; cursor:pointer; }
[data-pw-ui="settings"] .set-nav button:hover { color:var(--color-text); background:color-mix(in srgb, var(--color-selection) 60%, transparent); }
[data-pw-ui="settings"] .set-nav button.active { background:var(--color-selection); color:var(--color-text); box-shadow:inset 2px 0 0 var(--color-accent); }
[data-pw-ui="settings"] .set-content { min-height:0; overflow-y:auto; overflow-x:hidden; padding:0 4px 8px 0; }
[data-pw-ui="settings"] .set-label { font:600 10.5px var(--font-ui); letter-spacing:.09em; text-transform:uppercase; color:var(--color-text-dim); }
[data-pw-ui="settings"] .set-block { margin-bottom:20px; }
[data-pw-ui="settings"] .set-block > .set-label { margin-bottom:8px; }
[data-pw-ui="settings"] .set-block-head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:8px; }
[data-pw-ui="settings"] .set-block-head .set-label { margin-bottom:0; }
/* Drift notice: an observation, not an alarm. Muted panel, one accent action. */
[data-pw-ui="settings"] .model-drift { display:flex; align-items:center; gap:8px; padding:7px 10px; border:1px solid var(--color-border); border-radius:6px; background:var(--color-panel); }
[data-pw-ui="settings"] .model-drift-text { flex:1; min-width:0; font-size:11.5px; color:var(--color-text-muted); }
[data-pw-ui="settings"] .model-drift .pe-btn { flex:none; }
[data-pw-ui="settings"] .set-inline-btn { padding:3px 8px; border:1px solid var(--color-border); border-radius:5px; background:transparent; color:var(--color-text-muted); font:10.5px var(--font-ui); cursor:pointer; }
[data-pw-ui="settings"] .set-inline-btn:hover { border-color:var(--color-border-strong); color:var(--color-text); background:var(--color-selection); }
[data-pw-ui="settings"] .set-desc { font-size:11px; line-height:1.6; color:var(--color-text-muted); margin:0 0 9px; }
[data-pw-ui="settings"] .set-rows { display:flex; flex-direction:column; border:1px solid var(--color-border); border-radius:8px; overflow:hidden; margin:0; background:var(--color-code-bg); }
[data-pw-ui="settings"] .set-row { display:grid; grid-template-columns:118px minmax(0,1fr) auto; align-items:center; gap:10px; padding:8px 11px; border-bottom:1px solid var(--color-border); font-size:11.5px; }
[data-pw-ui="settings"] .set-row:last-child { border-bottom:0; }
[data-pw-ui="settings"] .set-row dt { color:var(--color-text-dim); }
[data-pw-ui="settings"] .set-row dd { margin:0; color:var(--color-text); font-family:var(--font-mono); font-size:10.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="settings"] .set-row .set-actions { display:flex; gap:4px; }
[data-pw-ui="settings"] .set-copy { border:1px solid transparent; background:transparent; color:var(--color-text-dim); width:22px; height:22px; display:grid; place-items:center; border-radius:4px; cursor:pointer; }
[data-pw-ui="settings"] .set-copy:hover { border-color:var(--color-border); color:var(--color-text); background:var(--color-selection); }
[data-pw-ui="settings"] .set-status { display:inline-flex; align-items:center; gap:6px; font-family:var(--font-ui); }
[data-pw-ui="settings"] .set-version { font-family:var(--font-mono); font-size:10px; color:var(--color-text-dim); max-width:280px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="settings"] .set-dot { width:6px; height:6px; border-radius:50%; background:var(--color-success); flex:none; }
[data-pw-ui="settings"] .set-dot.off { background:var(--color-danger); }
[data-pw-ui="settings"] .theme-tones { display:flex; gap:2px; padding:2px; border:1px solid var(--color-border); border-radius:8px; background:var(--color-code-bg); }
[data-pw-ui="settings"] .theme-heading { text-transform:none; letter-spacing:.02em; }
[data-pw-ui="settings"] .theme-tone { border:0; background:transparent; color:var(--color-text-muted); font:10.5px var(--font-ui); padding:4px 10px; border-radius:6px; cursor:pointer; }
[data-pw-ui="settings"] .theme-tone:hover { color:var(--color-text); }
[data-pw-ui="settings"] .theme-tone.active { background:var(--color-panel-raised); color:var(--color-text); box-shadow:0 1px 2px var(--color-shadow); }
[data-pw-ui="settings"] .theme-search { display:flex; align-items:center; gap:7px; border:1px solid var(--color-border); border-radius:6px; padding:5px 9px; margin-bottom:9px; color:var(--color-text-dim); }
[data-pw-ui="settings"] .theme-search:focus-within { border-color:var(--color-accent); }
[data-pw-ui="settings"] .theme-search input { flex:1; border:0; outline:none; background:transparent; color:var(--color-text); font:11.5px var(--font-ui); }
[data-pw-ui="settings"] .theme-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(158px,1fr)); gap:10px; }
[data-pw-ui="settings"] .theme-scroll { max-height:min(40vh,360px); overflow:auto; padding:2px 6px 2px 2px; scrollbar-width:thin; }
[data-pw-ui="settings"] .theme-scroll::-webkit-scrollbar { width:8px; }
[data-pw-ui="settings"] .theme-scroll::-webkit-scrollbar-thumb { border:2px solid transparent; border-radius:4px; background:var(--color-border-strong); background-clip:content-box; }
[data-pw-ui="settings"] .theme-scroll::-webkit-scrollbar-track { background:transparent; }
[data-pw-ui="settings"] .theme-card { text-align:left; border:1px solid var(--color-border); background:var(--color-code-bg); color:var(--color-text); border-radius:10px; padding:8px; cursor:pointer; content-visibility:auto; contain-intrinsic-size:auto 108px; }
[data-pw-ui="settings"] .theme-card:hover { border-color:var(--color-border-strong); }
[data-pw-ui="settings"] .theme-card.active { border-color:var(--color-accent); box-shadow:0 0 0 1px var(--color-accent) inset; }
[data-pw-ui="settings"] .theme-preview { display:flex; flex-direction:column; justify-content:space-between; gap:10px; height:58px; border-radius:6px; padding:9px; }
[data-pw-ui="settings"] .theme-preview-bar { width:46px; height:3px; border-radius:2px; opacity:.9; }
[data-pw-ui="settings"] .theme-preview-dots { display:flex; gap:5px; }
[data-pw-ui="settings"] .theme-preview-dots i { width:8px; height:8px; border-radius:50%; }
[data-pw-ui="settings"] .theme-caption { display:flex; align-items:center; justify-content:space-between; gap:6px; margin-top:7px; }
[data-pw-ui="settings"] .theme-name-text { font-size:11.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="settings"] .theme-source { font:9px var(--font-mono); color:var(--color-text-dim); text-transform:uppercase; letter-spacing:.06em; }
[data-pw-ui="settings"] .theme-check { display:inline-flex; flex:none; color:var(--color-accent); }
[data-pw-ui="settings"] .theme-more { margin-top:10px; }
[data-pw-ui="settings"] .theme-live-name { font:10.5px var(--font-mono); color:var(--color-text-muted); }
[data-pw-ui="settings"] .theme-live { display:grid; grid-template-columns:30px 120px minmax(0,1fr); grid-template-rows:minmax(0,1fr) 20px; width:100%; max-width:720px; height:138px; border:1px solid var(--color-border); border-radius:10px; overflow:hidden; }
[data-pw-ui="settings"] .theme-live-rail { display:flex; flex-direction:column; align-items:center; gap:8px; padding-top:10px; border-right:1px solid var(--color-border); }
[data-pw-ui="settings"] .theme-live-rail i { width:9px; height:9px; border-radius:3px; opacity:.75; }
[data-pw-ui="settings"] .theme-live-side { display:flex; flex-direction:column; gap:7px; padding:10px 9px; border-right:1px solid var(--color-border); }
[data-pw-ui="settings"] .theme-live-side span { display:block; height:7px; border-radius:3px; }
[data-pw-ui="settings"] .theme-live-main { display:flex; flex-direction:column; gap:7px; padding:10px 11px; }
[data-pw-ui="settings"] .theme-live-meta { font:9px var(--font-mono); letter-spacing:.04em; }
[data-pw-ui="settings"] .theme-live-bubble { align-self:flex-end; width:56%; max-width:200px; height:15px; border-radius:6px; border:1px solid transparent; }
[data-pw-ui="settings"] .theme-live-answer { display:flex; align-items:flex-start; gap:6px; }
[data-pw-ui="settings"] .theme-live-answer i { flex:none; width:6px; height:6px; border-radius:50%; margin-top:2px; }
[data-pw-ui="settings"] .theme-live-answer span { flex:1; display:flex; flex-direction:column; gap:5px; min-width:0; }
[data-pw-ui="settings"] .theme-live-answer b { display:block; height:6px; border-radius:3px; }
[data-pw-ui="settings"] .theme-live-answer b:first-child { width:82%; }
[data-pw-ui="settings"] .theme-live-answer b:last-child { width:58%; }
[data-pw-ui="settings"] .theme-live-tool { display:flex; align-items:center; gap:5px; width:72%; max-width:250px; height:18px; padding:0 6px; border:1px solid transparent; border-radius:5px; }
[data-pw-ui="settings"] .theme-live-tool i { flex:none; width:5px; height:5px; border-radius:50%; }
[data-pw-ui="settings"] .theme-live-tool b { flex:1; height:5px; border-radius:3px; }
[data-pw-ui="settings"] .theme-live-status { grid-column:1/-1; display:flex; align-items:center; gap:6px; padding:0 8px; border-top:1px solid var(--color-border); font:9px var(--font-mono); }
[data-pw-ui="settings"] .theme-live-status i { flex:none; width:5px; height:5px; border-radius:50%; }
[data-pw-ui="settings"] .theme-live-status span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="settings"] .theme-live-status b { margin-left:auto; flex:none; width:42px; height:4px; border-radius:3px; }
[data-pw-ui="settings"] .font-actions { display:flex; gap:6px; }
[data-pw-ui="settings"] .font-input { width:100%; box-sizing:border-box; border:1px solid var(--color-border); border-radius:6px; background:var(--color-code-bg); color:var(--color-text); font:12px var(--font-ui); padding:6px 9px; outline:none; }
[data-pw-ui="settings"] .font-input:focus { border-color:var(--color-accent); }
[data-pw-ui="settings"] .font-combo { position:relative; }
[data-pw-ui="settings"] .font-combo .font-input { padding-right:30px; }
[data-pw-ui="settings"] .font-combo-toggle { position:absolute; top:50%; right:5px; display:grid; place-items:center; width:22px; height:22px; margin-top:-11px; border:0; border-radius:5px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
[data-pw-ui="settings"] .font-combo-toggle:hover { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="settings"] .font-menu { position:absolute; z-index:40; top:calc(100% + 4px); right:0; left:0; max-height:238px; overflow:auto; padding:4px; border:1px solid var(--color-border-strong); border-radius:8px; background:var(--color-panel); box-shadow:0 16px 44px var(--color-shadow); scrollbar-width:thin; }
[data-pw-ui="settings"] .font-option { display:block; width:100%; padding:5px 8px; border:0; border-radius:5px; background:transparent; color:var(--color-text); font:12px var(--font-ui); text-align:left; cursor:pointer; }
[data-pw-ui="settings"] .font-option.active { background:var(--color-selection); color:var(--color-accent); }
[data-pw-ui="settings"] .font-menu-empty { padding:8px; font:11.5px var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="settings"] .font-preview { margin-top:8px; padding:10px 12px; border:1px dashed var(--color-border); border-radius:8px; font-size:15px; color:var(--color-text); }
[data-pw-ui="settings"] .model-current { display:flex; align-items:center; gap:12px; border:1px solid var(--color-border); border-radius:8px; background:var(--color-code-bg); padding:10px 12px; }
[data-pw-ui="settings"] .set-page-narrow { max-width:860px; }
[data-pw-ui="settings"] .set-page-wide { max-width:none; }
[data-pw-ui="settings"] .set-models { display:grid; grid-template-columns:minmax(0,1fr); gap:18px; align-items:start; }
[data-pw-ui="settings"] .set-models-main { min-width:0; }
[data-pw-ui="settings"] .set-models.editing { grid-template-columns:minmax(0,1fr) 348px; }
[data-pw-ui="settings"] .set-models-editor { position:sticky; top:0; min-width:0; max-height:calc(100vh - 190px); overflow:auto; }
[data-pw-ui="settings"] .set-models-editor .pe-form { margin:0; }
[data-pw-ui="settings"] .set-models-head { display:flex; align-items:flex-start; gap:12px; }
[data-pw-ui="settings"] .set-models-head-main { flex:1; min-width:0; }
[data-pw-ui="settings"] .model-current .model-main { flex:1; min-width:0; }
[data-pw-ui="settings"] .model-current .model-name { font-size:13px; }
[data-pw-ui="settings"] .model-toolbar { display:flex; align-items:center; gap:6px; }
[data-pw-ui="settings"] .model-search { display:flex; align-items:center; gap:7px; border:1px solid var(--color-border); border-radius:6px; padding:5px 9px; margin-bottom:8px; color:var(--color-text-dim); }
[data-pw-ui="settings"] .model-search:focus-within { border-color:var(--color-accent); }
[data-pw-ui="settings"] .model-search input { flex:1; min-width:0; border:0; outline:none; background:transparent; color:var(--color-text); font:11.5px var(--font-ui); }
[data-pw-ui="settings"] .model-search-count { font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="settings"] .model-group { border:1px solid var(--color-border); border-radius:8px; margin-bottom:6px; background:var(--color-code-bg); overflow:hidden; }
[data-pw-ui="settings"] .model-group > summary { display:flex; align-items:center; gap:7px; padding:8px 10px; list-style:none; cursor:pointer; }
[data-pw-ui="settings"] .model-group > summary::-webkit-details-marker { display:none; }
[data-pw-ui="settings"] .model-group > summary::before { content:""; width:5px; height:5px; flex:none; border-right:1.5px solid var(--color-text-dim); border-bottom:1.5px solid var(--color-text-dim); transform:rotate(-45deg); transition:transform .14s ease; }
[data-pw-ui="settings"] .model-group[open] > summary::before { transform:rotate(45deg); }
[data-pw-ui="settings"] .model-group > summary:hover { background:color-mix(in srgb, var(--color-selection) 55%, transparent); }
[data-pw-ui="settings"] .model-group[open] > summary { border-bottom:1px solid var(--color-border); }
[data-pw-ui="settings"] .model-group-name { font:600 12px var(--font-ui); color:var(--color-text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="settings"] .model-group-icon { display:inline-flex; width:18px; height:18px; flex:none; align-items:center; justify-content:center; border:1px solid var(--color-border); border-radius:4px; color:var(--color-text-muted); }
[data-pw-ui="settings"] .model-group-edit { display:grid; place-items:center; width:20px; height:20px; flex:none; border:1px solid transparent; border-radius:4px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
[data-pw-ui="settings"] .model-group-edit:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="settings"] .model-group-count { margin-left:auto; font:10px var(--font-mono); color:var(--color-text-dim); white-space:nowrap; }
[data-pw-ui="settings"] .model-group-body { padding:6px 8px 8px; }
[data-pw-ui="settings"] .model-group-meta { display:flex; flex-wrap:wrap; gap:4px 12px; padding:2px 4px 7px; font:10.5px/1.5 var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="settings"] .model-group-meta .warn { color:var(--color-warning); }
[data-pw-ui="settings"] .model-group-meta .gateway-key-open { align-self:center; padding:0 6px; font-size:10px; }
[data-pw-ui="settings"] .gateway-key { display:flex; align-items:center; gap:6px; padding:2px 4px 4px; }
[data-pw-ui="settings"] .gateway-key-label { display:flex; align-items:center; gap:6px; flex:1; min-width:0; font-size:10.5px; color:var(--color-text-dim); }
[data-pw-ui="settings"] .gateway-key-input { flex:1; min-width:0; border:1px solid var(--color-border); border-radius:6px; background:var(--color-code-bg); color:var(--color-text); font:10.5px var(--font-mono); padding:4px 7px; outline:none; }
[data-pw-ui="settings"] .gateway-key-input:focus { border-color:var(--color-accent); }
[data-pw-ui="settings"] .gateway-key-note { padding:0 4px 6px; font-size:10px; line-height:1.5; color:var(--color-text-dim); }
[data-pw-ui="settings"] .model-row { display:flex; align-items:center; gap:10px; border:0; background:transparent; border-radius:5px; padding:6px 8px; color:var(--color-text); font:12px var(--font-ui); cursor:pointer; text-align:left; width:100%; }
[data-pw-ui="settings"] .model-row:hover { background:color-mix(in srgb, var(--color-selection) 70%, transparent); }
[data-pw-ui="settings"] .model-row.active { background:var(--color-accent-soft); box-shadow:inset 2px 0 0 var(--color-accent); }
[data-pw-ui="settings"] .model-ctx { flex:none; margin-left:auto; font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="settings"] .model-row .pui-tag { flex:none; }
[data-pw-ui="settings"] .model-item { display:flex; align-items:center; gap:2px; }
[data-pw-ui="settings"] .model-item .model-row { flex:1; min-width:0; }
[data-pw-ui="settings"] .model-edit { flex:none; display:grid; place-items:center; width:24px; height:24px; border:1px solid transparent; border-radius:5px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
[data-pw-ui="settings"] .model-edit:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="settings"] .pe-limit-row.pe-limit-focus { border-radius:5px; background:var(--color-accent-soft); box-shadow:inset 0 0 0 1px var(--color-accent); }
[data-pw-ui="settings"] .model-group-empty { padding:6px 8px 8px; font:11px var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="settings"] .model-group-actions { display:flex; justify-content:flex-end; gap:5px; padding:2px 2px 6px; }
[data-pw-ui="settings"] .model-group-actions .set-warn-note { margin-right:auto; align-self:center; font:10px var(--font-ui); color:var(--color-warning); }
[data-pw-ui="settings"] .set-inline-btn.confirm { border-color:var(--color-warning); color:var(--color-warning); }
[data-pw-ui="settings"] .set-inline-btn.danger:hover, [data-pw-ui="settings"] .set-inline-btn.danger.confirm { border-color:var(--color-danger); color:var(--color-danger); }
[data-pw-ui="settings"] .model-form { display:flex; flex-direction:column; gap:7px; margin:6px 0 8px; padding:10px; border:1px solid var(--color-border); border-radius:7px; background:var(--color-panel); }
[data-pw-ui="settings"] .model-form-head { font:600 11.5px var(--font-ui); color:var(--color-text); }
[data-pw-ui="settings"] .model-form-grid { display:grid; grid-template-columns:1fr 1fr; gap:7px; }
[data-pw-ui="settings"] .model-form label { display:flex; flex-direction:column; gap:3px; font:600 10.5px var(--font-ui); letter-spacing:.07em; text-transform:uppercase; color:var(--color-text-dim); }
[data-pw-ui="settings"] .model-input { width:100%; box-sizing:border-box; padding:6px 8px; border:1px solid var(--color-border); border-radius:5px; background:var(--color-code-bg); color:var(--color-text); font:11.5px var(--font-ui); outline:none; }
[data-pw-ui="settings"] .model-input.mono { font-family:var(--font-mono); font-size:10.5px; }
[data-pw-ui="settings"] .model-input:focus { border-color:var(--color-accent); }
[data-pw-ui="settings"] .model-input[readonly] { opacity:.62; }
[data-pw-ui="settings"] .model-form-hint { font:10.5px var(--font-ui); letter-spacing:0; text-transform:none; color:var(--color-text-dim); }
[data-pw-ui="settings"] .model-form-error { font:10.5px var(--font-ui); color:var(--color-danger); }
[data-pw-ui="settings"] .model-form-actions { display:flex; justify-content:flex-end; gap:6px; }
[data-pw-ui="settings"] .pe-form { max-width:760px; }
[data-pw-ui="settings"] .model-main { flex:1; min-width:0; }
[data-pw-ui="settings"] .model-name { display:flex; align-items:center; gap:5px; font-weight:600; }
[data-pw-ui="settings"] .model-id { font:10px var(--font-mono); color:var(--color-text-dim); margin-top:3px; }
[data-pw-ui="settings"] .pui-tag { font:600 9px var(--font-ui); letter-spacing:.07em; text-transform:uppercase; color:var(--color-accent); border:1px solid color-mix(in srgb, var(--color-accent) 45%, var(--color-border)); border-radius:4px; padding:2px 5px; }
[data-pw-ui="settings"] .plugin-list { display:flex; flex-direction:column; gap:6px; }
[data-pw-ui="settings"] .plugin-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:10px; border:1px solid var(--color-border); border-radius:8px; padding:6px 11px; background:var(--color-code-bg); }
[data-pw-ui="settings"] .plugin-row.disabled { opacity:.62; }
[data-pw-ui="settings"] .plugin-head { display:flex; align-items:center; gap:7px; }
[data-pw-ui="settings"] .plugin-name { font:600 12px var(--font-ui); color:var(--color-text); }
[data-pw-ui="settings"] .plugin-tag { font:9px var(--font-mono); color:var(--color-text-dim); border:1px solid var(--color-border); border-radius:4px; padding:1px 4px; text-transform:uppercase; letter-spacing:.05em; }
[data-pw-ui="settings"] .plugin-meta { margin-top:4px; font:10px var(--font-mono); color:var(--color-text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="settings"] .plugin-contrib { margin-top:3px; font-size:10.5px; color:var(--color-text-muted); }
[data-pw-ui="settings"] .plugin-side { display:flex; flex-direction:column; align-items:flex-end; gap:6px; }
[data-pw-ui="settings"] .set-switch { width:30px; height:17px; border-radius:999px; border:1px solid var(--color-border-strong); background:var(--color-panel); position:relative; cursor:pointer; padding:0; }
[data-pw-ui="settings"] .set-switch span { position:absolute; top:2px; left:2px; width:11px; height:11px; border-radius:50%; background:var(--color-text-dim); transition:transform .14s ease, background .14s ease; }
[data-pw-ui="settings"] .set-switch[aria-checked="true"] { background:color-mix(in srgb, var(--color-accent) 30%, var(--color-panel)); border-color:var(--color-accent); }
[data-pw-ui="settings"] .set-switch[aria-checked="true"] span { transform:translateX(13px); background:var(--color-accent); }
[data-pw-ui="settings"] .plugin-remove { border:0; background:transparent; color:var(--color-text-dim); font:10px var(--font-ui); cursor:pointer; padding:1px 3px; border-radius:3px; }
[data-pw-ui="settings"] .plugin-remove:hover, [data-pw-ui="settings"] .plugin-remove.confirm { color:var(--color-danger); background:color-mix(in srgb, var(--color-danger) 12%, transparent); }
[data-pw-ui="settings"] .install-row { display:flex; gap:6px; margin-top:10px; }
[data-pw-ui="settings"] .install-row input { flex:1; min-width:0; border:1px solid var(--color-border); border-radius:6px; background:var(--color-code-bg); color:var(--color-text); font:11px var(--font-mono); padding:6px 9px; outline:none; }
[data-pw-ui="settings"] .install-row input:focus { border-color:var(--color-accent); }
[data-pw-ui="settings"] .set-btn { display:inline-flex; align-items:center; gap:5px; border:1px solid var(--color-border-strong); background:var(--color-panel-raised); color:var(--color-text); font:600 11px var(--font-ui); padding:5px 10px; border-radius:6px; cursor:pointer; white-space:nowrap; }
[data-pw-ui="settings"] .set-btn:hover:not(:disabled) { border-color:var(--color-accent); color:var(--color-accent); }
[data-pw-ui="settings"] .set-btn:disabled { opacity:.5; cursor:default; }
[data-pw-ui="settings"] .chip-wrap { display:flex; flex-wrap:wrap; gap:5px; }
[data-pw-ui="settings"] .set-chip { font:10.5px var(--font-mono); color:var(--color-text-muted); border:1px solid var(--color-border); background:var(--color-code-bg); border-radius:5px; padding:3px 7px; }
/* Two facts, two encodings, so a chip can carry both without ambiguity:
   chosen = filled + check, fastest = bolt on the number. */
[data-pw-ui="settings"] .set-chip.chosen { color:var(--color-accent); border-color:var(--color-accent); }
[data-pw-ui="settings"] .set-chip.chosen .set-chip-ms { color:var(--color-accent); opacity:.75; }
[data-pw-ui="settings"] .set-chip-mark { display:inline-flex; align-items:center; margin-right:4px; }
[data-pw-ui="settings"] .set-chip-mark:empty { display:none; }
/* Switching the slot to inline-flex moves its baseline from the text baseline
   to the box bottom, which drops the number below the label. The vertical-align
   on the slot is what puts it back on the label's baseline; the gap then only
   has to separate the bolt from the digits. */
[data-pw-ui="settings"] .set-chip.fastest .set-chip-ms { display:inline-flex; align-items:center; gap:3px; vertical-align:baseline; color:var(--color-accent); }
[data-pw-ui="settings"] .set-chip.fastest .set-chip-ms svg { position:relative; top:0.5px; }
[data-pw-ui="settings"] .mcp-row { border:1px solid var(--color-border); border-radius:7px; padding:8px 10px; margin-bottom:5px; background:var(--color-code-bg); }
[data-pw-ui="settings"] .mcp-head { display:flex; align-items:center; gap:7px; }
[data-pw-ui="settings"] .mcp-name { font:600 11.5px var(--font-mono); color:var(--color-text); flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="settings"] .mcp-desc { margin-top:3px; font-size:10.5px; color:var(--color-text-dim); }
[data-pw-ui="settings"] .mcp-meta { margin-top:4px; font:10.5px var(--font-mono); color:var(--color-text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="settings"] .mcp-side { display:flex; align-items:center; gap:6px; }
[data-pw-ui="settings"] .cap-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:10px; align-items:center; border:1px solid var(--color-border); border-radius:7px; padding:8px 10px; margin-bottom:5px; background:var(--color-code-bg); }
[data-pw-ui="settings"] .cap-row.off { opacity:.62; }
[data-pw-ui="settings"] .cap-name { font:600 11.5px var(--font-ui); color:var(--color-text); display:flex; align-items:center; gap:6px; }
[data-pw-ui="settings"] .cap-desc { margin-top:3px; font-size:10.5px; line-height:1.5; color:var(--color-text-dim); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
[data-pw-ui="settings"] .cap-path { margin-top:3px; font:10.5px var(--font-mono); color:var(--color-text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="settings"] .mcp-form { border:1px solid var(--color-border); border-radius:8px; padding:10px; margin-top:8px; background:var(--color-code-bg); display:flex; flex-direction:column; gap:7px; }
[data-pw-ui="settings"] .mcp-form-grid { display:grid; grid-template-columns:1fr 1fr; gap:7px; }
[data-pw-ui="settings"] .mcp-input { width:100%; box-sizing:border-box; border:1px solid var(--color-border); border-radius:6px; background:var(--color-panel); color:var(--color-text); font:11px var(--font-mono); padding:6px 8px; outline:none; }
[data-pw-ui="settings"] .mcp-input:focus { border-color:var(--color-accent); }
[data-pw-ui="settings"] .mcp-form-actions { display:flex; gap:6px; justify-content:flex-end; }
[data-pw-ui="settings"] .set-empty { border:1px dashed var(--color-border); border-radius:7px; padding:14px; text-align:center; color:var(--color-text-dim); font-size:11px; }
[data-pw-ui="settings"] .set-note { font-size:10.5px; line-height:1.6; color:var(--color-text-dim); margin-top:7px; }
[data-pw-ui="settings"] .shortcut-filter { display:flex; align-items:center; gap:7px; border:1px solid var(--color-border); border-radius:6px; padding:5px 9px; margin-bottom:9px; color:var(--color-text-dim); }
[data-pw-ui="settings"] .shortcut-filter:focus-within { border-color:var(--color-accent); }
[data-pw-ui="settings"] .shortcut-filter input { flex:1; border:0; outline:none; background:transparent; color:var(--color-text); font:11.5px var(--font-ui); }
[data-pw-ui="settings"] .shortcut-table { display:flex; flex-direction:column; border:1px solid var(--color-border); border-radius:8px; overflow:hidden; }
[data-pw-ui="settings"] .shortcut-row { display:grid; grid-template-columns:minmax(0,1fr) 88px 170px 92px; align-items:center; gap:10px; padding:7px 10px; border-bottom:1px solid var(--color-border); }
[data-pw-ui="settings"] .shortcut-row:last-child { border-bottom:0; }
[data-pw-ui="settings"] .shortcut-title { font-size:11.5px; color:var(--color-text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="settings"] .shortcut-key { justify-self:end; font:10.5px var(--font-mono); color:var(--color-text-muted); border:1px solid var(--color-border); border-radius:4px; padding:2px 5px; }
[data-pw-ui="settings"] .shortcut-key.empty { border-color:transparent; color:var(--color-text-dim); font-family:var(--font-ui); padding-right:0; }
[data-pw-ui="settings"] .shortcut-plugin { font:10.5px var(--font-mono); color:var(--color-text-dim); text-align:right; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="settings"] .shortcut-actions { display:flex; gap:2px; justify-content:flex-end; }
[data-pw-ui="settings"] .shortcut-action { min-width:34px; text-align:center; border:1px solid transparent; background:transparent; color:var(--color-text-muted); font:10px var(--font-ui); padding:2px 6px; border-radius:4px; cursor:pointer; }
[data-pw-ui="settings"] .shortcut-action:hover { border-color:var(--color-border); color:var(--color-text); background:var(--color-selection); }
[data-pw-ui="settings"] .shortcut-key.recording { border-color:var(--color-accent); color:var(--color-accent); animation:pulse 1.1s ease-in-out infinite; }
@keyframes pulse { 50% { opacity:.45; } }
[data-pw-ui="settings"] .about-author { display:flex; align-items:center; gap:12px; padding:1px 0 16px; }
[data-pw-ui="settings"] .about-avatar { width:52px; height:52px; border-radius:12px; object-fit:cover; display:block; background:var(--color-code-bg); border:1px solid var(--color-border); }
:root[data-appearance="dark"] [data-pw-ui="settings"] .about-avatar { filter:invert(1); }
[data-pw-ui="settings"] .about-sign { display:flex; flex-direction:column; gap:3px; }
[data-pw-ui="settings"] .about-name { font:600 12.5px var(--font-ui); color:var(--color-text); }
[data-pw-ui="settings"] .about-role { font:10.5px var(--font-ui); color:var(--color-text-dim); letter-spacing:.04em; text-transform:uppercase; }
[data-pw-ui="settings"] .about-actions { display:flex; gap:7px; margin-top:12px; }
[data-pw-ui="settings"] .set-field { display:flex; align-items:center; gap:12px; padding:6px 0; }
[data-pw-ui="settings"] .set-field-label { width:96px; flex:none; font-size:11.5px; color:var(--color-text-dim); }
[data-pw-ui="settings"] .size-opts { display:flex; gap:3px; }
[data-pw-ui="settings"] .size-opt { min-width:30px; border:1px solid var(--color-border); background:transparent; color:var(--color-text-muted); font:10.5px var(--font-mono); padding:3px 0; border-radius:5px; cursor:pointer; }
[data-pw-ui="settings"] .size-opt:hover { border-color:var(--color-border-strong); color:var(--color-text); }
[data-pw-ui="settings"] .size-opt.active { border-color:var(--color-accent); color:var(--color-accent); background:var(--color-accent-soft); }
[data-pw-ui="settings"] .set-select { border:1px solid var(--color-border); border-radius:6px; background:var(--color-code-bg); color:var(--color-text); font:11px var(--font-ui); padding:5px 8px; outline:none; }
[data-pw-ui="settings"] .set-select:focus { border-color:var(--color-accent); }
[data-pw-ui="settings"] .set-input { width:100%; border:1px solid var(--color-border); border-radius:6px; background:var(--color-code-bg); color:var(--color-text); font:11px var(--font-mono); padding:5px 8px; outline:none; }
[data-pw-ui="settings"] .set-input:focus { border-color:var(--color-accent); }
[data-pw-ui="settings"] .set-input::placeholder { color:var(--color-text-dim); }
/* display:flex on .set-field outranks the UA [hidden] rule, so the attribute
   alone leaves a hidden row visible. */
[data-pw-ui="settings"] .set-field[hidden] { display:none; }
[data-pw-ui="settings"] .set-chips { display:flex; flex-wrap:wrap; gap:5px; margin-top:6px; }
[data-pw-ui="settings"] .set-chip { cursor:pointer; }
[data-pw-ui="settings"] .set-chip:hover { color:var(--color-text); border-color:var(--color-accent); }
/* The number sits inside the chip so the choice and its latency are one target. */
[data-pw-ui="settings"] .set-chip-ms { margin-left:5px; color:var(--color-text-dim); font-size:9.5px; }

[data-pw-ui="settings"] .set-chip.failed { opacity:.55; }
[data-pw-ui="settings"] .set-field-inline { align-items:center; gap:8px; margin-top:8px; }
[data-pw-ui="settings"] .set-action { border:1px solid var(--color-border); border-radius:6px; background:var(--color-code-bg); color:var(--color-text); font:11px var(--font-ui); padding:4px 10px; cursor:pointer; }
[data-pw-ui="settings"] .set-action:hover:not(:disabled) { border-color:var(--color-accent); color:var(--color-accent); }
[data-pw-ui="settings"] .diag-bar { display:flex; align-items:center; gap:6px; margin-bottom:6px; }
[data-pw-ui="settings"] .diag-count { flex:1; font:var(--panel-subtab-weight) var(--panel-subtab-size) var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="settings"] .diag-privacy { margin:0 0 8px; font:11px/1.5 var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="settings"] .diag-list { display:flex; flex-direction:column; gap:2px; max-height:52vh; overflow:auto; }
[data-pw-ui="settings"] .diag-row { border:1px solid var(--color-border); border-radius:5px; padding:5px 7px; background:var(--color-code-bg); }
[data-pw-ui="settings"] .diag-row[data-level="error"] { border-color:color-mix(in srgb, var(--color-danger, #e5534b) 40%, var(--color-border)); }
[data-pw-ui="settings"] .diag-line { display:flex; align-items:baseline; gap:6px; min-width:0; }
[data-pw-ui="settings"] .diag-level { flex:none; font:600 9.5px var(--font-ui); text-transform:uppercase; letter-spacing:.06em; color:var(--color-text-dim); }
[data-pw-ui="settings"] .diag-row[data-level="error"] .diag-level { color:var(--color-danger, #e5534b); }
[data-pw-ui="settings"] .diag-source { flex:none; font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="settings"] .diag-msg { flex:1; min-width:0; font:11.5px/1.45 var(--font-ui); overflow-wrap:anywhere; }
[data-pw-ui="settings"] .diag-time { flex:none; font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="settings"] .diag-context { margin-top:2px; font:10px var(--font-mono); color:var(--color-text-dim); overflow-wrap:anywhere; }
[data-pw-ui="settings"] .diag-detail { margin-top:3px; }
[data-pw-ui="settings"] .diag-detail summary { cursor:pointer; font:10px var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="settings"] .diag-pre { margin:4px 0 0; padding:6px; border-radius:4px; background:var(--color-bg, #1a1a1a); font:var(--panel-code-size)/1.5 var(--font-mono); white-space:pre-wrap; overflow-wrap:anywhere; max-height:240px; overflow:auto; }

[data-pw-ui="settings"] .set-action:disabled { opacity:.6; cursor:default; }
[data-pw-ui="settings"] .set-field .font-combo { width:240px; }
`;

/**
 * Model-list probe state, deliberately module level.
 *
 * The unit is one app run. `PluginMount` calls `mount()` again every time the
 * settings overlay opens, but `import()` resolves to the same module instance
 * (the URL is fixed), so anything declared here survives close-and-reopen and is
 * gone when the app restarts. Keeping it inside `mount()` — as the old
 * interval-based version did — reset it on every visit, which is why that version
 * probed on nearly every open.
 *
 * `drift` survives for the same reason: returning to settings still shows what
 * was found, instead of the notice appearing only on the visit that discovered it.
 */
const modelProbe = {
  /** "idle" | "running" | "done" */
  state: "idle",
  drift: [],
  /**
   * How many probes actually started this run.
   *
   * `state` alone cannot prove the guard works: a probe that throws still ends in
   * "done", so a version that re-probed on every visit and always failed would
   * look identical. Counting is the only thing that distinguishes the two.
   */
  probes: 0,
};

const SECTIONS = [
  ["general", "settings.nav.general"],
  ["network", "settings.nav.network"],
  ["appearance", "settings.nav.appearance"],
  ["models", "settings.nav.models"],
  ["tools", "settings.nav.tools"],
  ["runtime", "settings.nav.runtime"],
  ["diagnostics", "settings.nav.diagnostics"],
  ["shortcuts", "settings.nav.shortcuts"],
  ["about", "settings.nav.about"],
];

export function mount(root, api) {
  const t = api.i18n.t;
  const requested = root.closest(".overlay-panel")?.dataset.overlaySection ?? "";
  const [requestedSection, ...requestedRest] = requested.split(":");
  let active = SECTIONS.some(([id]) => id === requestedSection)
    ? requestedSection
    : "general";
  let providerIntent = requestedRest.join(":");
  root.dataset.pwUi = "settings";
  root.innerHTML = `
    <style>${STYLE}</style>
    ${pageHeader({
      title: t("settings.title"),
      subtitle: t("settings.subtitle"),
      closeLabel: t("settings.close"),
    })}
    <div class="set-grid">
      <nav class="set-nav" aria-label="${t("settings.sectionsAria")}"></nav>
      <div class="set-content" data-role="content"></div>
    </div>
  `;

  const content = root.querySelector('[data-role="content"]');
  let data = {};
  let themes = [];
  let models = [];
  let commands = [];
  let capabilities = { tools: [], skills: [], mcpServers: [], native: {} };
  let providers = [];
  let customProviders = [];
  let providerDraft;
  let providerError = "";
  let providerSaving = false;
  let providerCtl;
  let providerRemoving = "";
  let providerResyncing = "";
  /** Model whose limit row should be highlighted after the next render. */
  let providerFocusModel = "";
  let importer;
  let modelQuery = "";
  /** undefined = not started, null = scanning, object = result. */
  let systemFonts;
  /** Re-opens a font combobox that is visible while the scan finishes. */
  let refreshOpenCombos = null;
  const expandedModelGroups = new Set();
  let shortcutFilter = "";
  let recording = "";
  let gatewayEditing = false;
  /** Appearance gallery: tone filter, search, page size and the lazily scanned Ghostty catalog. */
  let themeTone = "";
  let themeQuery = "";
  let themeLimit = 60;
  let ghosttyThemes;
  let ghosttyLoading = false;

  root.querySelector('[data-action="close"]').addEventListener("click", () => api.ui.closeOverlay());
  const offLocale = api.i18n.onChange(() => {
    root.querySelector(".pw-page-title").textContent = t("settings.title");
    root.querySelector(".pw-page-sub").textContent = t("settings.subtitle");
    const close = root.querySelector('[data-action="close"]');
    close.title = t("settings.close");
    close.setAttribute("aria-label", t("settings.close"));
    root.querySelector(".set-nav").setAttribute("aria-label", t("settings.sectionsAria"));
    paintNav();
    // `auto` reply language is resolved in the main process against the new
    // interface locale, so repaint only after pulling the fresh snapshot.
    void refreshSettings();
  });
  // Themes can also change from the status-bar switcher while this page is open;
  // keep the selected card and live preview in sync with it.
  const offTheme = api.events.on("theme", (theme) => {
    const id = theme?.id;
    if (!id) return;
    if (theme.colors && !themes.some((entry) => entry.id === id)) {
      themes = [...themes, theme];
    }
    if (data.themeId === id) return;
    data.themeId = id;
    if (theme.appearance === "light" || theme.appearance === "dark") {
      themeTone = theme.appearance;
    }
    if (active === "appearance") render();
  });
  /**
   * A shipped build drops the runtime diagnostics section: it lists bundled
   * tool paths that belong to the build, not to the product.
   */
  const paintNav = () => {
    const internal = data.distribution?.hideInternals === true;
    const sections = SECTIONS.filter(([id]) => !(internal && id === "runtime"));
    const nav = root.querySelector(".set-nav");
    nav.innerHTML = sections
      .map(
        ([id, key]) =>
          `<button data-section="${id}" class="${id === active ? "active" : ""}">${t(key)}</button>`,
      )
      .join("");
    nav.querySelectorAll("[data-section]").forEach((button) =>
      button.addEventListener("click", () => {
        active = button.dataset.section;
        providerIntent = "";
        providerDraft = undefined;
        providerFocusModel = "";
        providerError = "";
        providerRemoving = "";
        providerResyncing = "";
        importer = undefined;
        nav
          .querySelectorAll("[data-section]")
          .forEach((entry) => entry.classList.toggle("active", entry === button));
        render();
      }),
    );
  };

  const load = async () => {
    const [settings, themeList, modelList, commandList, caps, providerList] = await Promise.all([
      api.services.settings.get(),
      api.services.themes.list(),
      api.services.agent.models(),
      api.services.commands.list(),
      api.services.agent.capabilities(),
      api.services.agent.providers(),
    ]);
    data = settings;
    themes = themeList;
    models = modelList;
    commands = commandList;
    capabilities = caps;
    providers = providerList;
    await reloadCustomProviders();
    const activeModel = modelList.find((model) => model.active);
    if (activeModel && expandedModelGroups.size === 0) {
      expandedModelGroups.add(activeModel.provider);
    }
    // Fire and forget: the page is already painted from cache.
    void refreshModelsInBackground();
  };

  /**
   * Asks every provider what it serves — once per app run, and changes nothing.
   *
   * The saved model list belongs to whoever typed it. Probing on a timer and
   * writing the result back meant a curated list was silently replaced by
   * whatever the endpoint happened to answer, and a model that had merely gone
   * quiet vanished from the picker. Neither is a decision a background task gets
   * to make.
   *
   * On frequency: once per app run. The old version re-ran on every settings
   * visit older than five minutes, which is a lot of network calls for a fact that
   * hardly changes, and an answer landing late made the page feel unsettled. The
   * result is kept in `modelProbe`, so revisiting settings shows it again without
   * asking anyone. Sending a probe earlier than that is the notice's own button.
   *
   * Deliberately not part of `load()`: the page paints from cache first, and the
   * round-trip lands whenever it lands. Blocking first paint on six provider
   * probes would make the window feel broken on a slow network.
   */
  const drift = () => modelProbe.drift.filter((entry) => entry.removed?.length > 0 || entry.added?.length > 0);

  // Lets a flow script observe the once-per-run rule directly; the verdict is a
  // module-level fact, not something visible in the DOM.
  window.__wanderModelProbe = () => ({ ...modelProbe, driftShown: drift().length });

  const refreshModelsInBackground = async () => {
    if (modelProbe.state !== "idle") return;
    modelProbe.state = "running";
    modelProbe.probes += 1;
    try {
      // No `apply`: this call reports and nothing else.
      const result = await api.services.agent.refreshModels();
      const diff = Array.isArray(result?.data?.diff) ? result.data.diff : [];
      modelProbe.drift = diff;
      if (drift().length > 0) paint();
    } catch {
      // A provider being unreachable is not a settings-page failure; the cached
      // list stays on screen. This is not retried on the next visit — a probe
      // that failed once is not worth repeating every time the page opens.
    } finally {
      modelProbe.state = "done";
    }
  };

  /** Re-reads the settings snapshot and repaints; used when locale-dependent fields change. */
  const refreshSettings = async () => {
    try {
      data = await api.services.settings.get();
    } catch {
      // Keep the last snapshot when the bridge is unavailable.
    }
    render();
  };

  const reloadCustomProviders = async () => {
    try {
      const result = await api.services.commands.invoke("providers.list");
      customProviders = Array.isArray(result?.data) ? result.data : [];
    } catch {
      customProviders = [];
    }
  };

  const head = (title, description) => sectionHeader({ title, description });

  const copyBinding = (button, value) => {
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(value);
        api.ui.toast(t("settings.copiedToast"), "success");
      } catch {
        api.ui.toast(t("settings.clipboardUnavailable"), "warning");
      }
    });
  };

  const row = (label, value, copy) => `
    <div class="set-row">
      <dt>${escapeHtml(label)}</dt>
      <dd title="${escapeHtml(value)}">${escapeHtml(value)}</dd>
      <span class="set-actions">${
        copy
          ? `<button class="set-copy" data-copy="${escapeHtml(copy)}" title="${t("chat.copy")}" aria-label="${t("chat.copy")} ${escapeHtml(label)}">${ICONS.copy}</button>`
          : ""
      }</span>
    </div>
  `;

  /**
   * Package registries and proxy. Everything here maps to an environment
   * variable the tools already read, so the page is a shortcut for editing
   * `~/.npmrc` by hand — with two differences that matter for a GUI app: it
   * survives restarts, and it reaches the agent's shell, which does not load a
   * login profile and therefore ignores `~/.npmrc` edits made from a terminal
   * only in appearance (it does read the file, but not shell exported vars).
   */
  const renderNetwork = () => {
    const net = data.network ?? {};
    const python = net.pythonIndex ?? "";
    const npm = net.npmRegistry ?? "";
    const proxyMode = net.proxyMode ?? "system";
    const proxy = net.proxy ?? "";
    // Every candidate the chips offer, plus the official index, so "test" can
    // compare all of them at once instead of only the one that is saved.
    const pythonCandidates = [
      { url: "https://pypi.org/simple", label: t("settings.network.official") },
      { url: "https://pypi.tuna.tsinghua.edu.cn/simple", label: t("settings.network.mirrorTsinghua") },
      { url: "https://mirrors.aliyun.com/pypi/simple", label: t("settings.network.mirrorAliyun") },
      { url: "https://mirrors.cloud.tencent.com/pypi/simple", label: t("settings.network.mirrorTencent") },
    ];
    const npmCandidates = [
      { url: "https://registry.npmjs.org", label: t("settings.network.official") },
      { url: "https://registry.npmmirror.com", label: t("settings.network.mirrorNpmmirror") },
    ];
    content.innerHTML = `
      ${head(t("settings.network.title"), t("settings.network.desc"))}

      <div class="set-block">
        <div class="set-label">${t("settings.network.python")}</div>
        <div class="set-field">
          <span class="set-field-label">${t("settings.network.index")}</span>
          <input class="set-input" data-role="python-index" type="url"
            value="${escapeHtml(python)}"
            placeholder="https://pypi.org/simple" spellcheck="false" autocomplete="off">
        </div>
        <div class="set-chips">
          ${pythonCandidates
            .map(
              (candidate, index) =>
                `<button class="set-chip" data-python-choice="${escapeHtml(candidate.url)}" type="button" aria-pressed="false">
                   <span class="set-chip-mark" aria-hidden="true"></span>${escapeHtml(candidate.label)}<span class="set-chip-ms" data-ms-python="${index}"></span>
                 </button>`,
            )
            .join("")}
        </div>
        <div class="set-field set-field-inline">
          <button class="set-action" data-role="probe" type="button">${t("settings.network.probe")}</button>
          <span class="set-note" data-role="probe-status"></span>
        </div>
        <p class="set-note">${t("settings.network.pythonHint")}</p>
      </div>

      <div class="set-block">
        <div class="set-label">${t("settings.network.npm")}</div>
        <div class="set-field">
          <span class="set-field-label">${t("settings.network.registry")}</span>
          <input class="set-input" data-role="npm-registry" type="url"
            value="${escapeHtml(npm)}"
            placeholder="https://registry.npmjs.org" spellcheck="false" autocomplete="off">
        </div>
        <div class="set-chips">
          ${npmCandidates
            .map(
              (candidate, index) =>
                `<button class="set-chip" data-npm-choice="${escapeHtml(candidate.url)}" type="button" aria-pressed="false">
                   <span class="set-chip-mark" aria-hidden="true"></span>${escapeHtml(candidate.label)}<span class="set-chip-ms" data-ms-npm="${index}"></span>
                 </button>`,
            )
            .join("")}
        </div>
        <p class="set-note">${t("settings.network.npmHint")}</p>
      </div>

      <div class="set-block">
        <div class="set-label">${t("settings.network.proxy")}</div>
        <div class="set-field">
          <span class="set-field-label">${t("settings.network.proxyMode")}</span>
          <select class="set-select" data-role="proxy-mode">
            <option value="system" ${proxyMode === "system" ? "selected" : ""}>${t("settings.network.proxySystem")}</option>
            <option value="none" ${proxyMode === "none" ? "selected" : ""}>${t("settings.network.proxyNone")}</option>
            <option value="custom" ${proxyMode === "custom" ? "selected" : ""}>${t("settings.network.proxyCustom")}</option>
          </select>
        </div>
        <div class="set-field" data-role="proxy-row" ${proxyMode === "custom" ? "" : "hidden"}>
          <span class="set-field-label">${t("settings.network.proxyUrl")}</span>
          <input class="set-input" data-role="proxy-url" type="text"
            value="${escapeHtml(proxy)}"
            placeholder="http://127.0.0.1:7890" spellcheck="false" autocomplete="off">
        </div>
        <p class="set-note">${t("settings.network.proxyHint")}</p>
      </div>

      <p class="set-note">${t("settings.network.takesEffect")}</p>
    `;

    const save = async (patch) => {
      data.network = { ...net, ...patch };
      await api.services.settings.set({ network: data.network });
    };

    /**
     * Two independent facts share a chip: which registry is saved, and which
     * one measured fastest. A chip can be both, so they cannot share a visual —
     * "selected" is a filled chip with a check, "fastest" is a bolt that leaves
     * the fill alone.
     */
    const markChosen = () => {
      const py = content.querySelector('[data-role="python-index"]').value.trim();
      const js = content.querySelector('[data-role="npm-registry"]').value.trim();
      const set = (chip, chosen) => {
        chip.classList.toggle("chosen", chosen);
        chip.setAttribute("aria-pressed", chosen ? "true" : "false");
        const slot = chip.querySelector(".set-chip-mark");
        if (slot) slot.innerHTML = chosen ? ICONS.check : "";
      };
      for (const chip of content.querySelectorAll("[data-python-choice]")) {
        set(chip, chip.dataset.pythonChoice === py);
      }
      for (const chip of content.querySelectorAll("[data-npm-choice]")) {
        set(chip, chip.dataset.npmChoice === js);
      }
    };
    markChosen();

    for (const input of content.querySelectorAll('[data-role="python-index"], [data-role="npm-registry"], [data-role="proxy-url"]')) {
      // Save on blur/Enter rather than on every keystroke: a half-typed URL
      // would otherwise be written to settings and picked up by the next
      // shell that happens to start mid-edit.
      input.addEventListener("change", () => {
        void save({
          pythonIndex: content.querySelector('[data-role="python-index"]').value.trim(),
          npmRegistry: content.querySelector('[data-role="npm-registry"]').value.trim(),
          proxy: content.querySelector('[data-role="proxy-url"]').value.trim(),
        });
        // A hand-typed URL may match no chip; without this the previous choice
        // would stay highlighted and claim the field still points at it.
        markChosen();
      });
    }



    for (const chip of content.querySelectorAll("[data-python-choice]")) {
      chip.addEventListener("click", () => {
        const value = chip.dataset.pythonChoice ?? "";
        content.querySelector('[data-role="python-index"]').value = value;
        markChosen();
        void save({ pythonIndex: value });
      });
    }
    for (const chip of content.querySelectorAll("[data-npm-choice]")) {
      chip.addEventListener("click", () => {
        const value = chip.dataset.npmChoice ?? "";
        content.querySelector('[data-role="npm-registry"]').value = value;
        markChosen();
        void save({ npmRegistry: value });
      });
    }

    /**
     * Times every candidate at once and writes the number into its chip.
     *
     * Candidates are compared as a group rather than one at a time because the
     * useful answer is "which is fastest here", and sequential timing would
     * measure the queue rather than the network. The fastest successful one is
     * highlighted; failures show their reason rather than a misleading number.
     */
    const probeButton = content.querySelector('[data-role="probe"]');
    const status = content.querySelector('[data-role="probe-status"]');
    probeButton?.addEventListener("click", async () => {
      probeButton.disabled = true;
      probeButton.textContent = t("settings.network.probing");
      status.textContent = "";
      for (const slot of content.querySelectorAll(".set-chip-ms")) slot.textContent = "";
      for (const chip of content.querySelectorAll("[data-python-choice], [data-npm-choice]")) {
        chip.classList.remove("fastest", "failed");
        chip.removeAttribute("title");
      }
      try {
        const result = await api.services.runtime.probe({
          python: pythonCandidates.map((c) => c.url),
          npm: npmCandidates.map((c) => c.url),
        });
        const apply = (list, slotName, chipAttr) => {
          let fastest = -1;
          let fastestMs = Infinity;
          list.forEach((probe, index) => {
            const slot = content.querySelector(`[data-ms-${slotName}="${index}"]`);
            const chip = content.querySelector(`[${chipAttr}="${CSS.escape(probe.registry)}"]`);
            if (!slot) return;
            if (probe.ok && typeof probe.ms === "number") {
              slot.textContent = `${probe.ms}ms`;
              if (probe.ms < fastestMs) {
                fastestMs = probe.ms;
                fastest = index;
              }
            } else {
              slot.textContent = probe.error === undefined ? "—" : "✕";
              chip?.classList.add("failed");
              if (chip) chip.title = probe.error ?? "";
            }
          });
          if (fastest >= 0) {
            const chip = content.querySelector(`[${chipAttr}="${CSS.escape(list[fastest].registry)}"]`);
            if (chip) {
              chip.classList.add("fastest");
              const slot = chip.querySelector(".set-chip-ms");
              // Bolt before the number: the icon says "fastest", the number
              // says "how fast", and neither disturbs the selected state.
              if (slot) slot.insertAdjacentHTML("afterbegin", ICONS.bolt);
            }
          }
        };
        apply(result?.python ?? [], "python", "data-python-choice");
        apply(result?.npm ?? [], "npm", "data-npm-choice");
        const all = [...(result?.python ?? []), ...(result?.npm ?? [])];
        const failed = all.filter((probe) => !probe.ok).length;
        status.textContent = failed
          ? t("settings.network.probePartial", { count: failed })
          : t("settings.network.probeDone");
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : String(error);
      } finally {
        probeButton.disabled = false;
        probeButton.textContent = t("settings.network.probe");
      }
    });

    content.querySelector('[data-role="proxy-mode"]')?.addEventListener("change", (event) => {
      const mode = event.target.value;
      content.querySelector('[data-role="proxy-row"]').hidden = mode !== "custom";
      void save({ proxyMode: mode });
    });
  };

  const renderGeneral = () => {
    const language = data.language ?? "en";
    const replyLanguage = data.replyLanguage ?? "auto";
    const resolvedReply = data.replyLanguageResolved === "zh-CN" ? "简体中文" : "English";
    const internal = data.distribution?.hideInternals === true;
    content.innerHTML = `
      ${head(t("settings.general.title"), t("settings.general.desc"))}
      <div class="set-block">
        <div class="set-field">
          <span class="set-field-label">${t("settings.language.label")}</span>
          <select class="set-select" data-role="language">
            <option value="system" ${language === "system" ? "selected" : ""}>${t("settings.language.system")}</option>
            <option value="zh-CN" ${language === "zh-CN" ? "selected" : ""}>简体中文</option>
            <option value="en" ${language === "en" ? "selected" : ""}>English</option>
          </select>
        </div>
        <p class="set-note">${t("settings.language.hint")}</p>
      </div>
      <div class="set-block">
        <div class="set-field">
          <span class="set-field-label">${t("settings.replyLanguage.label")}</span>
          <select class="set-select" data-role="reply-language">
            <option value="auto" ${replyLanguage === "auto" ? "selected" : ""}>${t("settings.replyLanguage.auto")} · ${resolvedReply}</option>
            <option value="zh-CN" ${replyLanguage === "zh-CN" ? "selected" : ""}>简体中文</option>
            <option value="en" ${replyLanguage === "en" ? "selected" : ""}>English</option>
          </select>
        </div>
        <p class="set-note">${t("settings.replyLanguage.hint")}</p>
      </div>
      <div class="set-block">
        <div class="set-label">${t("settings.runtime")}</div>
        <dl class="set-rows">
          ${row(t("settings.appVersion"), data.appVersion ?? "—")}
          ${
            internal
              ? ""
              : `${row(t("settings.workbenchData"), data.profileDir, data.profileDir)}
                 ${row(t("settings.piVersion"), data.piVersion ?? "—")}
                 <div class="set-row"><dt>${t("settings.gateway")}</dt><dd title="${escapeHtml(data.gateway?.baseUrl)}"><span class="set-status"><span class="set-dot ${data.gateway?.configured ? "" : "off"}"></span>${escapeHtml(data.gateway?.baseUrl ?? "—")}</span></dd><span></span></div>
                 <div class="set-row"><dt>${t("settings.openaiKey")}</dt><dd><span class="set-status"><span class="set-dot ${data.gateway?.configured ? "" : "off"}"></span>${data.gateway?.configured ? t("settings.configured") : t("settings.missing")}</span></dd><span></span></div>`
          }
        </dl>
      </div>
      <div class="set-block">
        <div class="set-label">${t("settings.notifications")}</div>
        <div class="set-field">
          <span class="set-field-label">${t("settings.turnFinished")}</span>
          <button class="set-switch" role="switch" aria-checked="${data.notifications?.enabled !== false}" data-notify="enabled" title="${t("settings.notificationsAria")}" aria-label="${t("settings.notificationsAria")}"><span></span></button>
        </div>
        <div class="set-field">
          <span class="set-field-label">${t("settings.onlyUnfocused")}</span>
          <button class="set-switch" role="switch" aria-checked="${data.notifications?.onlyWhenUnfocused !== false}" data-notify="onlyWhenUnfocused" title="${t("settings.onlyUnfocused")}" aria-label="${t("settings.onlyUnfocused")}"><span></span></button>
        </div>
        <p class="set-note">${t("settings.notificationsNote")}</p>
      </div>
    `;
    content.querySelectorAll("[data-copy]").forEach((button) =>
      copyBinding(button, button.dataset.copy),
    );
    content.querySelector('[data-role="language"]')?.addEventListener("change", async (event) => {
      const value = event.target.value;
      data.language = value;
      await api.services.settings.set({ language: value });
      await refreshSettings();
    });
    content.querySelector('[data-role="reply-language"]')?.addEventListener("change", (event) => {
      const value = event.target.value;
      data.replyLanguage = value;
      void api.services.settings.set({ replyLanguage: value });
    });
    content.querySelectorAll("[data-notify]").forEach((button) =>
      button.addEventListener("click", async () => {
        const next = {
          enabled: data.notifications?.enabled !== false,
          onlyWhenUnfocused: data.notifications?.onlyWhenUnfocused !== false,
        };
        next[button.dataset.notify] = button.getAttribute("aria-checked") !== "true";
        data.notifications = next;
        await api.services.settings.set({ notifications: next });
        render();
      }),
    );
  };

  const allThemes = () => {
    const seen = new Map();
    for (const theme of [...themes, ...(ghosttyThemes ?? [])]) {
      if (!seen.has(theme.id)) seen.set(theme.id, theme);
    }
    return [...seen.values()];
  };
  const activeThemeName = () =>
    allThemes().find((theme) => theme.id === data.themeId)?.name ?? data.themeId ?? "—";
  const fontStack = (family) => {
    const value = (family ?? "").trim();
    if (!value) return '"IBM Plex Sans", "PingFang SC", sans-serif';
    return /[,"']/.test(value)
      ? value
      : `"${value}", "PingFang SC", "Hiragino Sans GB", sans-serif`;
  };

  /** Stored values may be preset keys, a family name or a full CSS stack. */
  const terminalFontName = (value) => {
    const raw = typeof value === "string" ? value.trim() : "";
    return TERMINAL_FONT_NAMES[raw] ?? (raw || TERMINAL_FONT_NAMES[DEFAULT_TERMINAL_FONT]);
  };

  /** Placeholder / cleared value while the terminal font has no override. */
  const terminalFontFallback = TERMINAL_FONT_NAMES[DEFAULT_TERMINAL_FONT];

  const fontComboMarkup = (role, value, placeholder) => `
    <div class="font-combo">
      <input class="font-input" data-role="${role}" autocomplete="off" spellcheck="false"
        role="combobox" aria-expanded="false" aria-autocomplete="list"
        placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(value)}" />
      <button class="font-combo-toggle" type="button" tabindex="-1" data-role="${role}-toggle"
        aria-label="${t("settings.fontPicker.toggle")}">${ICONS.chevron}</button>
      <div class="font-menu" data-role="${role}-menu" role="listbox" hidden></div>
    </div>`;

  /**
   * Local Font Access exposes families but not metrics, so probe a few glyphs
   * on a canvas: equal advance widths means every glyph occupies one cell.
   */
  const detectMonospaceFamilies = (families) => {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return [];
    const mono = [];
    for (const family of families) {
      ctx.font = `16px "${family}"`;
      const narrow = ctx.measureText("iiiiiiiiii").width;
      const wide = ctx.measureText("MMMMMMMMMM").width;
      const digits = ctx.measureText("0000000000").width;
      if (Math.abs(narrow - wide) < 0.6 && Math.abs(wide - digits) < 0.6) mono.push(family);
    }
    return mono.sort((left, right) => left.localeCompare(right));
  };

  /** `mono` narrows the count to families that passed the equal-advance probe. */
  const fontScanText = (mono = false) => {
    if (systemFonts === undefined || systemFonts === null) return t("settings.fontScan.scanning");
    if (!systemFonts.supported) return t("settings.fontScan.unavailable");
    const count = mono ? systemFonts.mono.length : systemFonts.families.length;
    return t(mono ? "settings.fontScan.monoDetected" : "settings.fontScan.detected", { count });
  };

  const paintFontChoices = () => {
    const uiNote = content.querySelector('[data-role="ui-font-scan"]');
    if (uiNote) uiNote.textContent = fontScanText();
    const terminalNote = content.querySelector('[data-role="terminal-font-scan"]');
    if (terminalNote) terminalNote.textContent = fontScanText(true);
  };

  const loadSystemFonts = () => {
    if (systemFonts !== undefined) return;
    systemFonts = null;
    if (typeof window.queryLocalFonts !== "function") {
      systemFonts = { families: [], mono: [], supported: false };
      return;
    }
    void (async () => {
      try {
        const fonts = await window.queryLocalFonts();
        const families = [...new Set(fonts.map((font) => font.family).filter(Boolean))].sort(
          (left, right) => left.localeCompare(right),
        );
        systemFonts = { families, mono: detectMonospaceFamilies(families), supported: true };
      } catch {
        systemFonts = { families: [], mono: [], supported: false };
      }
      if (active === "appearance") {
        paintFontChoices();
        refreshOpenCombos?.();
      }
    })();
  };

  /**
   * Native `<input list>` paints an OS-styled popup we cannot theme and needs a
   * second click on the arrow, so both font fields use this combobox instead:
   * focus opens the list, typing filters it, arrows/Enter move and pick.
   */
  const bindFontCombo = ({ role, families, onSelect, onSubmit }) => {
    const input = content.querySelector(`[data-role="${role}"]`);
    const menu = content.querySelector(`[data-role="${role}-menu"]`);
    const toggle = content.querySelector(`[data-role="${role}-toggle"]`);
    if (!input || !menu) return () => {};
    let items = [];
    let activeIndex = -1;
    let lastQuery = "";

    const highlight = () => {
      for (const option of menu.querySelectorAll("[data-index]")) {
        const on = Number(option.dataset.index) === activeIndex;
        option.classList.toggle("active", on);
        option.setAttribute("aria-selected", String(on));
        if (!on) continue;
        // Scroll only the list: scrollIntoView would drag the whole settings
        // pane and can move the field away from the pointer.
        const list = menu.getBoundingClientRect();
        const item = option.getBoundingClientRect();
        if (item.top < list.top) menu.scrollTop += item.top - list.top;
        else if (item.bottom > list.bottom) menu.scrollTop += item.bottom - list.bottom;
      }
    };
    const close = () => {
      menu.hidden = true;
      menu.innerHTML = "";
      items = [];
      activeIndex = -1;
      input.setAttribute("aria-expanded", "false");
    };
    const open = (query) => {
      lastQuery = query;
      const needle = query.trim().toLowerCase();
      items = families()
        .filter((family) => !needle || family.toLowerCase().includes(needle))
        .slice(0, 200);
      menu.innerHTML = items.length
        ? items
            .map(
              (family, index) =>
                `<button class="font-option" type="button" role="option" data-index="${index}" aria-selected="false">${escapeHtml(family)}</button>`,
            )
            .join("")
        : `<div class="font-menu-empty">${t(
            systemFonts === undefined || systemFonts === null
              ? "settings.fontScan.scanning"
              : "settings.fontPicker.empty",
          )}</div>`;
      activeIndex = items.length ? 0 : -1;
      // The list always drops below the field so it never covers Apply/Reset.
      // Nudge the pane first when the field sits close to the bottom edge.
      let field = input.getBoundingClientRect();
      let bounds = content.getBoundingClientRect();
      let roomBelow = bounds.bottom - field.bottom - 8;
      // 228px ≈ nine rows; leave a little slack under the last one.
      if (roomBelow < 228) {
        content.scrollTop += Math.min(236 - roomBelow, Math.max(0, field.top - bounds.top - 12));
        field = input.getBoundingClientRect();
        bounds = content.getBoundingClientRect();
        roomBelow = bounds.bottom - field.bottom - 8;
      }
      menu.style.maxHeight = `${Math.max(120, Math.min(228, roomBelow))}px`;
      menu.hidden = false;
      input.setAttribute("aria-expanded", "true");
      highlight();
    };
    const pick = () => {
      if (activeIndex < 0 || !items[activeIndex]) return false;
      input.value = items[activeIndex];
      close();
      onSelect(input.value);
      return true;
    };

    input.addEventListener("focus", () => open(""));
    input.addEventListener("click", () => {
      if (menu.hidden) open("");
    });
    input.addEventListener("input", () => open(input.value));
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape" || event.key === "Tab") {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
        }
        close();
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        if (!menu.hidden && pick()) return;
        onSubmit?.(input.value.trim());
        close();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      if (menu.hidden) {
        open(input.value);
        return;
      }
      if (items.length === 0) return;
      activeIndex =
        (activeIndex + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      highlight();
    });
    // Keep focus (and the open list) while a pointer selects an option.
    menu.addEventListener("mousedown", (event) => event.preventDefault());
    menu.addEventListener("click", (event) => {
      const option = event.target.closest("[data-index]");
      if (!option) return;
      activeIndex = Number(option.dataset.index);
      pick();
    });
    toggle?.addEventListener("mousedown", (event) => event.preventDefault());
    toggle?.addEventListener("click", () => {
      if (!menu.hidden) {
        close();
        return;
      }
      input.focus();
      open("");
    });
    input.addEventListener("blur", () => {
      if (!menu.hidden) close();
    });

    return () => {
      if (!menu.hidden) open(lastQuery);
    };
  };

  const themeCard = (theme) => `
    <button class="theme-card ${theme.id === data.themeId ? "active" : ""}" type="button"
      data-theme="${escapeHtml(theme.id)}" data-ghostty="${theme.source === "ghostty" ? "1" : ""}"
      title="${escapeHtml(`${theme.name} · ${theme.source ?? "plugin"}`)}"
      style="background:${escapeHtml(theme.colors.panel)};color:${escapeHtml(theme.colors.text)}">
      <span class="theme-preview" style="background:${escapeHtml(theme.colors.canvas)};color:${escapeHtml(theme.colors.text)}">
        <span class="theme-preview-bar" style="background:${escapeHtml(theme.colors.text)}"></span>
        <span class="theme-preview-dots">
          ${[
            theme.colors.accent,
            theme.colors.success,
            theme.colors.warning,
            theme.colors.danger,
            theme.colors.textMuted,
            theme.colors.text,
          ]
            .map((color) => `<i style="background:${escapeHtml(color)}"></i>`)
            .join("")}
        </span>
      </span>
      <span class="theme-caption">
        <span class="theme-name-text">${escapeHtml(theme.name)}</span>
        ${
          theme.id === data.themeId
            ? `<span class="theme-check" style="color:${escapeHtml(theme.colors.accent)}">${ICONS.check}</span>`
            : theme.source === "pi"
              ? `<span class="theme-source" style="color:${escapeHtml(theme.colors.textDim)}">${escapeHtml(theme.source)}</span>`
              : ""
        }
      </span>
    </button>`;

  /** Miniature workbench painted with the selected palette, so a theme change is
   * perceivable without closing settings. Uses the theme's own tokens instead of
   * CSS variables to stay faithful to plugin/Ghostty palettes. */
  const themeLivePreview = (theme) => {
    if (!theme?.colors) return "";
    const c = theme.colors;
    return `
      <div class="theme-live" data-role="theme-live" data-theme-id="${escapeHtml(theme.id)}"
        style="background:${escapeHtml(c.canvas)};border-color:${escapeHtml(c.border)}">
        <div class="theme-live-rail" style="background:${escapeHtml(c.sidebar)};border-color:${escapeHtml(c.border)}">
          <i style="background:${escapeHtml(c.accent)}"></i>
          <i style="background:${escapeHtml(c.textDim)}"></i>
          <i style="background:${escapeHtml(c.textDim)}"></i>
          <i style="background:${escapeHtml(c.textDim)}"></i>
        </div>
        <div class="theme-live-side" style="background:${escapeHtml(c.sidebar)};border-color:${escapeHtml(c.border)}">
          <span style="background:${escapeHtml(c.selection)}"></span>
          <span style="background:${escapeHtml(c.border)}"></span>
          <span style="background:${escapeHtml(c.border)}"></span>
          <span style="background:${escapeHtml(c.border)}"></span>
        </div>
        <div class="theme-live-main" style="background:${escapeHtml(c.panel)}">
          <span class="theme-live-meta" style="color:${escapeHtml(c.textDim)}">workbench</span>
          <span class="theme-live-bubble"
            style="background:${escapeHtml(c.accentSoft)};border-color:${escapeHtml(c.accent)}"></span>
          <div class="theme-live-answer">
            <i style="background:${escapeHtml(c.accent)}"></i>
            <span>
              <b style="background:${escapeHtml(c.textMuted)}"></b>
              <b style="background:${escapeHtml(c.border)}"></b>
            </span>
          </div>
          <div class="theme-live-tool"
            style="background:${escapeHtml(c.codeBg)};border-color:${escapeHtml(c.border)}">
            <i style="background:${escapeHtml(c.success)}"></i>
            <b style="background:${escapeHtml(c.textDim)}"></b>
          </div>
        </div>
        <div class="theme-live-status"
          style="background:${escapeHtml(c.sidebar)};border-color:${escapeHtml(c.border)};color:${escapeHtml(c.textMuted)}">
          <i style="background:${escapeHtml(c.success)}"></i>
          <span>${escapeHtml(theme.name)}</span>
          <b style="background:${escapeHtml(c.textDim)}"></b>
        </div>
      </div>`;
  };

  const renderAppearance = () => {
    if (ghosttyThemes === undefined && !ghosttyLoading) {
      ghosttyLoading = true;
      void api.services.themes
        .ghostty()
        .then((list) => {
          ghosttyThemes = Array.isArray(list) ? list : [];
        })
        .catch(() => {
          ghosttyThemes = [];
        })
        .finally(() => {
          ghosttyLoading = false;
          if (active === "appearance") render();
        });
    }
    const current = allThemes().find((theme) => theme.id === data.themeId);
    const tone = themeTone || current?.appearance || "dark";
    const query = themeQuery.trim().toLowerCase();
    const rank = (theme) =>
      theme.source === "builtin" ? 0 : theme.source === "ghostty" ? 2 : 1;
    const gallery = allThemes()
      .filter((theme) => theme.id !== "workbench-emergency")
      .filter((theme) => theme.appearance === tone)
      .filter((theme) => !query || theme.name.toLowerCase().includes(query))
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    const shown = gallery.slice(0, themeLimit);
    // Ghostty palettes can push the selected card past the page limit; pin it
    // first so switching from the status bar never hides the current choice.
    if (
      current &&
      !shown.some((theme) => theme.id === current.id) &&
      gallery.some((theme) => theme.id === current.id)
    ) {
      shown.unshift(current);
    }
    const selectedFont = typeof data.uiFont === "string" ? data.uiFont : "";
    content.innerHTML = `
      ${head(t("settings.appearance.title"), t("settings.appearance.desc"))}
      ${
        current
          ? `<div class="set-block">
        <div class="set-block-head">
          <span class="set-label">${t("settings.preview.live")}</span>
          <span class="theme-live-name">${escapeHtml(current.name)} · ${t(
            current.appearance === "light" ? "settings.themeLight" : "settings.themeDark",
          )}</span>
        </div>
        ${themeLivePreview(current)}
        <p class="set-note">${t("settings.preview.note")}</p>
      </div>`
          : ""
      }
      <div class="set-block">
        <div class="set-block-head">
          <span class="set-label theme-heading">${t("settings.theme", { name: activeThemeName() })}</span>
          <div class="theme-tones" role="tablist">
            ${[
              ["light", "settings.themeLight"],
              ["dark", "settings.themeDark"],
            ]
              .map(
                ([value, key]) => `
              <button class="theme-tone ${tone === value ? "active" : ""}" type="button" role="tab" aria-selected="${tone === value}" data-tone="${value}">${t(key)}</button>`,
              )
              .join("")}
          </div>
        </div>
        <label class="theme-search">${ICONS.search}<input data-role="theme-search" placeholder="${t("settings.themeSearch")}" spellcheck="false" value="${escapeHtml(themeQuery)}" /></label>
        ${
          ghosttyThemes === undefined
            ? `<p class="set-note">${t("settings.themeScanning")}</p>`
            : `<p class="set-note">${t("settings.themeGhosttyCount", { count: ghosttyThemes.length })}</p>`
        }
        ${
          gallery.length === 0
            ? `<div class="set-empty">${t("settings.noCommands", { query: themeQuery })}</div>`
            : `<div class="theme-scroll"><div class="theme-grid">${shown.map(themeCard).join("")}</div></div>`
        }
        ${
          gallery.length > shown.length
            ? `<button class="set-inline-btn theme-more" type="button" data-theme-more>${t("settings.themeMore", { count: gallery.length - shown.length })}</button>`
            : ""
        }
      </div>
      <div class="set-block">
        <div class="set-block-head">
          <span class="set-label">${t("settings.uiFont.label")}</span>
          <div class="font-actions">
            <button class="set-inline-btn" type="button" data-role="ui-font-apply">${t("settings.uiFont.apply")}</button>
            <button class="set-inline-btn" type="button" data-role="ui-font-reset">${t("settings.uiFont.reset")}</button>
          </div>
        </div>
        <div class="font-field">
          ${fontComboMarkup("ui-font", selectedFont, t("settings.uiFont.placeholder"))}
        </div>
        <div class="font-preview" style="font-family:${escapeHtml(fontStack(selectedFont))}">${t("settings.uiFont.preview")}</div>
        <p class="set-note">${t("settings.uiFont.note")}</p>
        <p class="set-note" data-role="ui-font-scan">${fontScanText()}</p>
      </div>
      <div class="set-block">
        <div class="set-label">${t("settings.terminal")}</div>
        <div class="set-field">
          <span class="set-field-label">${t("settings.fontSize")}</span>
          <div class="size-opts">
            ${[10, 11, 12, 13, 14, 16]
              .map(
                (size) =>
                  `<button class="size-opt ${(data.terminal?.fontSize ?? 11) === size ? "active" : ""}" data-size="${size}">${size}</button>`,
              )
              .join("")}
          </div>
        </div>
        <div class="set-field">
          <span class="set-field-label">${t("settings.fontFamily")}</span>
          ${fontComboMarkup(
            "terminal-font",
            terminalFontName(data.terminal?.fontFamily),
            terminalFontFallback,
          )}
        </div>
        <p class="set-note">${t("settings.terminalNote")}</p>
        <p class="set-note" data-role="terminal-font-scan">${fontScanText(true)}</p>
      </div>
      <div class="set-block">
        <div class="set-label">${t("settings.layout")}</div>
        ${[
          ["railVisible", "settings.showRail", true],
          ["sidebarVisible", "settings.showSidebar", true],
          ["inspectorVisible", "settings.showInspector", true],
          ["statusbarVisible", "settings.showStatusbar", true],
          ["islands", "settings.islands", false],
        ]
          .map(
            ([key, label, fallback]) => `
          <div class="set-field">
            <span class="set-field-label">${t(label)}</span>
            <button class="set-switch" role="switch" aria-checked="${
              (data.layout?.[key] ?? fallback) === true
            }" data-layout="${key}" title="${t(label)}" aria-label="${t(label)}"><span></span></button>
          </div>`,
          )
          .join("")}
        <p class="set-note">${t("settings.layoutNote")}</p>
      </div>
    `;
    // Enumerating local fonts is a one-second, one-time scan; never block paint.
    loadSystemFonts();
    paintFontChoices();
    content.querySelectorAll("[data-tone]").forEach((button) =>
      button.addEventListener("click", () => {
        themeTone = button.dataset.tone;
        themeLimit = 60;
        render();
      }),
    );
    const themeSearch = content.querySelector('[data-role="theme-search"]');
    themeSearch?.addEventListener("input", () => {
      themeQuery = themeSearch.value;
      themeLimit = 60;
      render();
      const next = content.querySelector('[data-role="theme-search"]');
      next?.focus();
      next?.setSelectionRange(next.value.length, next.value.length);
    });
    content.querySelector("[data-theme-more]")?.addEventListener("click", () => {
      themeLimit += 120;
      render();
    });
    content.querySelectorAll("[data-theme]").forEach((button) =>
      button.addEventListener("click", async () => {
        const id = button.dataset.theme;
        try {
          if (button.dataset.ghostty) await api.services.themes.applyGhostty(id);
          else await api.services.themes.apply(id);
        } catch (error) {
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
          return;
        }
        data.themeId = id;
        themes = await api.services.themes.list();
        render();
      }),
    );
    const applyFont = async (value) => {
      data.uiFont = value;
      await api.services.settings.set({ uiFont: value });
      render();
    };
    content
      .querySelector('[data-role="ui-font-apply"]')
      ?.addEventListener("click", () => {
        const input = content.querySelector('[data-role="ui-font"]');
        if (input) void applyFont(input.value.trim());
      });
    content
      .querySelector('[data-role="ui-font-reset"]')
      ?.addEventListener("click", async () => {
        data.uiFont = "";
        await api.services.settings.set({ uiFont: "" });
        render();
      });
    const saveTerminal = async (patch) => {
      const next = { ...(data.terminal ?? {}), ...patch };
      data.terminal = next;
      await api.services.settings.set({ terminal: next });
      render();
    };
    content.querySelectorAll("[data-size]").forEach((button) =>
      button.addEventListener("click", () =>
        void saveTerminal({ fontSize: Number(button.dataset.size) }),
      ),
    );
    content.querySelectorAll("[data-layout]").forEach((button) =>
      button.addEventListener("click", async () => {
        const next = { ...(data.layout ?? {}) };
        next[button.dataset.layout] = button.getAttribute("aria-checked") !== "true";
        data.layout = next;
        await api.services.settings.set({ layout: next });
        render();
      }),
    );
    const comboRefreshers = [
      bindFontCombo({
        role: "ui-font",
        families: () => systemFonts?.families ?? [],
        onSelect: (value) => void applyFont(value),
        onSubmit: (value) => void applyFont(value),
      }),
      bindFontCombo({
        role: "terminal-font",
        families: () => systemFonts?.mono ?? [],
        onSelect: (value) => void saveTerminal({ fontFamily: value || DEFAULT_TERMINAL_FONT }),
        onSubmit: (value) => void saveTerminal({ fontFamily: value || DEFAULT_TERMINAL_FONT }),
      }),
    ];
    refreshOpenCombos = () => comboRefreshers.forEach((refresh) => refresh());
  };

  /**
   * Providers own the endpoint and credentials; models are just what each
   * provider currently serves. Grouping keeps a 50-model gateway from burying
   * the actual decision (which provider, then which model).
   */
  const modelGroups = () => {
    const groups = new Map();
    for (const provider of providers) groups.set(provider.id, { provider, models: [] });
    for (const model of models) {
      if (!groups.has(model.provider)) {
        groups.set(model.provider, {
          provider: {
            id: model.provider,
            name: model.provider,
            source: "pi",
            models: 0,
            active: false,
          },
          models: [],
        });
      }
      groups.get(model.provider).models.push(model);
    }
    return [...groups.values()].sort((a, b) => {
      if (a.provider.active !== b.provider.active) return a.provider.active ? -1 : 1;
      const empty = (group) => group.models.length === 0;
      if (empty(a) !== empty(b)) return empty(a) ? 1 : -1;
      return a.provider.name.localeCompare(b.provider.name);
    });
  };

  const visibleModelGroups = () => {
    const query = modelQuery.trim().toLowerCase();
    const hits = (value) => value.toLowerCase().includes(query);
    return modelGroups()
      .map((group) => {
        const providerHit = hits(`${group.provider.name} ${group.provider.id}`);
        return {
          ...group,
          providerHit,
          visible:
            !query || providerHit
              ? group.models
              : group.models.filter((model) => hits(`${model.name} ${model.id}`)),
        };
      })
      .filter((group) => !query || group.providerHit || group.visible.length > 0);
  };

  /**
   * Saves a key for the bundled `workbench` gateway.
   *
   * That provider no longer exists — magpie is a regular preset now, with its key
   * stored on the provider record — so the form that calls this is unreachable.
   * Kept only so the surrounding block still reads coherently; the call is
   * guarded because the command it used to invoke was removed.
   */
  const saveGatewayKey = async (value, submit) => {
    const apiKey = value.trim();
    submit.disabled = true;
    let result;
    try {
      result = await api.services.commands.invoke(
        "models.credentials.save",
        JSON.stringify({ apiKey }),
      );
    } catch (error) {
      submit.disabled = false;
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
      return;
    }
    if (result?.data?.error) {
      submit.disabled = false;
      api.ui.toast(String(result.data.error), "error");
      return;
    }
    gatewayEditing = false;
    try {
      data = await api.services.settings.get();
    } catch {
      // Keep the last snapshot; the provider itself already accepted the key.
    }
    render();
    api.ui.toast(t("settings.gatewayKey.saved"), "success");
  };

  const providerForm = (value) =>
    renderProviderForm({
      draft: value,
      t,
      variant: "panel",
      title:
        value.mode === "new"
          ? t("providers.addTitle")
          : t("providers.editTitle"),
      error: providerError,
      saving: providerSaving,
      taken: (providers ?? []).map((provider) => provider.id),
    });

  /**
   * Saving a provider rebinds the Pi session in the background, so the model
   * catalog can lag one tick behind the provider list. Poll briefly instead of
   * painting "0 models" for a provider that was just added.
   */
  const reloadProviders = async (expectProvider) => {
    let modelList = [];
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const [providerList, nextModels] = await Promise.all([
        api.services.agent.providers(),
        api.services.agent.models(),
      ]);
      providers = providerList;
      modelList = nextModels;
      models = nextModels;
      await reloadCustomProviders();
      if (!expectProvider || nextModels.some((model) => model.provider === expectProvider)) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const activeModel = modelList.find((model) => model.active);
    if (activeModel) expandedModelGroups.add(activeModel.provider);
  };

  const reloadAfterRemoval = async (id) => {
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const [providerList, modelList] = await Promise.all([
        api.services.agent.providers(),
        api.services.agent.models(),
      ]);
      providers = providerList;
      models = modelList;
      await reloadCustomProviders();
      // An adopted native provider resurfaces after removal, so "no longer in
      // our store" is the completion signal even though the group stays.
      const customGone = !customProviders.some((provider) => provider.id === id);
      const nativeLeft = providerList.some(
        (provider) => provider.id === id && provider.source !== "plugin",
      );
      const gone =
        !providerList.some((provider) => provider.id === id) &&
        !modelList.some((model) => model.provider === id);
      if (gone || (customGone && nativeLeft)) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  };

  const openProviderEditor = (provider, focusModel = "") => {
    if (!provider) return;
    providerResyncing = "";
    providerDraft = createProviderDraft(provider, "edit");
    providerFocusModel = focusModel;
    providerError = "";
    expandedModelGroups.add(provider.id);
    render();
  };

  /** Focus and highlight one model's context/output row inside the form. */
  const focusProviderModelRow = () => {
    if (!providerFocusModel || !providerDraft) return;
    const target = providerFocusModel;
    providerFocusModel = "";
    requestAnimationFrame(() => {
      const advanced = content.querySelector(".pe-permodel");
      if (advanced) advanced.open = true;
      const row = [...content.querySelectorAll("[data-limit-row]")].find(
        (entry) => entry.dataset.limitRow === target,
      );
      if (!row) return;
      row.classList.add("pe-limit-focus");
      row.scrollIntoView({ block: "center", behavior: "smooth" });
      row.querySelector("[data-limit]")?.focus({ preventScroll: true });
    });
  };

  /**
   * Native providers are read-only source configs. Adopting one copies it into
   * our store, which registers the same id and shadows the native definition,
   * so every field (including per-model limits) becomes editable here.
   */
  const adoptProvider = async (id) => {
    let scan;
    try {
      scan = await api.services.agent.providerImports(["pi"]);
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
      return;
    }
    const candidate = scan.candidates.find((entry) => entry.id === id);
    if (!candidate) {
      api.ui.toast(t("settings.provider.adoptMissing"), "warning");
      return;
    }
    let result;
    try {
      result = await api.services.commands.invoke(
        "providers.import",
        JSON.stringify({ providers: [candidate] }),
      );
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
      return;
    }
    if (!result?.data?.ok) {
      api.ui.toast(result?.data?.errors?.[0] ?? t("settings.provider.adoptMissing"), "error");
      return;
    }
    const storedId = result.data.ids?.[0] ?? id;
    await reloadProviders(storedId);
    const stored = customProviders.find((provider) => provider.id === storedId);
    if (!stored) {
      api.ui.toast(t("settings.provider.adoptMissing"), "error");
      return;
    }
    api.ui.toast(t("settings.provider.adopted"), "success");
    openProviderEditor(stored);
  };

  /** Explicit re-sync keeps copy semantics but lets the user pull source edits. */
  const resyncProvider = async (id) => {
    const entry = customProviders.find((provider) => provider.id === id);
    if (!entry?.origin || entry.origin === "manual") return;
    let scan;
    try {
      scan = await api.services.agent.providerImports([entry.origin]);
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
      return;
    }
    const candidate = scan.candidates.find((item) => item.id === id);
    if (!candidate) {
      api.ui.toast(t("providers.resyncMissing"), "warning");
      return;
    }
    let result;
    try {
      result = await api.services.commands.invoke(
        "providers.import",
        JSON.stringify({ providers: [candidate], replace: true }),
      );
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
      return;
    }
    if (!result?.data?.ok) {
      api.ui.toast(result?.data?.errors?.[0] ?? t("providers.resyncMissing"), "error");
      return;
    }
    if (providerDraft?.id === id) {
      providerDraft = undefined;
      providerFocusModel = "";
    }
    await reloadProviders(id);
    expandedModelGroups.add(id);
    render();
    api.ui.toast(t("providers.resyncDone"), "success");
  };

  const saveProvider = async () => {
    const draft = providerDraft;
    if (!draft) return;
    const existing = customProviders.find((provider) => provider.id === draft.id);
    const payload = {
      id: draft.id,
      name: draft.name,
      api: draft.api,
      baseUrl: draft.baseUrl,
      apiKey: draft.apiKey,
      icon: draft.icon,
      models: draft.models,
      // Without this the preset flag never reaches the store, so a provider
      // created from a preset looks hand-written on the next launch — its stale
      // model ids are then never replaced by a probe.
      ...(draft.modelsFromPreset ? { modelsFromPreset: true } : {}),
      contextWindow: draft.contextWindow,
      maxTokens: draft.maxTokens,
      ...(existing
        ? { enabled: existing.enabled, ...(existing.origin ? { origin: existing.origin } : {}) }
        : {}),
    };
    const firstCustom = customProviders.length === 0;
    providerSaving = true;
    providerError = "";
    providerCtl?.setSaving(true);
    let result;
    try {
      result = await api.services.commands.invoke("providers.save", JSON.stringify(payload));
    } catch (error) {
      providerSaving = false;
      providerCtl?.setSaving(false);
      providerError = error instanceof Error ? error.message : String(error);
      render();
      return;
    }
    const data = result?.data;
    if (!data?.ok) {
      providerSaving = false;
      providerCtl?.setSaving(false);
      providerError =
        Array.isArray(data?.errors) && data.errors.length
          ? data.errors.join(" ")
          : t("settings.provider.saveFailed");
      providerCtl?.setError(providerError);
      return;
    }
    providerSaving = false;
    providerDraft = undefined;
    providerFocusModel = "";
    providerError = "";
    await reloadProviders(payload.id);
    expandedModelGroups.add(payload.id);
    render();
    api.ui.toast(t("providers.saved"), "success");
    const firstModel = payload.models?.[0]?.id;
    if (firstCustom && firstModel) {
      void (async () => {
        for (let attempt = 0; attempt < 25; attempt += 1) {
          try {
            await api.services.agent.setModel(payload.id, firstModel);
            return;
          } catch {
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
        }
      })();
    }
  };

  const removeProvider = async (id) => {
    providerResyncing = "";
    if (providerRemoving !== id) {
      providerRemoving = id;
      render();
      return;
    }
    let result;
    try {
      result = await api.services.commands.invoke("providers.remove", JSON.stringify({ id }));
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
      return;
    }
    providerRemoving = "";
    if (!result?.data?.ok) {
      api.ui.toast(result?.data?.errors?.[0] ?? t("settings.provider.saveFailed"), "error");
      render();
      return;
    }
    if (providerDraft?.id === id) {
      providerDraft = undefined;
      providerFocusModel = "";
    }
    await reloadAfterRemoval(id);
    render();
    api.ui.toast(t("providers.removed"), "success");
  };

  const toggleProvider = async (id) => {
    const provider = customProviders.find((entry) => entry.id === id);
    if (!provider) return;
    let result;
    try {
      result = await api.services.commands.invoke(
        "providers.save",
        JSON.stringify({ ...provider, enabled: !provider.enabled }),
      );
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
      return;
    }
    if (!result?.data?.ok) {
      api.ui.toast(result?.data?.errors?.[0] ?? t("settings.provider.saveFailed"), "error");
      return;
    }
    await reloadProviders(id);
    render();
  };

  const bindProviderForm = (scope) => {
    if (!scope || !providerDraft) return;
    providerCtl?.destroy();
    providerCtl = bindProviderEditor(scope, {
      draft: providerDraft,
      t,
      variant: "panel",
      probe: (payload) => api.services.commands.invoke("providers.probe", payload),
      onSave: () => void saveProvider(),
      onPreset: (presetId) => {
        // An empty id is the "custom provider" row: keep the blank form.
        providerDraft = presetId
          ? { ...presetDraft(findPreset(presetId)), mode: "new", presetChosen: true, preset: presetId }
          : { ...createProviderDraft(undefined, "new"), presetChosen: true };
        providerError = "";
        render();
        // The key is the only thing left to do, so land the caret there.
        requestAnimationFrame(() => {
          content.querySelector("[data-pe-apikey]")?.focus();
        });
      },
      onCancel: () => {
        providerDraft = undefined;
        providerFocusModel = "";
        providerError = "";
        render();
      },
      onClose: () => {
        providerDraft = undefined;
        providerFocusModel = "";
        providerError = "";
        render();
      },
    });
  };

  const scanImports = async () => {
    if (importer) {
      importer = undefined;
      render();
      return;
    }
    importer = { status: "scanning", selected: new Set(), enabledSources: new Set() };
    render();
    let scan;
    try {
      scan = await api.services.agent.providerImports();
    } catch (error) {
      importer = {
        status: "error",
        selected: new Set(),
        enabledSources: new Set(),
        error: error instanceof Error ? error.message : String(error),
      };
      render();
      return;
    }
    const taken = new Set(customProviders.map((provider) => provider.id));
    const enabledSources = new Set(
      scan.sources.filter((source) => source.found).map((source) => source.id),
    );
    importer = {
      status: "ready",
      scan,
      enabledSources,
      selected: new Set(
        scan.candidates
          .filter(
            (candidate) =>
              enabledSources.has(candidate.source) && !taken.has(candidate.id),
          )
          .map((candidate) => candidate.id),
      ),
    };
    render();
  };

  const importSelected = async () => {
    if (!importer?.scan) return;
    const chosen = importer.scan.candidates.filter((candidate) =>
      importer.selected.has(candidate.id),
    );
    if (chosen.length === 0) return;
    let result;
    try {
      result = await api.services.commands.invoke(
        "providers.import",
        JSON.stringify({ providers: chosen }),
      );
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
      return;
    }
    if (!result?.data?.ok) {
      api.ui.toast(
        result?.data?.errors?.[0] ?? t("providers.importNothing"),
        "error",
      );
      return;
    }
    const data = result.data;
    importer = undefined;
    await reloadProviders(data.ids?.[0]);
    if (data.ids?.[0]) expandedModelGroups.add(data.ids[0]);
    render();
    api.ui.toast(
      t("providers.importDone", {
        count: data.imported ?? 0,
        skipped: data.skipped ?? 0,
      }),
      "success",
    );
    if (data.first?.provider && data.first?.model) {
      void (async () => {
        for (let attempt = 0; attempt < 25; attempt += 1) {
          try {
            await api.services.agent.setModel(data.first.provider, data.first.model);
            return;
          } catch {
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
        }
      })();
    }
  };

  const bindImporter = () => {
    const panel = content.querySelector('[data-role="importer"]');
    if (!panel || !importer) return;
    bindImportPanel(panel, {
      onClose: () => {
        importer = undefined;
        render();
      },
      onToggle: (id, checked) => {
        if (checked) importer.selected.add(id);
        else importer.selected.delete(id);
        render();
      },
      onToggleSource: (id, checked) => {
        if (checked) importer.enabledSources.add(id);
        else importer.enabledSources.delete(id);
        const enabled = importer.enabledSources;
        const byId = new Map(
          (importer.scan?.candidates ?? []).map((candidate) => [candidate.id, candidate]),
        );
        importer.selected = new Set(
          [...importer.selected].filter((candidateId) => {
            const candidate = byId.get(candidateId);
            return candidate ? enabled.has(candidate.source) : false;
          }),
        );
        if (checked) {
          const taken = new Set(customProviders.map((provider) => provider.id));
          for (const candidate of importer.scan?.candidates ?? []) {
            if (candidate.source === id && !taken.has(candidate.id)) {
              importer.selected.add(candidate.id);
            }
          }
        }
        render();
      },
      onSelectAll: () => {
        const taken = new Set(customProviders.map((provider) => provider.id));
        importer.selected = new Set(
          (importer.scan?.candidates ?? [])
            .filter(
              (candidate) =>
                importer.enabledSources.has(candidate.source) &&
                !taken.has(candidate.id),
            )
            .map((candidate) => candidate.id),
        );
        render();
      },
      onImport: () => void importSelected(),
    });
  };

  const formatContext = (tokens) => {
    if (!tokens) return "";
    if (tokens >= 1_000_000) {
      const millions = tokens / 1_000_000;
      return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`;
    }
    const thousands = tokens / 1000;
    return `${Number.isInteger(thousands) ? thousands : thousands.toFixed(1)}k`;
  };

  const modelRow = (model, editable) => `
    <div class="model-item">
      <button
        class="model-row ${model.active ? "active" : ""}"
        type="button"
        data-provider="${escapeHtml(model.provider)}"
        data-model="${escapeHtml(model.id)}"
        title="${escapeHtml(`${model.provider}/${model.id}`)}"
      >
        <div class="model-main"><div class="model-name">${escapeHtml(model.name)}${capabilityMarks(model, t)}</div><div class="model-id">${escapeHtml(model.provider)}/${escapeHtml(model.id)}</div></div>
        ${
          model.contextWindow
            ? `<span class="model-ctx" title="${escapeHtml(t("providers.contextWindow"))}">${escapeHtml(formatContext(model.contextWindow))}</span>`
            : ""
        }
        ${model.active ? `<span class="pui-tag">${t("settings.defaultModel")}</span>` : ""}
      </button>
      ${
        editable
          ? `<button class="model-edit" type="button" data-edit-model="${escapeHtml(model.id)}" data-edit-provider-id="${escapeHtml(model.provider)}" title="${escapeHtml(t("settings.provider.editLimits"))}" aria-label="${escapeHtml(t("settings.provider.editLimits"))}">${ICONS.sliders}</button>`
          : ""
      }
    </div>`;

  const gatewayKeyForm = () => `
    <form class="gateway-key" data-gateway-form autocomplete="off">
      <label class="gateway-key-label">${t("settings.gatewayKey.label")}
        <input class="gateway-key-input" data-gateway-input type="password" spellcheck="false" autocomplete="new-password" placeholder="${escapeHtml(t("settings.gatewayKey.placeholder"))}" />
      </label>
      <button class="set-inline-btn" type="submit">${t("settings.gatewayKey.save")}</button>
      <button class="set-inline-btn" type="button" data-gateway-cancel>${t("settings.gatewayKey.cancel")}</button>
    </form>
    <p class="gateway-key-note">${t("settings.gatewayKey.note")}</p>
  `;

  const modelGroup = ({ provider, models: groupModels, visible }) => {
    const gateway = provider.id === "workbench" ? data.gateway : undefined;
    const customEntry = customProviders.find((entry) => entry.id === provider.id);
    const custom = Boolean(customEntry);
    const badge = customEntry
      ? customEntry.origin === "pi"
        ? "Pi"
        : customEntry.origin === "opencode"
          ? "opencode"
          : t("settings.provider.local")
      : provider.source;
    const meta = [];
    if (gateway?.baseUrl) {
      meta.push(
        `<span>${t("settings.baseUrl")} ${escapeHtml(gateway.baseUrl)}</span>`,
      );
      const source = gateway.source ?? (gateway.configured ? "stored" : "missing");
      const state =
        source === "missing"
          ? t("settings.missing")
          : source === "local"
            ? t("settings.gatewayKey.source.local")
            : source === "env"
              ? t("settings.gatewayKey.source.env")
              : t("settings.configured");
      meta.push(
        `<span class="${gateway.configured ? "" : "warn"}">${t("settings.credentials")} ${state}</span>`,
      );
      if (source !== "env") {
        meta.push(
          `<button class="set-inline-btn gateway-key-open" type="button" data-gateway-key>${
            source === "missing" ? t("settings.gatewayKey.add") : t("settings.gatewayKey.replace")
          }</button>`,
        );
      }
    } else if (provider.baseUrl) {
      meta.push(`<span title="${escapeHtml(provider.baseUrl)}">${escapeHtml(provider.baseUrl)}</span>`);
    } else if (provider.api) {
      meta.push(`<span>${t("settings.models.api")} ${escapeHtml(provider.api)}</span>`);
    }
    const open = modelQuery.trim() ? true : expandedModelGroups.has(provider.id);
    const countKey =
      groupModels.length === 1 ? "settings.models.count.one" : "settings.models.count.other";
    return `
      <details class="model-group" data-group="${escapeHtml(provider.id)}"${open ? " open" : ""}>
        <summary>
          <span class="model-group-icon">${providerTile(provider, 12)}</span>
          <span class="model-group-name">${escapeHtml(provider.name)}</span>
          <span class="plugin-tag">${escapeHtml(badge)}</span>
          ${provider.active ? `<span class="pui-tag">${t("settings.active")}</span>` : ""}
          <span class="model-group-count">${t(countKey, { count: groupModels.length })}</span>
          ${
            !custom && provider.source === "pi"
              ? `<button class="model-group-edit" type="button" data-adopt-provider="${escapeHtml(provider.id)}" title="${escapeHtml(t("settings.provider.adoptHint"))}" aria-label="${escapeHtml(t("settings.provider.adopt"))}">${ICONS.pencil}</button>`
              : ""
          }
        </summary>
        <div class="model-group-body">
          ${
            custom
              ? `<div class="model-group-actions">
                  ${
                    providerResyncing === provider.id
                      ? `<span class="set-warn-note">${t("providers.resyncWarning")}</span>`
                      : ""
                  }
                  <button class="set-inline-btn" type="button" data-edit-provider="${escapeHtml(provider.id)}">${t("settings.provider.manage")}</button>
                  ${
                    customEntry.origin === "pi" || customEntry.origin === "opencode"
                      ? `<button class="set-inline-btn${providerResyncing === provider.id ? " confirm" : ""}" type="button" data-resync-provider="${escapeHtml(provider.id)}" title="${escapeHtml(t("providers.resyncHint"))}">${providerResyncing === provider.id ? t("providers.resyncConfirm") : t("providers.resync")}</button>`
                      : ""
                  }
                  <button class="set-inline-btn" type="button" data-toggle-provider="${escapeHtml(provider.id)}">${customEntry.enabled === false ? t("providers.enable") : t("providers.disable")}</button>
                  <button class="set-inline-btn danger${providerRemoving === provider.id ? " confirm" : ""}" type="button" data-remove-provider="${escapeHtml(provider.id)}">${providerRemoving === provider.id ? t("settings.provider.removeConfirm") : t("settings.provider.remove")}</button>
                </div>`
              : ""
          }
          ${meta.length > 0 ? `<div class="model-group-meta">${meta.join("")}</div>` : ""}
          ${gateway && gatewayEditing ? gatewayKeyForm() : ""}
          ${
            visible.length === 0
              ? `<div class="model-group-empty">${t("settings.noModels")}</div>`
              : `<div data-role="model-list">${visible.map((model) => modelRow(model, custom)).join("")}</div>`
          }
        </div>
      </details>`;
  };

  const bindModelGroups = () => {
    content.querySelectorAll(".model-group").forEach((group) => {
      group.addEventListener("toggle", () => {
        if (group.open) expandedModelGroups.add(group.dataset.group);
        else expandedModelGroups.delete(group.dataset.group);
      });
    });
    content.querySelectorAll("[data-provider][data-model]").forEach((button) =>
      button.addEventListener("click", async () => {
        try {
          await api.services.agent.setModel(button.dataset.provider, button.dataset.model);
        } catch (error) {
          api.ui.toast(error instanceof Error ? error.message : String(error), "error");
          return;
        }
        models = models.map((model) => ({
          ...model,
          active:
            model.provider === button.dataset.provider && model.id === button.dataset.model,
        }));
        try {
          models = await api.services.agent.models();
        } catch {
          // The switch already succeeded; keep the previous list rather than
          // blanking the page if the catalog refresh fails.
        }
        expandedModelGroups.add(button.dataset.provider);
        render();
        api.ui.toast(t("settings.modelSet", { model: button.dataset.model }), "success");
      }),
    );
    // The drift banner: applying is a deliberate click, dismissing is not a
    // decision about the store at all.
    content.querySelector('[data-action="model-drift-apply"]')?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const result = await api.services.agent.refreshModels({ apply: true });
        const updated = Number(result?.data?.updated ?? 0);
        if (updated > 0) {
          models = await api.services.agent.models();
          api.ui.toast(t("settings.modelDriftApplied", { count: updated }), "success");
        }
      } catch (error) {
        api.ui.toast(error instanceof Error ? error.message : String(error), "error");
      }
      modelProbe.drift = [];
      render();
    });
    content.querySelector('[data-action="model-drift-dismiss"]')?.addEventListener("click", () => {
      // Silenced for this run. The probe still counts as done: the decision was
      // "stop telling me", not "ask again".
      modelProbe.drift = [];
      modelProbe.state = "done";
      render();
    });
    content.querySelectorAll("[data-edit-provider]").forEach((button) =>
      button.addEventListener("click", () => {
        const provider = customProviders.find((entry) => entry.id === button.dataset.editProvider);
        openProviderEditor(provider);
      }),
    );
    content.querySelectorAll("[data-adopt-provider]").forEach((button) =>
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void adoptProvider(button.dataset.adoptProvider);
      }),
    );
    content.querySelectorAll("[data-resync-provider]").forEach((button) =>
      button.addEventListener("click", () => {
        const id = button.dataset.resyncProvider;
        if (providerResyncing !== id) {
          providerResyncing = id;
          render();
          return;
        }
        providerResyncing = "";
        render();
        void resyncProvider(id);
      }),
    );
    content.querySelectorAll("[data-edit-model]").forEach((button) =>
      button.addEventListener("click", () => {
        const provider = customProviders.find(
          (entry) => entry.id === button.dataset.editProviderId,
        );
        openProviderEditor(provider, button.dataset.editModel);
      }),
    );
    content.querySelectorAll("[data-remove-provider]").forEach((button) =>
      button.addEventListener("click", () => void removeProvider(button.dataset.removeProvider)),
    );
    content.querySelectorAll("[data-toggle-provider]").forEach((button) =>
      button.addEventListener("click", () => void toggleProvider(button.dataset.toggleProvider)),
    );
    content.querySelectorAll("[data-gateway-key]").forEach((button) =>
      button.addEventListener("click", () => {
        gatewayEditing = !gatewayEditing;
        render();
        content.querySelector("[data-gateway-input]")?.focus();
      }),
    );
    content.querySelector("[data-gateway-cancel]")?.addEventListener("click", () => {
      gatewayEditing = false;
      render();
    });
    content.querySelector("[data-gateway-form]")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const input = content.querySelector("[data-gateway-input]");
      const submit = event.currentTarget.querySelector('[type="submit"]');
      if (!input || !submit) return;
      void saveGatewayKey(input.value, submit);
    });
    content.querySelector("[data-gateway-form]")?.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      gatewayEditing = false;
      render();
    });
  };

  const renderModelGroups = () => {
    const wrap = content.querySelector('[data-role="model-groups"]');
    if (!wrap) return;
    const groups = visibleModelGroups();
    // "Nothing matched your search" and "you have not added a provider" are
    // different problems with different fixes, and the empty state used to say
    // the first one in both cases — leaving someone with no providers reading a
    // message about their (empty) search box.
    wrap.innerHTML =
      groups.length === 0
        ? `<div class="set-empty">${
            modelQuery.trim()
              ? t("settings.models.noMatch", { query: modelQuery })
              : t("settings.models.noProviders")
          }</div>`
        : groups.map(modelGroup).join("");
    const matched = groups.reduce((sum, group) => sum + group.visible.length, 0);
    const count = content.querySelector('[data-role="model-search-count"]');
    if (count) {
      count.textContent = modelQuery.trim()
        ? t("settings.models.matches", { matched, total: models.length })
        : String(models.length);
    }
    bindModelGroups();
  };

  const renderModels = () => {
    if (providerIntent) {
      const intent = providerIntent;
      providerIntent = "";
      if (intent === "new") {
        providerDraft = createProviderDraft(undefined, "new");
        providerError = "";
      } else if (intent.startsWith("edit:")) {
        const provider = customProviders.find((entry) => entry.id === intent.slice(5));
        if (provider) {
          providerDraft = createProviderDraft(provider, "edit");
          expandedModelGroups.add(provider.id);
        }
      }
    }
    const active = models.find((model) => model.active);
    const providerCount = modelGroups().length;
    const modelCount = (count) =>
      t(count === 1 ? "providers.oneModel" : "providers.models", { count });
    content.innerHTML = `
      <div class="set-page-wide set-models${providerDraft ? " editing" : ""}">
        <div class="set-models-main">
        ${head(t("settings.models.title"), t("settings.models.desc"))}
        <div class="set-block">
          <div class="set-block-head">
            <div class="set-label">${t("settings.models.current")}</div>
          </div>
          <div class="model-current">
            <div class="model-main">
              <div class="model-name">${escapeHtml(active?.name ?? t("settings.noModels"))}${active ? capabilityMarks(active, t) : ""}</div>
              <div class="model-id">${escapeHtml(active ? `${active.provider}/${active.id}` : "")}</div>
            </div>
            ${
              active?.contextWindow
                ? `<span class="model-ctx" title="${escapeHtml(t("providers.contextWindow"))}">${escapeHtml(formatContext(active.contextWindow))}</span>`
                : ""
            }
            ${active ? `<span class="pui-tag">${t("settings.defaultModel")}</span>` : ""}
          </div>
        </div>
        ${
          // Reported, never applied: the saved list is the user's, and a probe is
          // not a licence to rewrite it.
          drift().length > 0
            ? `<div class="set-block model-drift" data-role="model-drift">
                 <div class="model-drift-text">${escapeHtml(
                   t("settings.modelDrift", { count: drift().length }),
                 )}</div>
                 <button type="button" class="pe-btn" data-action="model-drift-apply">${escapeHtml(
                   t("settings.modelDriftApply"),
                 )}</button>
                 <button type="button" class="pe-btn" data-action="model-drift-dismiss">${escapeHtml(
                   t("settings.modelDriftDismiss"),
                 )}</button>
               </div>`
            : ""
        }
        <div class="set-block">
          <div class="set-block-head">
            <div class="set-label">${t("settings.providers", { count: providerCount })}</div>
            <div class="model-toolbar">
              <button class="set-inline-btn" type="button" data-provider-import>${t("providers.import")}</button>
              <button class="set-inline-btn" type="button" data-provider-add>${t("settings.addProvider")}</button>
            </div>
          </div>
          ${
            importer
              ? renderImportPanel({
                  t,
                  status: importer.status,
                  scan: importer.scan,
                  error: importer.error,
                  selected: importer.selected,
                  enabledSources: importer.enabledSources,
                  existing: customProviders.map((provider) => provider.id),
                  modelLabel: modelCount,
                })
              : ""
          }
          <label class="model-search">${ICONS.search}<input data-role="model-search" placeholder="${t("settings.models.search")}" value="${escapeHtml(modelQuery)}" /><span class="model-search-count" data-role="model-search-count"></span></label>
          <div data-role="model-groups"></div>
        </div>
        </div>
        <aside class="set-models-editor" data-role="provider-editor">${providerDraft ? providerForm(providerDraft) : ""}</aside>
      </div>
    `;
    renderModelGroups();
    bindImporter();
    bindProviderForm(content.querySelector('[data-pe-form]'));
    focusProviderModelRow();
    content.querySelector('[data-role="model-search"]')?.addEventListener("input", (event) => {
      modelQuery = event.target.value;
      renderModelGroups();
    });
    content.querySelector("[data-provider-add]")?.addEventListener("click", () => {
      providerDraft = createProviderDraft(undefined, "new");
      providerError = "";
      render();
    });
    content
      .querySelector("[data-provider-import]")
      ?.addEventListener("click", () => void scanImports());
  };

  const renderTools = () => {
    content.innerHTML = `
      ${head(t("settings.tools.title"), t("settings.tools.desc"))}
      <div class="set-block">
        <div class="set-label">${t("settings.agentTools", { count: capabilities.tools.length })}</div>
        ${
          capabilities.tools.length === 0
            ? `<div class="set-empty">${t("settings.noTools")}</div>`
            : `<div class="chip-wrap">${capabilities.tools
                .map((tool) => `<span class="set-chip">${escapeHtml(tool)}</span>`)
                .join("")}</div>`
        }
      </div>
    `;
  };

  const renderRuntime = async () => {
    content.innerHTML = `
      ${head(t("settings.runtimeDeps.title"), t("settings.runtimeDeps.desc"))}
      <div class="set-block"><div class="set-empty">${t("settings.runtimeDeps.loading")}</div></div>
    `;
    let report;
    try {
      report = await api.services.runtime.inspect();
    } catch (error) {
      content.innerHTML = `${head(
        t("settings.runtimeDeps.title"),
        t("settings.runtimeDeps.desc"),
      )}<div class="set-block"><div class="set-empty">${escapeHtml(String(error))}</div></div>`;
      return;
    }
    if (active !== "runtime") return;
    const tools = Array.isArray(report?.tools) ? report.tools : [];
    const missing = tools.filter((tool) => !tool.found);
    const sourceLabel = (source) =>
      t(`settings.runtimeDeps.source.${source ?? "missing"}`);
    const rows = tools
      .map((tool) => {
        const dot = tool.found ? "" : " off";
        // Version sits in its own span so it can truncate: a raw `bash --version`
        // string is long enough to push the row wider than the panel.
        const detail = tool.found
          ? `<span class="set-chip ${tool.source === "bundled" ? "accent" : ""}">${escapeHtml(
              sourceLabel(tool.source),
            )}</span><span class="set-version" title="${escapeHtml(tool.version ?? "")}">${escapeHtml(
              tool.version ?? "—",
            )}</span>`
          : `<span class="set-chip">${escapeHtml(sourceLabel("missing"))}</span>`;
        return `
          <div class="set-row">
            <dt>${escapeHtml(tool.command)}</dt>
            <dd title="${escapeHtml(tool.path ?? tool.command)}">${escapeHtml(
              tool.path ?? t("settings.runtimeDeps.notFound"),
            )}</dd>
            <span class="set-status"><span class="set-dot${dot}"></span>${detail}</span>
          </div>
        `;
      })
      .join("");
    const hint = missing.length
      ? `<div class="set-block">
          <div class="set-label">${t("settings.runtimeDeps.fixLabel")}</div>
          <p class="set-note">${t("settings.runtimeDeps.fixHint")}</p>
        </div>`
      : "";
    content.innerHTML = `
      ${head(t("settings.runtimeDeps.title"), t("settings.runtimeDeps.desc"))}
      <div class="set-block">
        <div class="set-label">${t("settings.runtimeDeps.commands")}</div>
        <dl class="set-rows">${rows}</dl>
        <p class="set-note">${t("settings.runtimeDeps.bundledNote")}</p>
        <p class="set-note">${t("settings.runtimeDeps.bundledDir")} · <code>${escapeHtml(
          report?.bundledDir ?? "—",
        )}</code></p>
      </div>
      ${hint}
    `;
  };

  const renderShortcuts = () => {
    const internal = data.distribution?.hideInternals === true;
    const query = shortcutFilter.trim().toLowerCase();
    const filtered = commands
      .filter((command) => command.palette !== false)
      .filter(
        (command) =>
          !query ||
          `${command.title} ${command.id} ${command.pluginId}`.toLowerCase().includes(query),
      );
    const saveBinding = async (id, binding) => {
      const next = { ...(data.shortcuts ?? {}) };
      if (binding) next[id] = binding;
      else delete next[id];
      try {
        await api.services.settings.set({ shortcuts: next });
        data.shortcuts = next;
        commands = await api.services.commands.list();
        recording = "";
        api.ui.toast(
          binding
            ? t("settings.shortcutSet", { binding })
            : t("settings.shortcutReset"),
          "success",
        );
      } catch (error) {
        api.ui.toast(String(error?.message ?? error), "error");
      }
      render();
    };
    content.innerHTML = `
      ${head(t("settings.shortcuts.title"), t("settings.shortcuts.desc"))}
      <div class="shortcut-filter">${ICONS.search}<input data-role="shortcut-filter" placeholder="${t("settings.filterCommands")}" value="${escapeHtml(shortcutFilter)}" spellcheck="false" /></div>
      ${
        filtered.length === 0
          ? `<div class="set-empty">${t("settings.noCommands", { query: shortcutFilter })}</div>`
          : `<div class="shortcut-table">${filtered
              .map(
                (command) => `
            <div class="shortcut-row">
              <span class="shortcut-title" title="${escapeHtml(command.id)}">${escapeHtml(command.title)}</span>
              <span class="shortcut-key${recording === command.id ? " recording" : ""}${
                !recording && !command.keybinding ? " empty" : ""
              }">${
                recording === command.id
                  ? t("settings.pressKeys")
                  : command.keybinding
                    ? escapeHtml(command.keybinding)
                    : t("settings.unbound")
              }</span>
              <span class="shortcut-plugin">${escapeHtml(
                internal && String(command.pluginId).startsWith("builtin.")
                  ? ""
                  : (command.pluginId ?? ""),
              )}</span>
              <span class="shortcut-actions">
                <button class="shortcut-action" data-bind="${escapeHtml(command.id)}">${recording === command.id ? t("chat.cancel") : t("settings.edit")}</button>
                <button class="shortcut-action" data-reset="${escapeHtml(command.id)}">${t("settings.reset")}</button>
              </span>
            </div>`,
              )
              .join("")}</div>`
      }
    `;
    const input = content.querySelector('[data-role="shortcut-filter"]');
    input.addEventListener("input", () => {
      shortcutFilter = input.value;
      render();
      const next = content.querySelector('[data-role="shortcut-filter"]');
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    });
    content.querySelectorAll("[data-bind]").forEach((button) =>
      button.addEventListener("click", () => {
        if (recording === button.dataset.bind) {
          recording = "";
          render();
          return;
        }
        recording = button.dataset.bind;
        render();
        const capture = (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "Escape") {
            window.removeEventListener("keydown", capture, true);
            recording = "";
            render();
            return;
          }
          if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
          window.removeEventListener("keydown", capture, true);
          const parts = [];
          if (event.metaKey || event.ctrlKey) parts.push("Mod");
          if (event.altKey) parts.push("Alt");
          if (event.shiftKey) parts.push("Shift");
          const key =
            event.key === " " ? "Space" : event.key.length === 1 ? event.key.toUpperCase() : event.key;
          parts.push(key);
          void saveBinding(recording, parts.join("+"));
        };
        window.addEventListener("keydown", capture, true);
      }),
    );
    content.querySelectorAll("[data-reset]").forEach((button) =>
      button.addEventListener("click", () => void saveBinding(button.dataset.reset, "")),
    );
  };

  /**
   * Diagnostics: the errors that used to leave no trace.
   *
   * Every row is expandable and copyable — a stack trace you cannot get out of
   * the app is the same as no stack trace. The privacy line is part of the UI on
   * purpose: this page exists so a user can hand a bug report to the developer,
   * and it should be obvious that handing it over is their decision.
   */
  const renderDiagnostics = async () => {
    let snapshot;
    try {
      snapshot = await api.services.diagnostics.list();
    } catch (error) {
      content.innerHTML = `${head(
        t("settings.diagnostics.title"),
        t("settings.diagnostics.desc"),
      )}<div class="set-block"><div class="set-empty">${escapeHtml(String(error))}</div></div>`;
      return;
    }
    if (active !== "diagnostics") return;

    const entries = Array.isArray(snapshot?.entries) ? snapshot.entries : [];
    const total = typeof snapshot?.total === "number" ? snapshot.total : entries.length;

    const rows = entries.length
      ? [...entries]
          .reverse()
          .map((entry, index) => {
            const context = entry.context
              ? Object.entries(entry.context)
                  .map(([key, value]) => `${escapeHtml(key)}=${escapeHtml(String(value))}`)
                  .join(" ")
              : "";
            const detail = entry.detail
              ? `<details class="diag-detail"><summary>${t("settings.diagnostics.showDetail")}</summary><pre class="diag-pre">${escapeHtml(entry.detail)}</pre></details>`
              : "";
            return `
              <div class="diag-row" data-level="${escapeHtml(entry.level)}">
                <div class="diag-line">
                  <span class="diag-level">${escapeHtml(entry.level)}</span>
                  <span class="diag-source">${escapeHtml(entry.source)}</span>
                  <span class="diag-msg">${escapeHtml(entry.message)}</span>
                  <time class="diag-time">${escapeHtml(String(entry.at).slice(11, 19))}</time>
                </div>
                ${context ? `<div class="diag-context">${context}</div>` : ""}
                ${detail}
              </div>`;
          })
          .join("")
      : `<div class="set-empty">${t("settings.diagnostics.empty")}</div>`;

    content.innerHTML = `
      ${head(t("settings.diagnostics.title"), t("settings.diagnostics.desc"))}
      <div class="set-block">
        <div class="diag-bar">
          <span class="diag-count">${t("settings.diagnostics.count", { count: String(total) })}</span>
          <button type="button" class="set-action" data-diag="copy">${t("settings.diagnostics.copy")}</button>
          <button type="button" class="set-action" data-diag="export">${t("settings.diagnostics.export")}</button>
          <button type="button" class="set-action" data-diag="reload">${t("settings.diagnostics.reload")}</button>
          <button type="button" class="set-action" data-diag="clear">${t("settings.diagnostics.clear")}</button>
        </div>
        <p class="diag-privacy">${t("settings.diagnostics.privacy")}</p>
        <div class="diag-list">${rows}</div>
      </div>
    `;

    const report = async () => {
      try {
        return await api.services.diagnostics.report();
      } catch {
        return "";
      }
    };

    content.querySelectorAll("[data-diag]").forEach((button) => {
      button.addEventListener("click", async () => {
        const action = button.getAttribute("data-diag");
        if (action === "copy") {
          const text = await report();
          await api.ui.clipboard.writeText(text).catch(() => {});
          api.notify(t("settings.diagnostics.copied"), "success");
          return;
        }
        if (action === "export") {
          try {
            const path = await api.services.diagnostics.export();
            api.notify(t("settings.diagnostics.exported", { path }), "success");
          } catch (error) {
            api.notify(String(error), "error");
          }
          return;
        }
        if (action === "clear") {
          await api.services.diagnostics.clear().catch(() => {});
          api.notify(t("settings.diagnostics.cleared"), "success");
          void renderDiagnostics();
          return;
        }
        void renderDiagnostics();
      });
    });
  };

  const renderAbout = () => {
    const distribution = data.distribution ?? { hideInternals: false, author: "wandergis" };
    const internal = distribution.hideInternals === true;
    content.innerHTML = `
      ${head(t("settings.about.title"), t("settings.about.desc"))}
      <div class="set-block">
        <div class="about-author">
          <img class="about-avatar" src="wander-plugin://builtin.settings/assets/author.jpg" alt="WanderGIS" width="52" height="52" />
          <div class="about-sign">
            <span class="about-name">${escapeHtml(distribution.author)}</span>
            <span class="about-role">${t("settings.author")}</span>
          </div>
        </div>
        <dl class="set-rows">
          ${row(t("settings.app"), `WanderPilot ${data.appVersion ?? "0.1.0"}`)}
          ${
            internal
              ? ""
              : `${row(t("settings.piSdk"), data.piVersion ?? "—")}
                 ${row(t("settings.pluginApi"), "1.0")}
                 ${row(t("settings.storage"), t("settings.storageValue"))}`
          }
        </dl>
        ${
          internal
            ? ""
            : `<div class="about-actions">
                 <button class="set-btn" data-open="docs/plugin-api.md">${t("settings.pluginApiRef")}</button>
                 <button class="set-btn" data-open="README.md">${t("settings.readme")}</button>
               </div>`
        }
      </div>
    `;
    content.querySelectorAll("[data-open]").forEach((button) =>
      button.addEventListener("click", () => {
        void api.ui
          .openFile(button.dataset.open)
          .catch((error) => api.ui.toast(String(error), "error"));
      }),
    );
  };

  const render = () => {
    providerCtl?.destroy();
    providerCtl = undefined;
    refreshOpenCombos = null;
    if (active === "network") renderNetwork();
    else if (active === "appearance") renderAppearance();
    else if (active === "models") renderModels();
    else if (active === "tools") renderTools();
    else if (active === "runtime") void renderRuntime();
    else if (active === "diagnostics") void renderDiagnostics();
    else if (active === "diagnostics") void renderDiagnostics();
    else if (active === "shortcuts") renderShortcuts();
    else if (active === "about") renderAbout();
    else renderGeneral();
  };

  void (async () => {
    await load();
    if (data.distribution?.hideInternals === true && active === "runtime") active = "general";
    paintNav();
    render();
  })();

  return () => {
    providerCtl?.destroy();
    providerCtl = undefined;
    offLocale();
    offTheme();
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fmt(value) {
  return value === undefined || value === null ? "—" : String(value);
}
