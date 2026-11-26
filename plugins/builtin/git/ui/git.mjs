import { EN, ZH_CN } from "./locales.mjs";

const ICONS = {
  branch:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="6" cy="5" r="1.6"/><circle cx="6" cy="15" r="1.6"/><circle cx="14" cy="8" r="1.6"/><path d="M6 6.6v6.8M14 9.6c0 2-2.2 2.6-4.2 3.1"/></svg>',
  // Widened to fill the 20 grid: as an arc it carried only 58% of the box while
  // the other two filled ~70%, which read as a smaller icon rather than a
  // different shape.
  refresh:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M16.4 9.2A6.6 6.6 0 1 0 15.6 14"/><path d="M16.6 3.6v5.2h-5.2"/></svg>',
  stage:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 15V5M6.4 8.6 10 5l3.6 3.6"/></svg>',
  unstage:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 5v10M6.4 11.4 10 15l3.6-3.6"/></svg>',
  commit:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="10" cy="10" r="3"/><path d="M2.5 10h4.5M13 10h4.5"/></svg>',
  chevron:
    '<svg viewBox="0 0 20 20" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m8 5 5 5-5 5"/></svg>',
  alert:
    '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 3.4 17 16H3z"/><path d="M10 8v3.2"/></svg>',
  // A branch with a plus: "another checkout of this repository". The plain branch
  // glyph was already used by the branch label right next to this toolbar, so the
  // two were indistinguishable at 13px.
  worktree:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="5.6" cy="5" r="1.7"/><circle cx="5.6" cy="14" r="1.7"/><path d="M5.6 6.7v5.6"/><path d="M5.6 10.4c3.4 0 4.8-1.6 4.8-3.6"/><circle cx="10.4" cy="6.8" r="1.5"/><path d="M15.2 11v4.6M12.9 13.3h4.6"/></svg>',
  // Two glyphs, not one: the row icon says "this entry is a submodule" and the
  // toolbar icon says "add one". Sharing a single shape meant the button carried
  // no hint that it creates anything.
  submodule:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.8" y="3.4" width="14.4" height="13.2" rx="2"/><rect x="6.6" y="7.2" width="6.8" height="5.6" rx="1.2"/><path d="M10 4.6v1.4"/></svg>',
  submoduleAdd:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.9" y="3.6" width="10.2" height="12.6" rx="2"/><rect x="5.9" y="7" width="5.2" height="4.5" rx="1"/><path d="M15.1 11.6v4.6M12.8 13.9h4.6"/></svg>',
  nested:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M6.5 4v5.5a1.5 1.5 0 0 0 1.5 1.5h5.5"/><path d="m11 8.5 2.5 2.5L11 13.5"/></svg>',
  reveal:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 6.2h4.2L9 8h8v7.3H3z"/><path d="M3 8h14"/></svg>',
  trash:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4.5 6h11M8 6V4.4h4V6M6 6l.6 9.4h6.8L14 6"/><path d="M8.6 8.8v4.2M11.4 8.8v4.2"/></svg>',
  update:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M15.5 8.5A5.8 5.8 0 1 0 15 13"/><path d="M15.7 4.8v3.9h-3.9"/></svg>',
  remote:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M6.4 12.8a3 3 0 0 1 .3-6 4.2 4.2 0 0 1 7.9 1.2 2.6 2.6 0 0 1-.5 5.1h-1.3"/><path d="M10 9.6v6.2M7.9 13.7 10 15.8l2.1-2.1"/></svg>',
};

