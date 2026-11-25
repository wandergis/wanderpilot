export const ICONS = {
  chevron:
    '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m6 4 4 4-4 4"/></svg>',
  check:
    '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m3.5 8.5 3 3 6-7"/></svg>',
  alert:
    '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 2.8 14 13H2z"/><path d="M8 6.4v3"/></svg>',
  file:
    '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M5.5 3.5h6l3 3v10h-9z"/><path d="M11.5 3.5v3h3"/></svg>',
  revert:
    '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 5.5H2V3.5"/><path d="M2.4 5.4A5.5 5.5 0 1 1 2.5 10"/></svg>',
  close:
    '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m5 5 10 10M15 5 5 15"/></svg>',
  /** Folder + file: the grouped list. */
  grouped:
    '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6.2a1.2 1.2 0 0 1 1.2-1.2h3l1.4 1.6h6.2A1.2 1.2 0 0 1 16 7.8v6a1.2 1.2 0 0 1-1.2 1.2H4.2A1.2 1.2 0 0 1 3 13.8z"/><path d="M6.6 11h6.8"/></svg>',
  /** Three stacked rows: the flat list. */
  flat:
    '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M3.6 6h12.8M3.6 10h12.8M3.6 14h12.8"/></svg>',
  comment:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3.5 5.2a1.7 1.7 0 0 1 1.7-1.7h9.6a1.7 1.7 0 0 1 1.7 1.7v6.6a1.7 1.7 0 0 1-1.7 1.7H8l-3.4 2.6v-2.6h-.1z"/></svg>',
  send:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 15.5v-11"/><path d="m5.5 8.8 4.5-4.5 4.5 4.5"/></svg>',
};