const STYLE = `
[data-pw-ui="git"] { display:flex; flex-direction:column; height:100%; min-height:0; }
[data-pw-ui="git"] .g-head { display:flex; align-items:center; gap:6px; min-height:var(--panel-head-h); padding:0 0 5px; border-bottom:1px solid var(--color-border); }
[data-pw-ui="git"] .g-branch { display:inline-flex; align-items:center; gap:5px; font:600 12px var(--font-mono); color:var(--color-text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="git"] .g-branch svg { color:var(--color-accent); }
[data-pw-ui="git"] .g-track { font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="git"] .g-track .up { color:var(--color-success); }
[data-pw-ui="git"] .g-spacer { flex:1; }
[data-pw-ui="git"] .g-icon-btn { border:1px solid transparent; background:transparent; color:var(--color-text-muted); width:var(--panel-control-size); height:var(--panel-control-size); display:grid; place-items:center; /* UA default is 1px 6px; on a 20px button that leaves 8px for a 13px icon, so it overflowed to the left. */ padding:0; border-radius:5px; cursor:pointer; }
[data-pw-ui="git"] .g-icon-btn:hover { border-color:var(--color-border); color:var(--color-text); background:var(--color-selection); }
[data-pw-ui="git"] .g-icon-btn:disabled { opacity:.3; cursor:default; }
[data-pw-ui="git"] .g-icon-btn:disabled:hover { border-color:transparent; background:transparent; color:var(--color-text-muted); }
/* One place to size the toolbar glyphs. The SVGs carry width/height attributes,
   but a CSS rule here can retune all of them at once instead of editing five
   attribute pairs. 15px in a 20px button reads as an icon; 13px read as a speck. */
[data-pw-ui="git"] .g-icon-btn svg { width:var(--panel-icon-size); height:var(--panel-icon-size); display:block; }
[data-pw-ui="git"] .g-icon-btn.spinning svg { animation:g-spin .8s linear infinite; }
@keyframes g-spin { to { transform:rotate(360deg); } }
[data-pw-ui="git"] .g-commit { display:flex; flex-direction:column; gap:6px; padding:9px 2px 10px; border-bottom:1px solid var(--color-border); }
/* display:flex above outranks the UA rule for [hidden]; this has to win back. */
[data-pw-ui="git"] .g-commit[hidden] { display:none; }
[data-pw-ui="git"] .g-commit textarea { resize:none; min-height:52px; border:1px solid var(--color-border); border-radius:7px; background:var(--color-code-bg); color:var(--color-text); font:11.5px/1.5 var(--font-ui); padding:7px 9px; outline:none; }
[data-pw-ui="git"] .g-commit textarea:focus { border-color:var(--color-accent); }
[data-pw-ui="git"] .g-commit textarea::placeholder { color:var(--color-text-dim); }
[data-pw-ui="git"] .g-commit-row { display:flex; align-items:center; gap:7px; }
[data-pw-ui="git"] .g-hint { font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="git"] .g-btn { margin-left:auto; display:inline-flex; align-items:center; gap:5px; border:1px solid var(--color-border-strong); background:var(--color-panel-raised); color:var(--color-text); font:600 11px var(--font-ui); padding:5px 10px; border-radius:6px; cursor:pointer; }
[data-pw-ui="git"] .g-btn:hover:not(:disabled) { border-color:var(--color-accent); color:var(--color-accent); }
[data-pw-ui="git"] .g-btn:disabled { opacity:.45; cursor:default; }
[data-pw-ui="git"] .g-body { flex:1; min-height:0; overflow:auto; padding:6px 2px 18px; }
[data-pw-ui="git"] .g-group { margin-top:9px; }
[data-pw-ui="git"] .g-group-head { display:flex; align-items:center; gap:7px; padding:3px 4px 5px; font:600 10.5px var(--font-ui); letter-spacing:.09em; text-transform:uppercase; color:var(--color-text-dim); }
[data-pw-ui="git"] .g-group-head .g-count { font:10px var(--font-mono); opacity:.7; }
[data-pw-ui="git"] .g-group-head .g-link { margin-left:auto; border:0; background:transparent; color:var(--color-text-dim); font:10px var(--font-ui); cursor:pointer; padding:2px 4px; border-radius:4px; }
[data-pw-ui="git"] .g-group-head .g-link:hover { color:var(--color-text); background:var(--color-selection); }
[data-pw-ui="git"] .g-group-head .g-link:disabled { opacity:.45; cursor:default; }
[data-pw-ui="git"] .g-files { max-height:260px; overflow:auto; padding-right:2px; }
[data-pw-ui="git"] .g-files::-webkit-scrollbar { width:6px; }
[data-pw-ui="git"] .g-file { border-bottom:1px solid color-mix(in srgb, var(--color-border) 60%, transparent); }
[data-pw-ui="git"] .g-file:last-child { border-bottom:0; }
[data-pw-ui="git"] .g-row { display:flex; align-items:center; gap:7px; width:100%; padding:5px 4px; border:0; background:transparent; color:var(--color-text); cursor:pointer; text-align:left; border-radius:5px; }
[data-pw-ui="git"] .g-row:hover { background:var(--color-selection); }
[data-pw-ui="git"] .g-letter { width:15px; height:15px; display:grid; place-items:center; border-radius:3px; font:700 9px var(--font-mono); flex:none; }
[data-pw-ui="git"] .g-letter.M { color:var(--color-warning); background:color-mix(in srgb, var(--color-warning) 15%, transparent); }
[data-pw-ui="git"] .g-letter.A { color:var(--color-success); background:color-mix(in srgb, var(--color-success) 15%, transparent); }
[data-pw-ui="git"] .g-letter.D { color:var(--color-danger); background:color-mix(in srgb, var(--color-danger) 15%, transparent); }
[data-pw-ui="git"] .g-letter.R, [data-pw-ui="git"] .g-letter.C { color:var(--color-accent); background:var(--color-accent-soft); }
[data-pw-ui="git"] .g-letter.untracked, [data-pw-ui="git"] .g-letter.U { color:var(--color-text-dim); background:var(--color-selection); }
[data-pw-ui="git"] .g-path { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:11.5px var(--font-mono); }
[data-pw-ui="git"] .g-act { flex:none; width:20px; height:20px; display:grid; place-items:center; border:0; background:transparent; color:var(--color-text-dim); border-radius:4px; cursor:pointer; opacity:0; }
[data-pw-ui="git"] .g-row:hover .g-act, [data-pw-ui="git"] .g-act:focus-visible { opacity:1; }
[data-pw-ui="git"] .g-act:hover { color:var(--color-accent); background:var(--color-selection); }
[data-pw-ui="git"] .g-diff { border-top:1px solid var(--color-border); background:var(--color-code-bg); max-height:240px; overflow:auto; padding:6px 0; }
[data-pw-ui="git"] .g-line { display:flex; gap:8px; padding:0 9px; font:11px/1.55 var(--font-mono); white-space:pre; width:max-content; min-width:100%; color:var(--color-text-muted); }
[data-pw-ui="git"] .g-line.add { color:var(--color-success); background:color-mix(in srgb, var(--color-success) 8%, transparent); }
[data-pw-ui="git"] .g-line.del { color:var(--color-danger); background:color-mix(in srgb, var(--color-danger) 8%, transparent); }
[data-pw-ui="git"] .g-line.hunk { color:var(--color-accent); padding-top:5px; padding-bottom:3px; }
[data-pw-ui="git"] .g-line.meta { color:var(--color-text-dim); opacity:.8; }
[data-pw-ui="git"] .g-empty { padding:22px 12px; text-align:center; color:var(--color-text-dim); font-size:11px; line-height:1.55; }
/* Two sentences at one size read as a paragraph. The first line is the state,
   the second is what to do about it. */
[data-pw-ui="git"] .g-empty-title { display:block; color:var(--color-text-muted); }
[data-pw-ui="git"] .g-empty-note { display:block; margin-top:2px; font-size:10.5px; }
[data-pw-ui="git"] .g-empty .g-btn { margin:12px auto 0; }
[data-pw-ui="git"] .g-commit-log { margin-top:12px; border-top:1px solid var(--color-border); padding-top:8px; }
[data-pw-ui="git"] .g-log-item { border-bottom:1px solid color-mix(in srgb, var(--color-border) 55%, transparent); }
[data-pw-ui="git"] .g-log-item:last-child { border-bottom:0; }
[data-pw-ui="git"] .g-log-row { width:100%; display:flex; align-items:baseline; gap:7px; padding:4px; border:0; border-radius:5px; background:transparent; font:11px var(--font-ui); color:var(--color-text-muted); text-align:left; cursor:pointer; }
[data-pw-ui="git"] .g-log-row:hover { background:var(--color-selection); }
[data-pw-ui="git"] .g-log-chevron { flex:none; width:10px; height:10px; display:grid; place-items:center; color:var(--color-text-dim); transition:transform .12s ease; transform:translateY(1px); }
[data-pw-ui="git"] .g-log-item.open .g-log-chevron { transform:translateY(1px) rotate(90deg); color:var(--color-accent); }
[data-pw-ui="git"] .g-log-hash { font:10px var(--font-mono); color:var(--color-accent); flex:none; }
[data-pw-ui="git"] .g-log-subject { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--color-text); }
[data-pw-ui="git"] .g-log-when { font:10.5px var(--font-mono); color:var(--color-text-dim); flex:none; }
[data-pw-ui="git"] .g-log-detail { padding:2px 4px 10px 21px; }
[data-pw-ui="git"] .g-log-meta { font:10.5px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="git"] .g-log-body { margin:5px 0 6px; font:11px/1.55 var(--font-ui); color:var(--color-text-muted); white-space:pre-wrap; }
[data-pw-ui="git"] .g-log-files { display:flex; flex-direction:column; gap:2px; max-height:150px; overflow:auto; margin:6px 0; }
[data-pw-ui="git"] .g-log-file { display:flex; gap:8px; align-items:baseline; font:10.5px var(--font-mono); color:var(--color-text-muted); }
[data-pw-ui="git"] .g-log-path { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="git"] .g-log-plus { color:var(--color-success); }
[data-pw-ui="git"] .g-log-minus { color:var(--color-danger); }
[data-pw-ui="git"] .g-log-diff { max-height:260px; overflow:auto; margin-top:6px; border:1px solid var(--color-border); border-radius:6px; background:var(--color-code-bg); padding:5px 0; }
[data-pw-ui="git"] .g-log-note { padding:10px 12px; color:var(--color-text-dim); font-size:11px; }
[data-pw-ui="git"] .g-head-links { margin-left:auto; display:flex; align-items:center; gap:2px; }
[data-pw-ui="git"] .g-wt, [data-pw-ui="git"] .g-sub { border-bottom:1px solid color-mix(in srgb, var(--color-border) 60%, transparent); }
[data-pw-ui="git"] .g-wt:last-child, [data-pw-ui="git"] .g-sub:last-child { border-bottom:0; }
[data-pw-ui="git"] .g-wt-row, [data-pw-ui="git"] .g-sub-row { align-items:flex-start; padding:6px 4px; }
[data-pw-ui="git"] .g-wt-row.current { cursor:default; }
[data-pw-ui="git"] .g-wt-icon, [data-pw-ui="git"] .g-sub-icon { flex:none; width:16px; height:16px; margin-top:1px; display:grid; place-items:center; color:var(--color-text-dim); }
[data-pw-ui="git"] .g-wt-col, [data-pw-ui="git"] .g-sub-col { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
[data-pw-ui="git"] .g-wt-line, [data-pw-ui="git"] .g-sub-line { display:flex; align-items:center; gap:5px; min-width:0; }
[data-pw-ui="git"] .g-wt-branch { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:600 11.5px var(--font-mono); color:var(--color-text); }
[data-pw-ui="git"] .g-wt-path, [data-pw-ui="git"] .g-sub-meta { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:10.5px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="git"] .g-badge { flex:none; padding:1px 5px; border-radius:999px; background:var(--color-selection); color:var(--color-text-dim); font:9px var(--font-ui); }
[data-pw-ui="git"] .g-badge.accent { color:var(--color-accent); background:var(--color-accent-soft); }
[data-pw-ui="git"] .g-badge.warn { color:var(--color-warning); background:color-mix(in srgb, var(--color-warning) 14%, transparent); }
[data-pw-ui="git"] .g-badge.danger { color:var(--color-danger); background:color-mix(in srgb, var(--color-danger) 14%, transparent); }
[data-pw-ui="git"] .g-dot { flex:none; width:6px; height:6px; border-radius:50%; background:var(--color-warning); }
[data-pw-ui="git"] .g-wt-actions, [data-pw-ui="git"] .g-sub-actions { flex:none; display:flex; gap:2px; opacity:0; }
[data-pw-ui="git"] .g-wt-row:hover .g-wt-actions,
[data-pw-ui="git"] .g-sub-row:hover .g-sub-actions,
[data-pw-ui="git"] .g-wt-actions:focus-within,
[data-pw-ui="git"] .g-sub-actions:focus-within { opacity:1; }
[data-pw-ui="git"] .g-mini { width:var(--panel-control-size); height:var(--panel-control-size); display:grid; place-items:center; border:0; border-radius:4px; background:transparent; color:var(--color-text-dim); cursor:pointer; padding:0; }
[data-pw-ui="git"] .g-mini:hover { color:var(--color-accent); background:var(--color-selection); }
[data-pw-ui="git"] .g-mini:disabled { opacity:.4; cursor:default; }
[data-pw-ui="git"] .g-mini.spin svg { animation:g-spin .8s linear infinite; }
[data-pw-ui="git"] .g-sub-cta { flex:none; padding:3px 7px; border:1px solid var(--color-border-strong); border-radius:5px; background:var(--color-panel-raised); color:var(--color-text); font:600 10px var(--font-ui); cursor:pointer; }
[data-pw-ui="git"] .g-sub-cta:hover:not(:disabled) { border-color:var(--color-accent); color:var(--color-accent); }
[data-pw-ui="git"] .g-sub-cta:disabled { opacity:.45; cursor:default; }
[data-pw-ui="git"] .g-sub-row[data-depth]:not([data-depth="0"]) .g-sub-icon { color:var(--color-text-dim); }
[data-pw-ui="git"] .g-sub-row[data-depth]:not([data-depth="0"]) .g-wt-branch { color:var(--color-text-muted); }
[data-pw-ui="git"] .g-form { display:flex; flex-direction:column; gap:6px; margin:2px 2px 10px; padding:8px; border:1px solid var(--color-border); border-radius:7px; background:var(--color-panel-raised); }
[data-pw-ui="git"] .g-form input, [data-pw-ui="git"] .g-form select { width:100%; box-sizing:border-box; padding:5px 7px; border:1px solid var(--color-border); border-radius:6px; background:var(--color-code-bg); color:var(--color-text); font:11px var(--font-mono); outline:none; }
[data-pw-ui="git"] .g-form input:focus, [data-pw-ui="git"] .g-form select:focus { border-color:var(--color-accent); }
[data-pw-ui="git"] .g-form-note { font:10px var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="git"] .g-form-row { display:flex; align-items:center; gap:6px; }
[data-pw-ui="git"] .g-seg { align-self:flex-start; display:inline-flex; border:1px solid var(--color-border); border-radius:6px; overflow:hidden; }
[data-pw-ui="git"] .g-seg button { border:0; background:transparent; color:var(--color-text-dim); font:11px var(--font-ui); padding:4px 9px; cursor:pointer; }
[data-pw-ui="git"] .g-seg button.active { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="git"] .g-form-btn { padding:4px 9px; border:1px solid var(--color-border-strong); border-radius:6px; background:transparent; color:var(--color-text); font:600 10.5px var(--font-ui); cursor:pointer; }
[data-pw-ui="git"] .g-form-btn.accent { border-color:var(--color-accent); background:var(--color-accent); color:var(--color-accent-contrast); }
[data-pw-ui="git"] .g-form-btn:disabled { opacity:.45; cursor:default; }
[data-pw-ui="git"] .g-confirm { display:flex; flex-direction:column; gap:6px; margin:0 4px 8px; padding:7px 8px; border:1px solid color-mix(in srgb, var(--color-warning) 40%, var(--color-border)); border-radius:6px; background:color-mix(in srgb, var(--color-warning) 7%, transparent); }
[data-pw-ui="git"] .g-confirm p { margin:0; font:10.5px/1.5 var(--font-ui); color:var(--color-text); }
[data-pw-ui="git"] .g-confirm-row { display:flex; justify-content:flex-end; gap:6px; }
[data-pw-ui="git"] .g-confirm .danger { border-color:color-mix(in srgb, var(--color-danger) 55%, var(--color-border)); color:var(--color-danger); }
[data-pw-ui="git"] .g-error { display:flex; align-items:center; gap:7px; margin:8px 2px; padding:8px 9px; border:1px solid color-mix(in srgb, var(--color-danger) 40%, var(--color-border)); border-radius:6px; color:var(--color-danger); font-size:11px; }
`;