/** Reads a JSON string while the model is still streaming tool arguments. */
export function partialJsonString(text, key) {
  const match = new RegExp(`"${key}"\\s*:\\s*"`).exec(text ?? "");
  if (!match) return undefined;
  const rest = (text ?? "").slice(match.index + match[0].length);
  let value = "";
  for (let index = 0; index < rest.length; index += 1) {
    const char = rest[index];
    if (char === '"') return value;
    if (char !== "\\") {
      value += char;
      continue;
    }
    const next = rest[index + 1];
    if (next === undefined) break;
    if (next === "n") value += "\n";
    else if (next === "t") value += "\t";
    else if (next === "r") value += "\r";
    else if (next === "u") {
      const hex = rest.slice(index + 2, index + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
      value += String.fromCharCode(Number.parseInt(hex, 16));
      index += 4;
    } else {
      value += next;
    }
    index += 1;
  }
  return value;
}

export function streamedPreview(name, argsText) {
  if (!argsText) return {};
  return {
    path: partialJsonString(argsText, "path"),
    content: name === "write" ? partialJsonString(argsText, "content") : undefined,
    edits:
      name === "edit" ? (argsText.match(/"oldText"\s*:/g) ?? []).length || undefined : undefined,
  };
}

export const STYLE = `
.dc-card { border:0; border-radius:6px; background:transparent; margin:0; }
.dc-head { display:flex; align-items:center; gap:8px; width:calc(100% + 16px); margin:0 -8px; padding:4px 8px; border:0; border-radius:6px; background:transparent; color:var(--color-text); cursor:pointer; text-align:left; font:12px var(--font-ui); }
.dc-head:hover { background:var(--color-selection); }
.dc-chevron { display:grid; place-items:center; color:var(--color-text-dim); transition:transform .14s ease; }
.dc-card.open .dc-chevron { transform:rotate(90deg); }
.dc-tool { color:var(--color-text-muted); font:600 11.5px var(--font-ui); text-transform:capitalize; }
.dc-path { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:11.5px var(--font-mono); color:var(--color-text); }
.dc-stat { display:flex; gap:6px; font:600 10.5px var(--font-mono); }
.dc-stat .add { color:var(--color-success); }
.dc-stat .del { color:var(--color-danger); }
.dc-stat .dc-lines { color:var(--color-text-dim); font-weight:500; }
.dc-state { display:grid; place-items:center; color:var(--color-success); }
.dc-state.running { color:var(--color-text-dim); }
.dc-spinner { width:10px; height:10px; border:1.5px solid var(--color-border-strong); border-top-color:var(--color-accent); border-radius:50%; animation:dc-spin .8s linear infinite; }
@keyframes dc-spin { to { transform:rotate(360deg); } }
.dc-body { margin:3px 0 3px 22px; border:0; border-radius:6px; overflow:hidden; }
.wander-diff-host {
  background: var(--color-code-bg);
  border-radius: 6px;
  max-height: 340px;
  overflow: auto;
  --diffs-font-family: var(--font-mono);
  --diffs-font-fallback: var(--font-mono);
  --diffs-font-size: 11.5px;
  --diffs-line-height: 1.55;
  --diffs-bg: var(--color-code-bg);
  --diffs-fg: var(--color-text);
  /* These are the documented hooks that survive the shadow root's :host
     declarations; the computed --diffs-bg-addition/--diffs-addition-base
     values are re-declared inside the shadow and cannot be overridden here. */
  --diffs-addition-color-override: var(--color-success);
  --diffs-deletion-color-override: var(--color-danger);
}
html[data-appearance="light"] .wander-diff-host {
  --diffs-token-comment: #7d8577;
  --diffs-token-string: #47704f;
  --diffs-token-constant: #8a5a2c;
  --diffs-token-keyword: #8a4b2a;
  --diffs-token-function: #6d4b2c;
  --diffs-token-punctuation: #6f6a60;
}
.dc-note { padding:16px 12px; color:var(--color-text-muted); font-size:12px; }
.dc-stream { max-height:220px; margin:0; padding:9px 11px; overflow:auto; background:var(--color-code-bg); color:var(--color-text-muted); font:10.5px/1.55 var(--font-mono); white-space:pre-wrap; overflow-wrap:anywhere; }
.dc-head-actions { display:flex; align-items:center; gap:2px; }
.dc-icon { display:grid; place-items:center; width:20px; height:20px; padding:0; border:0; border-radius:4px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
.dc-icon:hover { background:var(--color-selection); color:var(--color-text); }
.dc-icon.done { color:var(--color-success); }
.dc-btn { display:inline-flex; align-items:center; gap:5px; border:1px solid var(--color-border); background:var(--color-panel-raised); color:var(--color-text); font:600 11px var(--font-ui); padding:4px 9px; border-radius:6px; cursor:pointer; }
.dc-btn:hover { border-color:var(--color-border-strong); }
.dc-btn:disabled { opacity:.55; cursor:default; }
.dc-btn svg { color:var(--color-text-muted); }
.dc-btn.primary { border-color:var(--color-accent); background:color-mix(in srgb, var(--color-accent) 16%, var(--color-panel-raised)); color:var(--color-accent); }

.cc-chip { display:inline-flex; align-items:center; gap:6px; border:1px solid transparent; background:transparent; color:var(--color-text-muted); font:600 10.5px var(--font-mono); padding:2px 7px; border-radius:5px; cursor:pointer; }
.cc-chip:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
.cc-chip[hidden] { display:none; }
.cc-chip .add { color:var(--color-success); }
.cc-chip .del { color:var(--color-danger); }

[data-pw-ui="changes-review"] { display:flex; flex-direction:column; min-height:200px; }
.cr-head { display:flex; align-items:center; gap:9px; padding:2px 2px 12px; border-bottom:1px solid var(--color-border); }
.cr-title { font:600 14px var(--font-ui); color:var(--color-text); }
.cr-sub { font:11px var(--font-mono); color:var(--color-text-dim); }
.cr-keys { margin-left:14px; display:flex; align-items:center; gap:5px; font:10px var(--font-mono); color:var(--color-text-dim); }
.cr-keys kbd { padding:1px 4px; border:1px solid var(--color-border-strong); border-radius:3px; background:var(--color-code-bg); font:10px var(--font-mono); color:var(--color-text-muted); }
.cr-close { margin-left:auto; border:0; background:transparent; color:var(--color-text-muted); cursor:pointer; display:grid; place-items:center; padding:4px; border-radius:5px; }
.cr-close:hover { background:var(--color-selection); color:var(--color-text); }
.cr-main { flex:1; min-height:0; display:grid; grid-template-columns:272px minmax(0,1fr); }
.cr-list { min-height:0; max-height:62vh; overflow:auto; padding:10px 10px 16px 0; border-right:1px solid var(--color-border); display:flex; flex-direction:column; gap:2px; }
.cr-empty { padding:48px 16px; text-align:center; color:var(--color-text-dim); font-size:12px; line-height:1.8; }
.cr-file { display:flex; align-items:center; gap:8px; width:100%; padding:8px 9px; border:1px solid transparent; border-radius:6px; background:transparent; color:var(--color-text); cursor:pointer; text-align:left; }
.cr-file:hover { background:var(--color-selection); }
/* Directory heading. Sticky so scrolling a long group keeps the folder name in
   view — the whole point of grouping is knowing which area you are in. */
.cr-group { position:sticky; top:0; z-index:1; display:flex; align-items:center; gap:8px; padding:7px 9px 4px; background:var(--color-panel); color:var(--color-text-muted); font:600 10.5px var(--font-ui); }
.cr-group:not(:first-child) { margin-top:6px; }
.cr-group-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; direction:rtl; text-align:left; }
.cr-group-stat { flex:none; color:var(--color-text-dim); font:10px var(--font-mono); }
.cr-view-toggle { flex:none; display:inline-flex; align-items:center; justify-content:center; width:var(--panel-control-size); height:var(--panel-control-size); padding:0; border:1px solid transparent; border-radius:5px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
.cr-view-toggle:hover { background:var(--color-selection); color:var(--color-text); }
.cr-file.selected { background:var(--color-panel-raised); border-color:var(--color-border-strong); }
.cr-badge { width:17px; height:17px; display:grid; place-items:center; border-radius:4px; font:700 10.5px var(--font-mono); flex:none; }
.cr-badge.created { background:color-mix(in srgb, var(--color-success) 18%, transparent); color:var(--color-success); }
.cr-badge.modified { background:color-mix(in srgb, var(--color-warning) 18%, transparent); color:var(--color-warning); }
.cr-badge.deleted { background:color-mix(in srgb, var(--color-danger) 18%, transparent); color:var(--color-danger); }
.cr-path { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:11.5px var(--font-mono); }
.cr-stat { display:flex; gap:6px; font:600 10.5px var(--font-mono); }
.cr-stat .add { color:var(--color-success); }
.cr-stat .del { color:var(--color-danger); }
.cr-detail { min-height:0; display:flex; flex-direction:column; }
.cr-detail-head { display:flex; align-items:center; gap:9px; padding:9px 2px 9px 12px; border-bottom:1px solid var(--color-border); }
.cr-detail-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:11.5px var(--font-mono); }
.cr-detail-status { font:600 10.5px var(--font-ui); letter-spacing:.1em; text-transform:uppercase; color:var(--color-text-dim); flex:none; }
.cr-detail-actions { display:flex; gap:6px; flex:none; padding-right:2px; }
.cr-diff { flex:1; min-height:0; max-height:62vh; overflow:auto; padding:10px 2px 16px 12px; }
.cr-hunks { flex:none; border-top:1px solid var(--color-border); padding:8px 12px 10px 12px; display:flex; flex-direction:column; gap:3px; }
.cr-hunks-label { font:600 10.5px var(--font-ui); letter-spacing:.1em; text-transform:uppercase; color:var(--color-text-dim); margin-bottom:2px; }
.cr-hunk { display:flex; align-items:center; gap:9px; font:11px var(--font-ui); color:var(--color-text-muted); }
.cr-hunk-name { flex:none; color:var(--color-text); font-weight:600; }
.cr-hunk-range { flex:1; min-width:0; font:10.5px var(--font-mono); color:var(--color-text-dim); }
.cr-comments { flex:none; border-top:1px solid var(--color-border); padding:9px 12px 11px; display:flex; flex-direction:column; gap:7px; }
.cr-comments-head { display:flex; align-items:center; gap:8px; }
.cr-comments-title { font:600 10px var(--font-ui); letter-spacing:.09em; text-transform:uppercase; color:var(--color-text-dim); }
.cr-comments-hint { flex:1; min-width:0; font-size:10.5px; color:var(--color-text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cr-comment { display:flex; align-items:flex-start; gap:8px; border-left:2px solid var(--color-accent); padding:1px 0 1px 8px; }
.cr-comment-body { flex:1; min-width:0; }
.cr-comment-text { font:11.5px/1.55 var(--font-ui); color:var(--color-text); white-space:pre-wrap; overflow-wrap:anywhere; }
.cr-comment-meta { margin-top:2px; font:10.5px var(--font-mono); color:var(--color-text-dim); }
.cr-comment-remove { flex:none; border:0; background:transparent; color:var(--color-text-dim); padding:1px 3px; border-radius:3px; cursor:pointer; }
.cr-comment-remove:hover { color:var(--color-danger); background:color-mix(in srgb, var(--color-danger) 12%, transparent); }
.cr-comment-form { display:flex; flex-direction:column; gap:6px; border:1px solid var(--color-border); border-radius:7px; padding:8px; background:var(--color-code-bg); }
.cr-comment-form textarea { width:100%; box-sizing:border-box; min-height:56px; resize:vertical; border:1px solid var(--color-border); border-radius:5px;
  background:var(--color-panel); color:var(--color-text); font:11.5px/1.55 var(--font-ui); padding:6px 8px; outline:none; }
.cr-comment-form textarea:focus { border-color:var(--color-accent); }
.cr-comment-actions { display:flex; justify-content:flex-end; gap:6px; }
.cr-annotation { margin:3px 0 4px 12px; padding:6px 9px; border-left:2px solid var(--color-accent);
  background:color-mix(in srgb, var(--color-accent) 8%, transparent); border-radius:0 5px 5px 0;
  font:11px/1.55 var(--font-ui); color:var(--color-text); white-space:pre-wrap; }
`;

export const isRecord = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function diffOf(item) {
  if (!isRecord(item.details)) return undefined;
  const diff = item.details.workbenchDiff;
  return isRecord(diff) && Array.isArray(diff.hunks) ? diff : undefined;
}

export function button(label, { icon = "", variant = "" } = {}) {
  const element = document.createElement("button");
  element.type = "button";
  element.className = `dc-btn ${variant}`.trim();
  if (icon) element.innerHTML = icon;
  const text = document.createElement("span");
  text.textContent = label;
  element.append(text);
  return element;
}

export function totals(changes) {
  return changes.reduce(
    (sum, change) => ({
      additions: sum.additions + change.additions,
      deletions: sum.deletions + change.deletions,
    }),
    { additions: 0, deletions: 0 },
  );
}