const letterOf = (file) => {
  if (file.index === "?") return "?";
  if (file.index === "U" || file.worktree === "U") return "U";
  const code = file.index !== "." && file.index !== " " ? file.index : file.worktree;
  return code === "?" ? "?" : code;
};

const stagedOf = (status) =>
  status.files.filter((file) => file.index !== "." && file.index !== " " && file.index !== "?");
const changedOf = (status) =>
  status.files.filter(
    (file) =>
      file.index === "?" || (file.worktree !== "." && file.worktree !== " "),
  );

function parsePatch(patch) {
  const rows = [];
  for (const raw of patch.split("\n")) {
    if (raw.startsWith("@@")) rows.push({ kind: "hunk", text: raw });
    else if (raw.startsWith("+++") || raw.startsWith("---") || raw.startsWith("diff --git") || raw.startsWith("index "))
      rows.push({ kind: "meta", text: raw });
    else if (raw.startsWith("+")) rows.push({ kind: "add", text: raw.slice(1) });
    else if (raw.startsWith("-")) rows.push({ kind: "del", text: raw.slice(1) });
    else if (raw.startsWith(" ")) rows.push({ kind: "ctx", text: raw.slice(1) });
  }
  return rows;
}

export function mount(root, api) {
  root.dataset.pwUi = "git";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="g-head" data-role="head">
      <span class="g-branch">${ICONS.branch}<span data-role="branch">—</span></span>
      <span class="g-track" data-role="track"></span>
      <span class="g-spacer"></span>
      <button class="g-icon-btn" data-action="add-worktree" title="${t("git.worktree.add")}" aria-label="${t("git.worktree.addAria")}">${ICONS.worktree}</button>
      <button class="g-icon-btn" data-action="add-submodule" title="${t("git.submodule.add")}" aria-label="${t("git.submodule.addAria")}">${ICONS.submoduleAdd}</button>
      <button class="g-icon-btn" data-action="refresh" title="${t("git.refresh")}" aria-label="${t("git.refreshAria")}">${ICONS.refresh}</button>
    </div>
    <div class="g-commit">
      <textarea data-role="message" placeholder="${t("git.commitMessage")}" spellcheck="false"></textarea>
      <div class="g-commit-row">
        <span class="g-hint" data-role="hint">${t("git.stageHint")}</span>
        <button class="g-btn" data-action="commit" disabled>${ICONS.commit}<span>${t("git.commit")}</span></button>
      </div>
    </div>
    <div class="g-body" data-role="body"></div>
  `;

  const branchEl = root.querySelector('[data-role="branch"]');
  const trackEl = root.querySelector('[data-role="track"]');
  const body = root.querySelector('[data-role="body"]');
  const commitBox = root.querySelector(".g-commit");
  const message = root.querySelector('[data-role="message"]');
  const hint = root.querySelector('[data-role="hint"]');
  const commitButton = root.querySelector('[data-action="commit"]');
  const refreshButton = root.querySelector('[data-action="refresh"]');
  const worktreeButton = root.querySelector('[data-action="add-worktree"]');
  const submoduleButton = root.querySelector('[data-action="add-submodule"]');

  let status = { repo: true, ahead: 0, behind: 0, files: [] };
  let commits = [];
  /** @type {Array<Record<string, any>>} */
  let worktrees = [];
  /** @type {Array<Record<string, any>>} */
  let submodules = [];
  let branches = [];
  /** @type {{ mode: "new" | "branch", name: string, branch: string } | null} */
  let worktreeForm = null;
  /** @type {{ url: string, path: string, branch: string } | null} */
  let submoduleForm = null;
  let pendingRemove = "";
  let remoteConfirm = "";
  let busyAction = "";
  let expanded = new Set();
  let openCommits = new Set();
  const commitCache = new Map();
  let loading = false;
  let error = "";
  let disposed = false;
  let timer;

  const staged = () => stagedOf(status);
  const changed = () => changedOf(status);

  const renderHead = () => {
    branchEl.textContent =
      status.branch ?? (status.repo ? t("git.noCommits") : t("git.noRepository"));
    const track = [];
    if (status.ahead) track.push(`<span class="up">↑${status.ahead}</span>`);
    if (status.behind) track.push(`↓${status.behind}`);
    trackEl.innerHTML = track.join(" ");
    refreshButton.classList.toggle("spinning", loading);
    worktreeButton.disabled = !status.repo || loading;
    submoduleButton.disabled = !status.repo || loading;
    commitButton.disabled = loading || staged().length === 0 || !message.value.trim();
    hint.textContent =
      staged().length === 0
        ? t("git.stageHint")
        : t(staged().length === 1 ? "git.stagedCount.one" : "git.stagedCount.other", {
            count: staged().length,
          });
  };

  const tailPath = (path, count = 2) => {
    const parts = String(path ?? "")
      .split("/")
      .filter(Boolean);
    return parts.slice(-count).join("/") || String(path ?? "");
  };

  /** Remote urls keep host/owner/repo; local remotes collapse to the folder. */
  const shortUrl = (url) => {
    const text = String(url ?? "").trim();
    if (!text) return "";
    const cleaned = text.replace(/^[a-z+]+:\/\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    const local = /^([/~.]|[A-Za-z]:[\\/])/.test(text);
    return local ? tailPath(cleaned, 1) : cleaned;
  };

  const friendlyGitError = (cause) => {
    const text = cause instanceof Error ? cause.message : String(cause);
    const inUse = text.match(/already checked out at (.+)/);
    if (inUse) return t("git.worktree.branchInUse", { path: inUse[1].trim() });
    const folder = text.match(/Worktree folder already exists: (.+)/);
    if (folder) return t("git.worktree.existsFolder", { path: folder[1].trim() });
    const branch = text.match(/Branch (.+) already exists/);
    if (branch) return t("git.worktree.existsBranch", { branch: branch[1].trim() });
    const missing = text.match(/Branch (.+) does not exist/);
    if (missing) return t("git.worktree.missingBranch", { branch: missing[1].trim() });
    if (text.includes("detached HEAD")) return t("git.worktree.detachedError");
    return text;
  };

  const badge = (label, tone = "") => {
    const span = document.createElement("span");
    span.className = `g-badge${tone ? ` ${tone}` : ""}`;
    span.textContent = label;
    return span;
  };

  const miniButton = (icon, title, onClick) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "g-mini";
    button.title = title;
    button.setAttribute("aria-label", title);
    button.innerHTML = icon;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      onClick(button);
    });
    return button;
  };

  const textLink = (label, onClick, options = {}) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "g-link";
    button.textContent = label;
    if (options.testid) button.dataset.testid = options.testid;
    button.disabled = Boolean(options.disabled);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      onClick(button);
    });
    return button;
  };

  const formButton = (label, onClick, options = {}) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `g-form-btn${options.accent ? " accent" : ""}${options.danger ? " danger" : ""}`;
    button.textContent = label;
    if (options.testid) button.dataset.testid = options.testid;
    button.disabled = Boolean(options.disabled);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      onClick(button);
    });
    return button;
  };

  const field = (options) => {
    const input = document.createElement("input");
    input.type = "text";
    input.spellcheck = false;
    input.placeholder = options.placeholder ?? "";
    input.value = options.value ?? "";
    if (options.field) input.dataset.field = options.field;
    if (options.testid) input.dataset.testid = options.testid;
    input.setAttribute("aria-label", options.placeholder ?? options.field ?? "");
    input.addEventListener("input", () => options.onInput?.(input.value));
    return input;
  };

  const sectionHead = (label, count, links = []) => {
    const head = document.createElement("div");
    head.className = "g-group-head";
    const title = document.createElement("span");
    title.className = "g-title";
    title.textContent = label;
    const total = document.createElement("span");
    total.className = "g-count";
    total.textContent = String(count);
    head.append(title, total);
    if (links.length > 0) {
      const wrap = document.createElement("span");
      wrap.className = "g-head-links";
      for (const link of links) wrap.append(link);
      head.append(wrap);
    }
    return head;
  };

  const focusField = (name) => {
    requestAnimationFrame(() => {
      body.querySelector(`[data-field="${name}"]`)?.focus();
    });
  };

  const renderWorktreeForm = () => {
    const form = worktreeForm;
    if (!form) return document.createElement("div");
    const card = document.createElement("div");
    card.className = "g-form";
    card.dataset.testid = "worktree-form";

    const segment = document.createElement("div");
    segment.className = "g-seg";
    for (const mode of ["new", "branch"]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = form.mode === mode ? "active" : "";
      button.textContent = t(
        mode === "new" ? "git.worktree.newBranch" : "git.worktree.existingBranch",
      );
      button.addEventListener("click", () => {
        form.mode = mode;
        renderBody();
        focusField(mode === "new" ? "wt-name" : "wt-branch");
      });
      segment.append(button);
    }
    card.append(segment);

    if (form.mode === "new") {
      card.append(
        field({
          field: "wt-name",
          value: form.name,
          placeholder: t("git.worktree.namePlaceholder"),
          onInput: (value) => {
            form.name = value;
          },
        }),
      );
      const note = document.createElement("div");
      note.className = "g-form-note";
      note.textContent = t("git.worktree.newHint");
      card.append(note);
    } else if (branches.length === 0) {
      const note = document.createElement("div");
      note.className = "g-form-note";
      note.textContent = t("git.worktree.noBranches");
      card.append(note);
    } else {
      const select = document.createElement("select");
      select.dataset.field = "wt-branch";
      for (const branch of branches) {
        const option = document.createElement("option");
        option.value = branch;
        option.textContent = branch;
        select.append(option);
      }
      select.value = branches.includes(form.branch) ? form.branch : branches[0];
      form.branch = select.value;
      select.addEventListener("change", () => {
        form.branch = select.value;
      });
      card.append(select);
      const note = document.createElement("div");
      note.className = "g-form-note";
      note.textContent = t("git.worktree.branchHint");
      card.append(note);
    }

    const actions = document.createElement("div");
    actions.className = "g-form-row";
    const spacer = document.createElement("span");
    spacer.className = "g-spacer";
    actions.append(
      spacer,
      formButton(t("git.worktree.cancel"), () => {
        worktreeForm = null;
        renderBody();
      }),
      formButton(t("git.worktree.create"), () => void submitWorktree(), {
        accent: true,
        disabled: busyAction === "wt:add" || (form.mode === "branch" && branches.length === 0),
        testid: "worktree-create",
      }),
    );
    card.append(actions);
    return card;
  };

  const submitWorktree = async () => {
    const form = worktreeForm;
    if (!form) return;
    busyAction = "wt:add";
    renderBody();
    try {
      const result =
        form.mode === "branch"
          ? await api.services.git.addWorktree({ branch: form.branch })
          : await api.services.git.addWorktree({ name: form.name });
      worktreeForm = null;
      branches = [];
      api.ui.toast(t("git.worktree.created", { branch: result.branch }), "success");
      worktrees = await api.services.git.worktrees();
    } catch (cause) {
      api.ui.toast(friendlyGitError(cause), "error");
    } finally {
      busyAction = "";
      renderBody();
    }
  };

  const switchWorktree = async (tree) => {
    if (tree.current || tree.prunable) return;
    try {
      await api.services.workspace.switch(tree.path);
    } catch (cause) {
      api.ui.toast(friendlyGitError(cause), "error");
    }
  };

  const removeWorktree = async (tree) => {
    busyAction = `wt:remove:${tree.path}`;
    renderBody();
    try {
      worktrees = await api.services.git.removeWorktree(tree.path, Boolean(tree.dirty));
      pendingRemove = "";
      api.ui.toast(
        t("git.worktree.removed", { branch: tree.branch || tailPath(tree.path) }),
        "success",
      );
    } catch (cause) {
      api.ui.toast(friendlyGitError(cause), "error");
    } finally {
      busyAction = "";
      renderBody();
    }
  };

  const pruneWorktrees = async () => {
    busyAction = "wt:prune";
    renderBody();
    try {
      worktrees = await api.services.git.pruneWorktrees();
    } catch (cause) {
      api.ui.toast(friendlyGitError(cause), "error");
    } finally {
      busyAction = "";
      renderBody();
    }
  };

  const worktreeRow = (tree) => {
    const wrap = document.createElement("div");
    wrap.className = "g-wt";
    const row = document.createElement("div");
    row.className = `g-row g-wt-row${tree.current ? " current" : ""}`;
    row.dataset.path = tree.path;
    row.dataset.testid = "worktree-row";
    row.title = tree.current
      ? tree.path
      : t("git.worktree.openHint", { path: tree.path });
    if (!tree.current && !tree.prunable) {
      row.setAttribute("role", "button");
      row.tabIndex = 0;
      row.addEventListener("click", () => void switchWorktree(tree));
      row.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          void switchWorktree(tree);
        }
      });
    }

    const icon = document.createElement("span");
    icon.className = "g-wt-icon";
    icon.innerHTML = ICONS.branch;
    const column = document.createElement("span");
    column.className = "g-wt-col";
    const line = document.createElement("span");
    line.className = "g-wt-line";
    const branch = document.createElement("span");
    branch.className = "g-wt-branch";
    branch.textContent = tree.branch || t("git.worktree.detached");
    line.append(branch);
    if (tree.current) line.append(badge(t("git.worktree.current"), "accent"));
    if (tree.main) line.append(badge(t("git.worktree.main")));
    if (tree.detached) line.append(badge(t("git.worktree.detached")));
    if (tree.locked) line.append(badge(t("git.worktree.locked")));
    if (tree.prunable) line.append(badge(t("git.worktree.prunable"), "warn"));
    if (tree.dirty) {
      const dot = document.createElement("span");
      dot.className = "g-dot";
      dot.title = t("git.worktree.dirty");
      line.append(dot);
    }
    const path = document.createElement("span");
    path.className = "g-wt-path";
    path.textContent = tailPath(tree.path);
    column.append(line, path);
    row.append(icon, column);

    const actions = document.createElement("span");
    actions.className = "g-wt-actions";
    actions.append(
      miniButton(ICONS.reveal, t("git.worktree.reveal"), () => {
        void api.services.files
          .openExternal(tree.path)
          .catch((cause) => api.ui.toast(friendlyGitError(cause), "error"));
      }),
    );
    if (!tree.main) {
      const remove = miniButton(ICONS.trash, t("git.worktree.remove"), () => {
        pendingRemove = tree.path;
        renderBody();
      });
      remove.dataset.testid = "worktree-remove";
      actions.append(remove);
    }
    row.append(actions);
    wrap.append(row);

    if (pendingRemove === tree.path) {
      const confirm = document.createElement("div");
      confirm.className = "g-confirm";
      confirm.dataset.testid = "worktree-confirm";
      const text = document.createElement("p");
      text.textContent = tree.dirty
        ? t("git.worktree.removeDirty", { branch: tree.branch || tailPath(tree.path) })
        : t("git.worktree.removeConfirm", { branch: tree.branch || tailPath(tree.path) });
      const buttons = document.createElement("div");
      buttons.className = "g-confirm-row";
      buttons.append(
        formButton(t("git.worktree.cancel"), () => {
          pendingRemove = "";
          renderBody();
        }),
        formButton(
          t("git.worktree.remove"),
          () => void removeWorktree(tree),
          { danger: true, disabled: busyAction === `wt:remove:${tree.path}` },
        ),
      );
      confirm.append(text, buttons);
      wrap.append(confirm);
    }
    return wrap;
  };

  const worktreeSection = () => {
    const section = document.createElement("section");
    section.className = "g-group";
    section.dataset.testid = "worktrees";
    const links = [];
    if (worktrees.some((tree) => tree.prunable)) {
      links.push(
        textLink(t("git.worktree.prune"), () => void pruneWorktrees(), {
          disabled: busyAction === "wt:prune",
        }),
      );
    }
    section.append(sectionHead(t("git.worktrees"), worktrees.length, links));
    for (const tree of worktrees) section.append(worktreeRow(tree));
    return section;
  };

  const updateSubmodules = async (paths, busyKey, message) => {
    busyAction = busyKey;
    renderBody();
    try {
      submodules = await api.services.git.updateSubmodules(paths);
      api.ui.toast(message, "success");
    } catch (cause) {
      api.ui.toast(friendlyGitError(cause), "error");
    } finally {
      busyAction = "";
      renderBody();
    }
  };

  const syncSubmodules = async () => {
    busyAction = "sub:sync";
    renderBody();
    try {
      submodules = await api.services.git.syncSubmodules();
      api.ui.toast(t("git.submodule.synced"), "success");
    } catch (cause) {
      api.ui.toast(friendlyGitError(cause), "error");
    } finally {
      busyAction = "";
      renderBody();
    }
  };

  const updateSubmodulesRemote = async (path) => {
    remoteConfirm = "";
    busyAction = `sub:remote:${path}`;
    renderBody();
    try {
      submodules = await api.services.git.updateSubmodulesRemote([path]);
      api.ui.toast(t("git.submodule.remoteUpdated"), "success");
    } catch (cause) {
      api.ui.toast(friendlyGitError(cause), "error");
    } finally {
      busyAction = "";
      renderBody();
    }
  };

  const submoduleRow = (mod) => {
    const wrap = document.createElement("div");
    wrap.className = "g-sub";
    const row = document.createElement("div");
    row.className = "g-row g-sub-row";
    row.dataset.path = mod.path;
    row.dataset.depth = String(mod.depth);
    row.dataset.testid = "submodule-row";
    row.title = t("git.submodule.revealHint", { path: mod.path });
    row.setAttribute("role", "button");
    row.tabIndex = 0;
    const reveal = () => {
      void api.services.files
        .openExternal(mod.path)
        .catch((cause) => api.ui.toast(friendlyGitError(cause), "error"));
    };
    row.addEventListener("click", reveal);
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        reveal();
      }
    });

    const icon = document.createElement("span");
    icon.className = "g-sub-icon";
    icon.innerHTML = mod.depth > 0 ? ICONS.nested : ICONS.submodule;
    const column = document.createElement("span");
    column.className = "g-sub-col";
    const line = document.createElement("span");
    line.className = "g-sub-line";
    const path = document.createElement("span");
    path.className = "g-wt-branch";
    path.textContent = mod.path;
    line.append(path);
    if (!mod.initialized) line.append(badge(t("git.submodule.uninitialized"), "warn"));
    if (mod.conflict) line.append(badge(t("git.submodule.conflict"), "danger"));
    if (mod.modified) line.append(badge(t("git.submodule.modified"), "accent"));
    if (mod.nested) line.append(badge(t("git.submodule.nested", { count: mod.nested })));
    if (mod.dirty) {
      const dot = document.createElement("span");
      dot.className = "g-dot";
      dot.title = t("git.submodule.dirty");
      line.append(dot);
    }
    const meta = document.createElement("span");
    meta.className = "g-sub-meta";
    meta.textContent = [mod.shortSha, mod.describe || mod.branch, shortUrl(mod.url)]
      .filter(Boolean)
      .join(" · ");
    meta.title = [mod.url, mod.describe || mod.branch, mod.sha].filter(Boolean).join(" · ");
    column.append(line, meta);
    row.append(icon, column);

    const busy = busyAction === `sub:${mod.path}`;
    const busyRemote = busyAction === `sub:remote:${mod.path}`;
    if (!mod.initialized || mod.conflict) {
      const cta = document.createElement("button");
      cta.type = "button";
      cta.className = "g-sub-cta";
      cta.textContent = busy
        ? t("git.submodule.working")
        : t(mod.conflict ? "git.submodule.repair" : "git.submodule.init");
      cta.disabled = busy;
      cta.dataset.testid = "submodule-init";
      cta.addEventListener("click", (event) => {
        event.stopPropagation();
        void updateSubmodules([mod.path], `sub:${mod.path}`, t("git.submodule.updated"));
      });
      row.append(cta);
    } else {
      const actions = document.createElement("span");
      actions.className = "g-sub-actions";
      const update = miniButton(ICONS.update, t("git.submodule.update"), () => {
        void updateSubmodules([mod.path], `sub:${mod.path}`, t("git.submodule.updated"));
      });
      update.classList.toggle("spin", busy);
      update.disabled = busy;
      const remote = miniButton(ICONS.remote, t("git.submodule.remote"), () => {
        remoteConfirm = mod.path;
        renderBody();
      });
      remote.dataset.testid = "submodule-remote";
      remote.classList.toggle("spin", busyRemote);
      remote.disabled = busy || busyRemote;
      actions.append(
        update,
        remote,
        miniButton(ICONS.reveal, t("git.submodule.reveal"), () => {
          void api.services.files
            .openExternal(mod.path)
            .catch((cause) => api.ui.toast(friendlyGitError(cause), "error"));
        }),
      );
      row.append(actions);
    }
    wrap.append(row);

    if (remoteConfirm === mod.path) {
      const confirm = document.createElement("div");
      confirm.className = "g-confirm";
      confirm.dataset.testid = "submodule-remote-confirm";
      const text = document.createElement("p");
      text.textContent = t("git.submodule.remoteConfirm", {
        path: mod.path,
        sha: mod.shortSha,
      });
      confirm.append(text);
      if (mod.nested) {
        const nested = document.createElement("p");
        nested.textContent = t("git.submodule.remoteNested", { count: mod.nested });
        confirm.append(nested);
      }
      if (mod.dirty) {
        const warn = document.createElement("p");
        warn.textContent = t("git.submodule.remoteDirty");
        confirm.append(warn);
      }
      const buttons = document.createElement("div");
      buttons.className = "g-confirm-row";
      buttons.append(
        formButton(t("git.worktree.cancel"), () => {
          remoteConfirm = "";
          renderBody();
        }),
        formButton(
          t("git.submodule.remoteApply"),
          () => void updateSubmodulesRemote(mod.path),
          { accent: true, testid: "submodule-remote-apply" },
        ),
      );
      confirm.append(buttons);
      wrap.append(confirm);
    }
    return wrap;
  };

  const submoduleSection = () => {
    const section = document.createElement("section");
    section.className = "g-group";
    section.dataset.testid = "submodules";
    const updatingAll = busyAction === "sub:all";
    section.append(
      sectionHead(t("git.submodules"), submodules.length, [
        textLink(
          updatingAll ? t("git.submodule.working") : t("git.submodule.updateAll"),
          () =>
            void updateSubmodules(undefined, "sub:all", t("git.submodule.updatedAll")),
          { disabled: Boolean(busyAction), testid: "submodule-update-all" },
        ),
        textLink(t("git.submodule.sync"), () => void syncSubmodules(), {
          disabled: Boolean(busyAction),
        }),
      ]),
    );
    for (const mod of submodules) section.append(submoduleRow(mod));
    return section;
  };

  const renderSubmoduleForm = () => {
    const form = submoduleForm;
    if (!form) return document.createElement("div");
    const card = document.createElement("div");
    card.className = "g-form";
    card.dataset.testid = "submodule-form";
    card.append(
      field({
        field: "sub-url",
        value: form.url,
        placeholder: t("git.submodule.urlPlaceholder"),
        testid: "submodule-url",
        onInput: (value) => {
          form.url = value;
        },
      }),
      field({
        field: "sub-path",
        value: form.path,
        placeholder: t("git.submodule.pathPlaceholder"),
        testid: "submodule-path",
        onInput: (value) => {
          form.path = value;
        },
      }),
      field({
        field: "sub-branch",
        value: form.branch,
        placeholder: t("git.submodule.branchPlaceholder"),
        onInput: (value) => {
          form.branch = value;
        },
      }),
    );
    const note = document.createElement("div");
    note.className = "g-form-note";
    note.textContent = t("git.submodule.addHint");
    card.append(note);
    const actions = document.createElement("div");
    actions.className = "g-form-row";
    const spacer = document.createElement("span");
    spacer.className = "g-spacer";
    actions.append(
      spacer,
      formButton(t("git.worktree.cancel"), () => {
        submoduleForm = null;
        renderBody();
      }),
      formButton(t("git.submodule.addConfirm"), () => void submitSubmodule(), {
        accent: true,
        disabled: busyAction === "sub:add",
        testid: "submodule-add-confirm",
      }),
    );
    card.append(actions);
    return card;
  };

  const submitSubmodule = async () => {
    const form = submoduleForm;
    if (!form) return;
    busyAction = "sub:add";
    renderBody();
    try {
      submodules = await api.services.git.addSubmodule({
        url: form.url,
        path: form.path,
        branch: form.branch,
      });
      submoduleForm = null;
      api.ui.toast(t("git.submodule.added"), "success");
    } catch (cause) {
      api.ui.toast(friendlyGitError(cause), "error");
    } finally {
      busyAction = "";
      renderBody();
    }
  };

  const renderBody = () => {
    body.replaceChildren();
    if (error) {
      const box = document.createElement("div");
      box.className = "g-error";
      box.innerHTML = `${ICONS.alert}<span></span>`;
      box.querySelector("span").textContent = error;
      body.append(box);
    }
    // A workspace that is not a repository has no branch to commit to; showing
    // the message box and a disabled Commit button asks the user to fill in a
    // form that cannot work.
    commitBox.hidden = !status.repo;
    if (!status.repo) {
      const empty = document.createElement("div");
      empty.className = "g-empty";
      empty.innerHTML = `<span class="g-empty-title"></span><span class="g-empty-note"></span>`;
      empty.querySelector(".g-empty-title").textContent = t("git.notRepoTitle");
      empty.querySelector(".g-empty-note").textContent = t("git.notRepoNote");
      const init = document.createElement("button");
      init.type = "button";
      init.className = "g-btn";
      init.textContent = t("git.init");
      init.dataset.action = "init";
      init.addEventListener("click", async () => {
        init.disabled = true;
        try {
          status = await api.services.git.init();
          error = "";
          await refresh();
        } catch (cause) {
          init.disabled = false;
          api.ui.toast(cause instanceof Error ? cause.message : String(cause), "error");
        }
      });
      empty.append(init);
      body.append(empty);
      return;
    }
    if (worktreeForm) body.append(renderWorktreeForm());
    if (submoduleForm) body.append(renderSubmoduleForm());

    if (staged().length === 0 && changed().length === 0) {
      const clean = document.createElement("div");
      clean.className = "g-empty";
      clean.textContent = loading ? t("git.reading") : t("git.clean");
      body.append(clean);
    }

    if (staged().length > 0) {
      body.append(
        group(t("git.staged"), staged(), {
          action: "unstage-all",
          label: t("git.unstageAll"),
          icon: ICONS.unstage,
          stagedList: staged(),
        }),
      );
    }
    if (changed().length > 0) {
      body.append(
        group(t("git.changes"), changed(), {
          action: "stage-all",
          label: t("git.stageAll"),
          icon: ICONS.stage,
          stagedList: changed(),
        }),
      );
    }

    if (worktrees.length > 1) body.append(worktreeSection());
    if (submodules.length > 0) body.append(submoduleSection());

    if (commits.length > 0) {
      const log = document.createElement("div");
      log.className = "g-commit-log";
      const head = document.createElement("div");
      head.className = "g-group-head";
      head.textContent = t("git.recentCommits");
      log.append(head);
      for (const commit of commits) {
        log.append(commitRow(commit));
      }
      body.append(log);
    }
  };

  const commitRow = (commit) => {
    const item = document.createElement("div");
    item.className = "g-log-item";
    const row = document.createElement("button");
    row.type = "button";
    row.className = "g-log-row";
    row.title = `${commit.author} · ${commit.when}`;
    row.innerHTML = `<span class="g-log-chevron">${ICONS.chevron}</span><span class="g-log-hash"></span><span class="g-log-subject"></span><span class="g-log-when"></span>`;
    row.querySelector(".g-log-hash").textContent = commit.hash;
    row.querySelector(".g-log-subject").textContent = commit.subject;
    row.querySelector(".g-log-when").textContent = commit.when;
    const detail = document.createElement("div");
    detail.className = "g-log-detail";
    detail.hidden = true;
    item.append(row, detail);

    const setOpen = (next) => {
      row.setAttribute("aria-expanded", String(next));
      item.classList.toggle("open", next);
      detail.hidden = !next;
      if (next) openCommits.add(commit.hash);
      else openCommits.delete(commit.hash);
    };
    setOpen(openCommits.has(commit.hash));

    const load = async () => {
      const cached = commitCache.get(commit.hash);
      if (cached) return cached;
      const loaded = await api.services.git.commitDetail(commit.hash);
      commitCache.set(commit.hash, loaded);
      return loaded;
    };

    row.addEventListener("click", async () => {
      if (!detail.hidden) {
        setOpen(false);
        return;
      }
      setOpen(true);
      if (detail.dataset.ready === "true") return;
      detail.textContent = t("git.loadingCommit");
      try {
        const loaded = await load();
        if (detail.hidden) return;
        paintCommit(detail, loaded);
        detail.dataset.ready = "true";
      } catch (cause) {
        detail.textContent = cause instanceof Error ? cause.message : String(cause);
      }
    });
    return item;
  };

  const paintCommit = (host, commit) => {
    host.replaceChildren();
    const meta = document.createElement("div");
    meta.className = "g-log-meta";
    meta.textContent = `${commit.author} · ${commit.when} · ${commit.fullHash.slice(0, 12)}`;
    host.append(meta);
    if (commit.body) {
      const bodyText = document.createElement("div");
      bodyText.className = "g-log-body";
      bodyText.textContent = commit.body;
      host.append(bodyText);
    }
    if (commit.files.length > 0) {
      const files = document.createElement("div");
      files.className = "g-log-files";
      for (const file of commit.files) {
        const line = document.createElement("div");
        line.className = "g-log-file";
        line.innerHTML = `<span class="g-log-path"></span><span class="g-log-plus"></span><span class="g-log-minus"></span>`;
        line.querySelector(".g-log-path").textContent = file.path;
        line.querySelector(".g-log-plus").textContent = file.additions === null ? "bin" : `+${file.additions}`;
        line.querySelector(".g-log-minus").textContent =
          file.deletions === null ? "" : `-${file.deletions}`;
        files.append(line);
      }
      host.append(files);
    }
    const rows = parsePatch(commit.patch);
    if (rows.length === 0) {
      const note = document.createElement("div");
      note.className = "g-log-note";
      note.textContent = t("git.noCommitDiff");
      host.append(note);
      return;
    }
    const diff = document.createElement("div");
    diff.className = "g-log-diff";
    const shown = rows.slice(0, 1200);
    for (const entry of shown) {
      const line = document.createElement("div");
      line.className = `g-line ${entry.kind}`;
      line.textContent = entry.text;
      diff.append(line);
    }
    if (rows.length > shown.length) {
      const more = document.createElement("div");
      more.className = "g-line meta";
      more.textContent = `… ${rows.length - shown.length} more lines`;
      diff.append(more);
    }
    host.append(diff);
  };

  const group = (label, files, options) => {
    const section = document.createElement("section");
    section.className = "g-group";
    const head = document.createElement("div");
    head.className = "g-group-head";
    head.innerHTML = `<span class="g-title"></span><span class="g-count"></span>`;
    head.querySelector(".g-title").textContent = label;
    head.querySelector(".g-count").textContent = String(files.length);
    const link = document.createElement("button");
    link.type = "button";
    link.className = "g-link";
    link.textContent = options.label;
    link.dataset.action = options.action;
    link.addEventListener("click", () => void bulk(link, options));
    head.append(link);
    section.append(head);
    const list = document.createElement("div");
    list.className = "g-files";
    for (const file of files) list.append(fileRow(file));
    section.append(list);
    return section;
  };

  const fileRow = (file) => {
    const wrap = document.createElement("div");
    wrap.className = "g-file";
    const row = document.createElement("div");
    row.className = "g-row";
    row.dataset.path = file.path;
    const letter = document.createElement("span");
    const code = letterOf(file);
    letter.className = `g-letter ${code === "?" ? "untracked" : code}`;
    letter.textContent = code;
    const path = document.createElement("span");
    path.className = "g-path";
    path.textContent = file.path;
    const action = document.createElement("button");
    action.type = "button";
    action.className = "g-act";
    const isStaged = file.index !== "." && file.index !== " " && file.index !== "?";
    action.innerHTML = isStaged ? ICONS.unstage : ICONS.stage;
    action.title = isStaged ? t("git.unstage") : t("git.stage");
    action.dataset.action = isStaged ? "unstage" : "stage";
    action.addEventListener("click", async (event) => {
      event.stopPropagation();
      action.disabled = true;
      try {
        status = isStaged
          ? await api.services.git.unstage([file.path])
          : await api.services.git.stage([file.path]);
        error = "";
        renderHead();
        renderBody();
      } catch (cause) {
        action.disabled = false;
        api.ui.toast(cause instanceof Error ? cause.message : String(cause), "error");
      }
    });
    row.append(letter, path, action);
    wrap.append(row);

    const diffHost = document.createElement("div");
    diffHost.className = "g-diff";
    diffHost.hidden = true;
    wrap.append(diffHost);

    row.addEventListener("click", async () => {
      const key = `${file.path}:${isStaged ? "staged" : "worktree"}`;
      if (expanded.has(key)) {
        expanded.delete(key);
        diffHost.hidden = true;
        return;
      }
      expanded.add(key);
      diffHost.hidden = false;
      diffHost.textContent = t("git.loadingDiff");
      try {
        const patch = await api.services.git.diff(file.path, isStaged);
        if (diffHost.hidden) return;
        diffHost.replaceChildren();
        const rows = parsePatch(patch);
        if (rows.length === 0) {
          diffHost.textContent = t("git.noDiff");
          return;
        }
        for (const entry of rows) {
          const line = document.createElement("div");
          line.className = `g-line ${entry.kind}`;
          line.textContent = entry.text;
          diffHost.append(line);
        }
      } catch (cause) {
        diffHost.textContent = cause instanceof Error ? cause.message : String(cause);
      }
    });
    return wrap;
  };

  const bulk = async (button, options) => {
    button.disabled = true;
    try {
      const paths = options.stagedList.map((file) => file.path);
      status =
        options.action === "stage-all"
          ? await api.services.git.stage(paths)
          : await api.services.git.unstage(paths);
      expanded.clear();
      error = "";
      renderHead();
      renderBody();
    } catch (cause) {
      button.disabled = false;
      api.ui.toast(cause instanceof Error ? cause.message : String(cause), "error");
    }
  };

  const refresh = async () => {
    if (loading) return;
    loading = true;
    renderHead();
    try {
      const nextStatus = await api.services.git.status();
      const [nextLog, nextWorktrees, nextSubmodules] = await Promise.all([
        api.services.git.log(8),
        nextStatus.repo ? api.services.git.worktrees().catch(() => []) : Promise.resolve([]),
        nextStatus.repo ? api.services.git.submodules().catch(() => []) : Promise.resolve([]),
      ]);
      if (disposed) return;
      status = nextStatus;
      worktrees = nextWorktrees;
      submodules = nextSubmodules;
      // A poll that finds nothing new must not collapse what the user opened.
      // Compare by hash and only discard the expansion when the history really
      // moved — dropping it every five seconds would make the panel unusable.
      const sameHistory =
        nextLog.length === commits.length &&
        nextLog.every((entry, index) => entry.hash === commits[index]?.hash);
      commits = nextLog;
      if (!sameHistory) {
        openCommits = new Set();
        commitCache.clear();
      }
      error = "";
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      loading = false;
      if (!disposed) {
        renderHead();
        renderBody();
      }
    }
  };

  const commit = async () => {
    const text = message.value.trim();
    if (!text) {
      message.focus();
      return;
    }
    commitButton.disabled = true;
    try {
      const result = await api.services.git.commit(text);
      message.value = "";
      status = result.status;
      expanded.clear();
      openCommits = new Set();
      commitCache.clear();
      error = "";
      renderHead();
      renderBody();
      api.ui.toast(result.output.split("\n")[0] || t("git.committed"), "success");
      await refresh();
    } catch (cause) {
      api.ui.toast(cause instanceof Error ? cause.message : String(cause), "error");
      renderHead();
    }
  };

  message.addEventListener("input", renderHead);
  message.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void commit();
    }
  });
  commitButton.addEventListener("click", () => void commit());
  refreshButton.addEventListener("click", () => void refresh());
  worktreeButton.addEventListener("click", () => {
    submoduleForm = null;
    if (worktreeForm) {
      worktreeForm = null;
      renderBody();
      return;
    }
    pendingRemove = "";
    worktreeForm = { mode: "new", name: "", branch: "" };
    void api.services.git
      .branches()
      .catch(() => [])
      .then((list) => {
        if (!worktreeForm) return;
        branches = list;
        renderBody();
        focusField("wt-name");
      });
  });
  submoduleButton.addEventListener("click", () => {
    worktreeForm = null;
    pendingRemove = "";
    submoduleForm = submoduleForm ? null : { url: "", path: "", branch: "" };
    renderBody();
    if (submoduleForm) focusField("sub-url");
  });

  const onExternalRefresh = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void refresh(), 300);
  };
  window.addEventListener("workbench:git-refresh", onExternalRefresh);
  const offChanges = api.events.on("changes", onExternalRefresh);
  const offWorkspace = api.events.on("workspace", () => {
    worktreeForm = null;
    submoduleForm = null;
    pendingRemove = "";
    branches = [];
    worktrees = [];
    submodules = [];
    onExternalRefresh();
  });
  const offLocale = api.i18n.onChange(() => {
    message.placeholder = t("git.commitMessage");
    refreshButton.title = t("git.refresh");
    refreshButton.setAttribute("aria-label", t("git.refreshAria"));
    worktreeButton.title = t("git.worktree.add");
    worktreeButton.setAttribute("aria-label", t("git.worktree.addAria"));
    submoduleButton.title = t("git.submodule.add");
    submoduleButton.setAttribute("aria-label", t("git.submodule.addAria"));
    const label = commitButton.querySelector("span");
    if (label) label.textContent = t("git.commit");
    renderHead();
    renderBody();
  });

  /** Escape unwinds confirmations and inline forms before any panel/page close. */
  const onEscape = (event) => {
    if (event.key !== "Escape" || event.isComposing) return;
    const hadLayer =
      Boolean(remoteConfirm) ||
      Boolean(submoduleForm) ||
      Boolean(worktreeForm) ||
      Boolean(pendingRemove);
    if (!hadLayer) return;
    remoteConfirm = "";
    submoduleForm = null;
    worktreeForm = null;
    pendingRemove = "";
    event.preventDefault();
    event.stopPropagation();
    renderBody();
  };
  root.addEventListener("keydown", onEscape, true);

  /**
   * External commits were invisible until the panel remounted.
   *
   * `refresh` was only driven by the agent's `changes` event, which fires from
   * the active engine — a subagent commits in its own worktree, and a commit
   * made from a terminal or another tool fires nothing at all. The panel then
   * showed whatever it read the first time it opened.
   *
   * Polled rather than watched: `.git` internals are not a stable contract, and
   * a stale panel is a worse failure than a few stat calls. Five seconds and
   * skipped while hidden keeps it cheap; `refresh` already refuses to overlap.
   */
  const POLL_MS = 5000;
  const poll = window.setInterval(() => {
    if (disposed || root.hidden || loading) return;
    void refresh();
  }, POLL_MS);

  void refresh();

  return () => {
    disposed = true;
    window.clearInterval(poll);
    window.clearTimeout(timer);
    window.removeEventListener("workbench:git-refresh", onExternalRefresh);
    root.removeEventListener("keydown", onEscape, true);
    offChanges();
    offWorkspace();
    offLocale();
  };
}
