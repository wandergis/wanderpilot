import {
  MEMORY_GLOBAL_MAX_CHARS,
  MEMORY_PROJECT_MAX_CHARS,
  planMemoryBudget,
} from "@wanderpilot/plugin-api/memory";
import { PAGE_CSS, pageHeader } from "../../shared/page.mjs";

const ICONS = {
  search:
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/></svg>',
  plus: '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 4.4v11.2M4.4 10h11.2"/></svg>',
  pencil:
    '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="m4 12 1-3 5.5-5.5 2 2L7 11z"/><path d="m9.5 4.5 2 2"/></svg>',
  trash:
    '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3.5 5h9M6 5V3.5h4V5M5 5l.5 8h5L11 5"/></svg>',
  book:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h6a3 3 0 0 1 3 3 3 3 0 0 1 3-3h6a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-7a2 2 0 0 0-2 2 2 2 0 0 0-2-2z"/></svg>',
  spark:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/></svg>',
  file:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>',
  external:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M11 4h5v5M16 4l-6 6"/><path d="M14 12v4H4V6h4"/></svg>',
};

const CATEGORIES = ["preference", "convention", "command", "context", "other"];

const STYLE = `${PAGE_CSS}
[data-pw-ui="memory"] { display:flex; flex-direction:column; height:100%; min-height:0; color:var(--color-text); background:var(--color-panel); }
[data-pw-ui="memory"] .mw-toolbar { display:flex; align-items:center; gap:8px; padding:12px 26px; }
[data-pw-ui="memory"] .mw-search { position:relative; flex:1; max-width:300px; min-width:150px; }
[data-pw-ui="memory"] .mw-search svg { position:absolute; left:10px; top:50%; transform:translateY(-50%); color:var(--color-text-dim); pointer-events:none; }
[data-pw-ui="memory"] .mw-search input { width:100%; box-sizing:border-box; padding:6px 10px 6px 30px; border:1px solid var(--color-border); border-radius:7px; background:var(--color-code-bg); color:var(--color-text); font:11.5px var(--font-ui); outline:none; }
[data-pw-ui="memory"] .mw-search input:focus { border-color:var(--color-border-strong); box-shadow:0 0 0 2px var(--color-accent-soft); }
[data-pw-ui="memory"] .mw-search input::placeholder { color:var(--color-text-dim); }
[data-pw-ui="memory"] .mw-chips { display:flex; align-items:center; gap:3px; }
[data-pw-ui="memory"] .mw-chip { padding:4px 9px; border:1px solid transparent; border-radius:999px; background:transparent; color:var(--color-text-muted); font:11px var(--font-ui); cursor:pointer; }
[data-pw-ui="memory"] .mw-chip:hover { color:var(--color-text); background:var(--color-selection); }
[data-pw-ui="memory"] .mw-chip.active { border-color:var(--color-border-strong); background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="memory"] .mw-spacer { flex:1; }
[data-pw-ui="memory"] .mw-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; padding:6px 11px; border:1px solid var(--color-border-strong); border-radius:7px; background:var(--color-panel-raised); color:var(--color-text); font:600 11.5px var(--font-ui); cursor:pointer; white-space:nowrap; }
[data-pw-ui="memory"] .mw-btn:hover:not(:disabled) { border-color:var(--color-accent); }
[data-pw-ui="memory"] .mw-btn:disabled { opacity:.5; cursor:default; }
[data-pw-ui="memory"] .mw-btn.primary { border-color:var(--color-accent); background:var(--color-accent); color:var(--color-accent-contrast); }
[data-pw-ui="memory"] .mw-ghost { display:inline-flex; align-items:center; justify-content:center; padding:6px 11px; border:1px solid var(--color-border); border-radius:7px; background:transparent; color:var(--color-text-muted); font:600 11.5px var(--font-ui); cursor:pointer; white-space:nowrap; }
[data-pw-ui="memory"] .mw-ghost:hover { border-color:var(--color-border-strong); color:var(--color-text); }
[data-pw-ui="memory"] .mw-clear { padding:5px 9px; border:1px solid var(--color-border); border-radius:7px; background:transparent; color:var(--color-text-dim); font:10.5px var(--font-ui); cursor:pointer; white-space:nowrap; }
[data-pw-ui="memory"] .mw-clear:hover:not(:disabled) { border-color:var(--color-border-strong); color:var(--color-text); }
[data-pw-ui="memory"] .mw-clear.armed { border-color:var(--color-danger); color:var(--color-danger); }
[data-pw-ui="memory"] .mw-clear:disabled { cursor:default; opacity:.5; }
[data-pw-ui="memory"] .mw-split { flex:1; min-height:0; display:grid; grid-template-columns:minmax(280px, 332px) minmax(0, 1fr); }
[data-pw-ui="memory"] .mw-side { display:flex; flex-direction:column; min-height:0; border-right:1px solid var(--color-border); background:color-mix(in srgb, var(--color-panel) 94%, var(--color-canvas)); }
[data-pw-ui="memory"] .mw-auto { display:flex; align-items:center; gap:9px; padding:12px 16px 10px 26px; }
[data-pw-ui="memory"] .mw-auto-icon { display:grid; place-items:center; width:24px; height:24px; flex:none; border-radius:6px; background:var(--color-accent-soft); color:var(--color-accent); }
[data-pw-ui="memory"] .mw-auto-text { flex:1; min-width:0; }
[data-pw-ui="memory"] .mw-auto-title { font:600 11px var(--font-ui); }
[data-pw-ui="memory"] .mw-auto-hint { margin-top:1px; font-size:9.8px; line-height:1.45; color:var(--color-text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="memory"] .mw-switch { position:relative; flex:none; width:30px; height:17px; margin:0; padding:0; border:1px solid var(--color-border-strong); border-radius:999px; background:var(--color-panel); cursor:pointer; }
[data-pw-ui="memory"] .mw-switch span { position:absolute; top:2px; left:2px; width:11px; height:11px; border-radius:50%; background:var(--color-text-dim); transition:transform .14s ease, background .14s ease; }
[data-pw-ui="memory"] .mw-switch[aria-checked="true"] { background:var(--color-accent-soft); border-color:var(--color-accent); }
[data-pw-ui="memory"] .mw-switch[aria-checked="true"] span { transform:translateX(13px); background:var(--color-accent); }
[data-pw-ui="memory"] .mw-list { flex:1; min-height:0; overflow:auto; padding:0 8px 8px 16px; }
[data-pw-ui="memory"] .mw-group + .mw-group { margin-top:12px; }
[data-pw-ui="memory"] .mw-group-head { position:sticky; top:0; z-index:1; display:flex; align-items:center; gap:7px; padding:7px 6px 6px 10px; min-width:0; background:color-mix(in srgb, var(--color-panel) 92%, var(--color-canvas)); }
[data-pw-ui="memory"] .mw-group-title { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:600 10.5px var(--font-ui); letter-spacing:.12em; text-transform:uppercase; color:var(--color-text-dim); }
[data-pw-ui="memory"] .mw-group[data-path] .mw-group-title { font:600 11.5px var(--font-ui); letter-spacing:0; text-transform:none; color:var(--color-text-muted); }
[data-pw-ui="memory"] .mw-group-count { flex:none; font:10.5px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="memory"] .mw-current { flex:none; padding:0 4px; border:1px solid var(--color-accent); border-radius:999px; color:var(--color-accent); font:8px/1.5 var(--font-mono); letter-spacing:.05em; text-transform:uppercase; }
[data-pw-ui="memory"] .mw-item { display:flex; flex-direction:column; gap:2px; width:100%; box-sizing:border-box; margin-bottom:2px; padding:7px 10px; border:1px solid transparent; border-radius:8px; background:transparent; color:var(--color-text); text-align:left; cursor:pointer; }
[data-pw-ui="memory"] .mw-item:hover { background:var(--color-selection); }
[data-pw-ui="memory"] .mw-item.active { border-color:var(--color-border-strong); background:var(--color-panel-raised); }
[data-pw-ui="memory"] .mw-item.beyond { opacity:.62; }
[data-pw-ui="memory"] .mw-item-top { display:flex; align-items:center; gap:6px; min-width:0; }
[data-pw-ui="memory"] .mw-item-when { flex:none; margin-left:auto; font:9px var(--font-mono); color:var(--color-text-dim); letter-spacing:.04em; text-transform:uppercase; }
[data-pw-ui="memory"] .mw-item-title { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:600 12px var(--font-ui); }
[data-pw-ui="memory"] .mw-item-badge { flex:none; padding:0 4px; border:1px solid var(--color-border-strong); border-radius:999px; color:var(--color-text-dim); font:8px/1.5 var(--font-mono); letter-spacing:.04em; text-transform:uppercase; }
[data-pw-ui="memory"] .mw-item-snippet { display:-webkit-box; -webkit-line-clamp:1; -webkit-box-orient:vertical; overflow:hidden; font-size:10.8px; line-height:1.5; color:var(--color-text-muted); }
[data-pw-ui="memory"] .mw-group-budget { flex:none; margin-left:auto; font:9px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="memory"] .mw-group-budget.warn { color:var(--color-warning, var(--color-danger)); }
[data-pw-ui="memory"] .mw-item-meta { display:flex; align-items:center; gap:6px; min-width:0; font:9px var(--font-mono); color:var(--color-text-dim); letter-spacing:.05em; text-transform:uppercase; }
[data-pw-ui="memory"] .mw-item-meta span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="memory"] .mw-instr { flex:none; padding:14px 16px 18px 26px; display:flex; flex-direction:column; gap:2px; }
[data-pw-ui="memory"] .mw-instr-head { display:flex; align-items:center; gap:7px; padding-bottom:4px; color:var(--color-text-muted); font:600 10px var(--font-ui); letter-spacing:.08em; text-transform:uppercase; }
[data-pw-ui="memory"] .mw-instr-row { display:flex; align-items:center; gap:6px; width:100%; padding:5px 6px 5px 0; border:1px solid transparent; border-radius:6px; background:transparent; color:var(--color-text); font:11px var(--font-ui); text-align:left; cursor:pointer; }
[data-pw-ui="memory"] .mw-instr-row:hover { background:var(--color-selection); }
[data-pw-ui="memory"] .mw-instr-row.active { border-color:var(--color-border-strong); background:var(--color-panel-raised); }
[data-pw-ui="memory"] .mw-instr-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="memory"] .mw-instr-state { flex:none; font:9px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="memory"] .mw-instr-row.missing .mw-instr-name { color:var(--color-text-dim); }
[data-pw-ui="memory"] .mw-detail { min-height:0; overflow:auto; padding:24px 32px 40px; }
[data-pw-ui="memory"] .mw-view { max-width:76ch; }
[data-pw-ui="memory"] .mw-view-top { display:flex; align-items:flex-start; gap:10px; margin-bottom:12px; }
[data-pw-ui="memory"] .mw-view-meta { flex:1; min-width:0; display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
[data-pw-ui="memory"] .mw-badge { padding:1px 6px; border:1px solid var(--color-border); border-radius:999px; font:9px var(--font-mono); letter-spacing:.04em; color:var(--color-text-dim); text-transform:uppercase; }
[data-pw-ui="memory"] .mw-badge.auto { border-color:var(--color-accent); color:var(--color-accent); }
[data-pw-ui="memory"] .mw-badge.name { font:10.5px var(--font-mono); letter-spacing:0; text-transform:none; color:var(--color-text); border-color:var(--color-border-strong); }
[data-pw-ui="memory"] .mw-view-time { font:10.5px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="memory"] .mw-view-actions { display:flex; gap:2px; }
[data-pw-ui="memory"] .mw-budget-note { margin:0 0 12px; padding:6px 9px; border:1px solid var(--color-border); border-radius:6px; background:var(--color-code-bg); font:10.5px/1.6 var(--font-ui); color:var(--color-text-muted); }
[data-pw-ui="memory"] .mw-path { display:flex; align-items:center; gap:6px; margin:0 0 16px; font:10.5px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="memory"] .mw-path span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="memory"] .mw-view-title { margin:0 0 10px; font:600 19px/1.35 var(--font-ui); letter-spacing:-.01em; overflow-wrap:anywhere; }
[data-pw-ui="memory"] .mw-view-text { margin:0; font-size:13px; line-height:1.8; color:var(--color-text); white-space:pre-wrap; overflow-wrap:anywhere; }
[data-pw-ui="memory"] .mw-view-text.lead { font-size:14px; line-height:1.75; }
[data-pw-ui="memory"] .mw-view-text.mono { font-size:12px; line-height:1.75; font-family:var(--font-mono); }
[data-pw-ui="memory"] .mw-editor { display:flex; flex-direction:column; gap:9px; max-width:820px; }
[data-pw-ui="memory"] .mw-editor-top { display:flex; align-items:center; gap:8px; }
[data-pw-ui="memory"] .mw-input, [data-pw-ui="memory"] .mw-textarea, [data-pw-ui="memory"] .mw-select { box-sizing:border-box; border:1px solid var(--color-border); border-radius:7px; background:var(--color-code-bg); color:var(--color-text); outline:none; }
[data-pw-ui="memory"] .mw-input:focus, [data-pw-ui="memory"] .mw-textarea:focus, [data-pw-ui="memory"] .mw-select:focus { border-color:var(--color-accent); box-shadow:0 0 0 2px var(--color-accent-soft); }
[data-pw-ui="memory"] .mw-input::placeholder, [data-pw-ui="memory"] .mw-textarea::placeholder { color:var(--color-text-dim); }
[data-pw-ui="memory"] .mw-input { flex:1; min-width:0; padding:8px 10px; font:600 15px var(--font-ui); }
[data-pw-ui="memory"] .mw-textarea { min-height:220px; resize:vertical; padding:10px 11px; font:12.5px/1.7 var(--font-ui); }
[data-pw-ui="memory"] .mw-editor-row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
[data-pw-ui="memory"] .mw-field { display:flex; align-items:center; gap:6px; font:10.5px var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="memory"] .mw-select { padding:5px 8px; font:11px var(--font-ui); max-width:200px; }
[data-pw-ui="memory"] .mw-save-hint { font:10.5px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="memory"] .mw-empty { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; height:100%; min-height:260px; text-align:center; }
[data-pw-ui="memory"] .mw-empty.mw-empty-list { min-height:180px; }
[data-pw-ui="memory"] .mw-empty-icon { display:grid; place-items:center; width:44px; height:44px; border:1px solid var(--color-border); border-radius:12px; background:var(--color-code-bg); color:var(--color-accent); }
[data-pw-ui="memory"] .mw-empty-title { font:600 13px var(--font-ui); }
[data-pw-ui="memory"] .mw-empty-hint { max-width:46ch; font-size:11px; line-height:1.7; color:var(--color-text-dim); }
[data-pw-ui="memory"] .mw-error { padding:20px 12px; font-size:11.5px; color:var(--color-danger); }
[data-pw-ui="memory"] .mw-loading { padding:26px 12px; font-size:11.5px; color:var(--color-text-dim); }
`;

export function mount(root, api) {
  const t = (key, params) => api.i18n.t(key, params);
  const locale = api.i18n.locale === "zh-CN" ? "zh-CN" : "en";
  const dateFormat = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const formatDate = (value) => {
    if (!value) return "";
    try {
      return dateFormat.format(new Date(value));
    } catch {
      return "";
    }
  };

  root.dataset.pwUi = "memory";
  root.innerHTML = `
    <style>${STYLE}</style>
    ${pageHeader({
      title: t("memory.title"),
      subtitle: t("memory.subtitle"),
      closeLabel: t("memory.close"),
    })}
    <div class="mw-toolbar">
      <label class="mw-search">${ICONS.search}<input type="search" data-role="search" autocomplete="off" spellcheck="false" /></label>
      <div class="mw-chips" data-role="chips"></div>
      <div class="mw-spacer"></div>
      <button class="mw-btn" type="button" data-action="new">${ICONS.plus}<span data-role="new-label"></span></button>
      <button class="mw-clear" type="button" data-action="clear-all"></button>
    </div>
    <div class="mw-split">
      <aside class="mw-side">
        <div class="mw-auto">
          <div class="mw-auto-icon">${ICONS.spark}</div>
          <div class="mw-auto-text">
            <div class="mw-auto-title"></div>
            <div class="mw-auto-hint"></div>
          </div>
          <button class="mw-switch" type="button" role="switch" data-action="auto" aria-checked="true"><span></span></button>
        </div>
        <div class="mw-list" data-role="list"></div>
        <section class="mw-instr" data-role="instructions"></section>
      </aside>
      <section class="mw-detail" data-role="detail"></section>
    </div>
  `;

  const titleEl = root.querySelector(".pw-page-title");
  const subEl = root.querySelector(".pw-page-sub");
  const searchInput = root.querySelector('[data-role="search"]');
  const chipsEl = root.querySelector('[data-role="chips"]');
  const clearBtn = root.querySelector('[data-action="clear-all"]');
  const autoBtn = root.querySelector('[data-action="auto"]');
  const autoTitle = root.querySelector(".mw-auto-title");
  const autoHint = root.querySelector(".mw-auto-hint");
  const newLabel = root.querySelector('[data-role="new-label"]');
  const listEl = root.querySelector('[data-role="list"]');
  const detailEl = root.querySelector('[data-role="detail"]');
  const instrEl = root.querySelector('[data-role="instructions"]');

  let snapshot;
  let instructions = [];
  let error;
  let query = "";
  let filter = "all";
  let selected;
  let draft;
  let deleteArmed = false;
  let deleteTimer;
  let clearArmed = false;
  let clearTimer;
  let disposed = false;
  let instructionBody = "";
  let instructionError = "";

  const projectList = () => snapshot?.projects ?? [];
  const currentProject = () => projectList().find((project) => project.current);
  const projectFor = (path) => projectList().find((project) => project.path === path);
  const scopeLabel = (scope) =>
    scope === "global" ? t("memory.global") : t("memory.project");

  const entryFor = (ref) => {
    if (!ref || ref.kind !== "entry") return undefined;
    if (ref.scope === "global") {
      return (snapshot?.global ?? []).find((entry) => entry.id === ref.id);
    }
    return (projectFor(ref.path)?.entries ?? []).find((entry) => entry.id === ref.id);
  };

  const paintChrome = () => {
    titleEl.textContent = t("memory.title");
    subEl.textContent = t("memory.subtitle");
    searchInput.placeholder = t("memory.searchPlaceholder");
    newLabel.textContent = t("memory.new");
    autoTitle.textContent = t("memory.autoCapture");
    autoHint.textContent = t("memory.autoCaptureHint");

    chipsEl.replaceChildren();
    for (const [id, label] of [
      ["all", t("memory.scopeAll")],
      ["global", t("memory.global")],
      ["project", t("memory.project")],
    ]) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `mw-chip${filter === id ? " active" : ""}`;
      chip.textContent = label;
      chip.addEventListener("click", () => {
        filter = id;
        paintChrome();
        paintList();
      });
      chipsEl.append(chip);
    }

    const auto = snapshot?.autoCapture !== false;
    autoBtn.setAttribute("aria-checked", String(auto));
    autoBtn.title = auto ? t("memory.autoCaptureOff") : t("memory.autoCaptureOn");
    const total =
      (snapshot?.global.length ?? 0) +
      projectList().reduce((sum, project) => sum + project.entries.length, 0);
    clearBtn.disabled = total === 0;
    clearBtn.textContent = clearArmed ? t("memory.clearAllConfirm") : t("memory.clearAll");
    clearBtn.classList.toggle("armed", clearArmed);
  };

  const iconButton = (icon, label, onClick) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pw-icon-btn";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.innerHTML = icon;
    button.addEventListener("click", onClick);
    return button;
  };

  const matches = (entry) => {
    if (filter === "global" && entry.scope !== "global") return false;
    if (filter === "project" && entry.scope !== "project") return false;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${entry.title ?? ""} ${entry.text} ${entry.category ?? ""}`
      .toLowerCase()
      .includes(needle);
  };

  const emptyState = (title, hint) => {
    const empty = document.createElement("div");
    empty.className = "mw-empty";
    empty.innerHTML = `<div class="mw-empty-icon">${ICONS.book}</div>`;
    const heading = document.createElement("div");
    heading.className = "mw-empty-title";
    heading.textContent = title;
    const body = document.createElement("div");
    body.className = "mw-empty-hint";
    body.textContent = hint;
    empty.append(heading, body);
    return empty;
  };

  const selectEntry = (scope, path, id) => {
    selected = { kind: "entry", scope, path, id };
    draft = undefined;
    deleteArmed = false;
    renderInstructions();
    paintList();
    paintDetail();
  };

  const selectInstruction = (scope) => {
    const file = instructions.find((item) => item.scope === scope);
    if (!file) return;
    selected = { kind: "instruction", scope };
    draft = undefined;
    deleteArmed = false;
    instructionBody = "";
    instructionError = "";
    renderInstructions();
    paintList();
    paintDetail();
    void (async () => {
      if (!file.exists) return;
      try {
        const preview = await api.services.files.read(file.path);
        if (disposed) return;
        instructionBody = preview.content ?? "";
      } catch (cause) {
        instructionError = cause instanceof Error ? cause.message : String(cause);
      }
      paintDetail();
    })();
  };

  const createInstruction = async (scope) => {
    try {
      instructions = await api.services.memory.createInstruction(scope);
      renderInstructions();
      selectInstruction(scope);
      api.ui.toast(t("memory.instructionCreated"), "success");
    } catch (cause) {
      api.ui.toast(cause instanceof Error ? cause.message : String(cause), "error");
    }
  };

  const renderItem = (entry, group, injected = true) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = `mw-item${injected ? "" : " beyond"}`;
    if (!injected) item.title = t("memory.budget.dropped");
    item.dataset.scope = entry.scope;
    item.dataset.id = entry.id;
    if (group) item.dataset.path = group.path;
    const active =
      !draft &&
      selected?.kind === "entry" &&
      selected.scope === entry.scope &&
      selected.id === entry.id &&
      (entry.scope === "global" || selected.path === group?.path);
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "true");

    const top = document.createElement("span");
    top.className = "mw-item-top";
    const name = document.createElement("span");
    name.className = "mw-item-title";
    name.textContent = entry.title || entry.text;
    top.append(name);
    if (entry.source === "auto" || entry.source === "tool") {
      const badge = document.createElement("span");
      badge.className = "mw-item-badge";
      badge.textContent = t(`memory.source.${entry.source}`);
      top.append(badge);
    }
    const date = formatDate(entry.updatedAt || entry.createdAt);
    if (date) {
      const when = document.createElement("span");
      when.className = "mw-item-when";
      when.textContent = date;
      top.append(when);
    }
    item.append(top);

    if (entry.title) {
      const snippet = document.createElement("span");
      snippet.className = "mw-item-snippet";
      snippet.textContent = entry.text;
      item.append(snippet);
    }

    item.addEventListener("click", () => selectEntry(entry.scope, group?.path, entry.id));
    return item;
  };

  const groupBlock = (options) => {
    const { scope, title, path, entries, current, usage } = options;
    if (entries.length === 0) return;
    const group = document.createElement("section");
    group.className = "mw-group";
    group.dataset.scope = scope;
    if (path) group.dataset.path = path;
    const head = document.createElement("div");
    head.className = "mw-group-head";
    const name = document.createElement("span");
    name.className = "mw-group-title";
    name.textContent = title;
    if (path) name.title = path;
    const count = document.createElement("span");
    count.className = "mw-group-count";
    count.textContent = t(
      entries.length === 1 ? "memory.count.one" : "memory.count.other",
      { count: entries.length },
    );
    head.append(name, count);
    if (current) {
      const badge = document.createElement("span");
      badge.className = "mw-current";
      badge.textContent = t("memory.currentProject");
      head.append(badge);
    }
    if (usage?.omitted > 0) {
      const budget = document.createElement("span");
      budget.className = "mw-group-budget warn";
      budget.textContent = t("memory.budget.omitted", { count: usage.omitted });
      budget.title = t("memory.budget.hint", { used: usage.used, budget: usage.budget });
      head.append(budget);
    }
    group.append(head);
    for (const entry of entries) {
      group.append(
        renderItem(
          entry,
          path ? options.project : undefined,
          usage ? usage.ids.has(entry.id) : true,
        ),
      );
    }
    listEl.append(group);
  };

  const paintList = () => {
    if (disposed) return;
    listEl.replaceChildren();
    if (error) {
      const failure = document.createElement("div");
      failure.className = "mw-error";
      failure.textContent = error;
      listEl.append(failure);
      return;
    }
    if (!snapshot) {
      const loading = document.createElement("div");
      loading.className = "mw-loading";
      loading.textContent = t("memory.loading");
      listEl.append(loading);
      return;
    }
    const recentFirst = (a, b) => b.updatedAt - a.updatedAt;
    const planScope = (entries, budget) => {
      const plan = planMemoryBudget(entries, budget);
      return { ...plan, ids: new Set(plan.included.map((entry) => entry.id)) };
    };
    // Budget planning always runs on the full scope so "beyond budget" matches
    // what the prompt actually carries, not the current search filter.
    const globalUsage = planScope(snapshot.global, MEMORY_GLOBAL_MAX_CHARS);
    const globalEntries = snapshot.global.filter(matches).slice().sort(recentFirst);
    const projects = projectList()
      .map((project) => ({
        ...project,
        entries: project.entries
          .filter(matches)
          .slice()
          .sort(recentFirst),
        usage: planScope(project.entries, MEMORY_PROJECT_MAX_CHARS),
      }))
      .filter((project) => project.entries.length > 0);

    if (globalEntries.length === 0 && projects.length === 0 && !draft) {
      const empty = emptyState(t("memory.empty"), t("memory.emptyHint"));
      empty.classList.add("mw-empty-list");
      listEl.append(empty);
      return;
    }
    if (filter !== "project") {
      groupBlock({
        scope: "global",
        title: t("memory.global"),
        entries: globalEntries,
        usage: globalUsage,
      });
    }
    if (filter !== "global") {
      for (const project of projects) {
        groupBlock({
          scope: "project",
          title: project.name,
          path: project.path,
          entries: project.entries,
          current: project.current,
          usage: project.usage,
          project,
          scopeHint: t("memory.project"),
        });
      }
    }
  };

  const setDraft = (next) => {
    draft = next;
    deleteArmed = false;
    renderInstructions();
    paintList();
    paintDetail();
    requestAnimationFrame(() => {
      const focusTarget =
        next.mode === "new"
          ? detailEl.querySelector(".mw-input")
          : detailEl.querySelector(".mw-textarea");
      focusTarget?.focus();
    });
  };

  const renderEditor = (entry, isNew) => {
    const form = document.createElement("form");
    form.className = "mw-editor";

    const top = document.createElement("div");
    top.className = "mw-editor-top";
    const heading = document.createElement("input");
    heading.className = "mw-input";
    heading.type = "text";
    heading.maxLength = 120;
    heading.placeholder = t("memory.addTitlePlaceholder");
    heading.value = entry.title ?? "";
    heading.setAttribute("aria-label", t("memory.fieldTitle"));
    top.append(heading);
    const targetBadge = document.createElement("span");
    targetBadge.className = "mw-badge name";
    targetBadge.textContent = isNew
      ? scopeLabel(entry.scope)
      : entry.scope === "global"
        ? t("memory.global")
        : (projectFor(entry.path)?.name ?? t("memory.project"));
    top.append(targetBadge);

    const textarea = document.createElement("textarea");
    textarea.className = "mw-textarea";
    textarea.value = entry.text ?? "";
    textarea.placeholder = t("memory.addPlaceholder");
    textarea.setAttribute("aria-label", t("memory.fieldText"));

    const row = document.createElement("div");
    row.className = "mw-editor-row";

    let targetSelect;
    if (isNew) {
      const targetField = document.createElement("label");
      targetField.className = "mw-field";
      const targetLabel = document.createElement("span");
      targetLabel.textContent = t("memory.newTarget");
      targetSelect = document.createElement("select");
      targetSelect.className = "mw-select";
      const globalOption = document.createElement("option");
      globalOption.value = "__global__";
      globalOption.textContent = t("memory.global");
      targetSelect.append(globalOption);
      for (const project of projectList()) {
        const option = document.createElement("option");
        option.value = project.path;
        option.textContent = project.name;
        targetSelect.append(option);
      }
      targetSelect.value = entry.path ?? currentProject()?.path ?? "__global__";
      targetField.append(targetLabel, targetSelect);
      row.append(targetField);
    }

    const field = document.createElement("label");
    field.className = "mw-field";
    const fieldLabel = document.createElement("span");
    fieldLabel.textContent = t("memory.fieldCategory");
    const categorySelect = document.createElement("select");
    categorySelect.className = "mw-select";
    for (const value of ["", ...CATEGORIES]) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value ? t(`memory.category.${value}`) : "—";
      categorySelect.append(option);
    }
    categorySelect.value = entry.category ?? "";
    field.append(fieldLabel, categorySelect);
    row.append(field);

    const hint = document.createElement("span");
    hint.className = "mw-save-hint";
    hint.textContent = t("memory.saveHint");
    const spacer = document.createElement("span");
    spacer.className = "mw-spacer";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "mw-ghost";
    cancel.textContent = t("memory.cancel");
    cancel.addEventListener("click", () => {
      draft = undefined;
      if (!selected && snapshot) {
        const first = firstEntry();
        if (first) selected = first.ref;
      }
      paintList();
      paintDetail();
    });
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "mw-btn primary";
    save.textContent = t("memory.save");
    row.append(hint, spacer, cancel, save);

    form.append(top, textarea, row);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = textarea.value.trim();
      if (!text) {
        textarea.focus();
        return;
      }
      const title = heading.value.trim();
      const category = categorySelect.value || null;
      if (isNew) {
        const target = targetSelect?.value ?? "__global__";
        const scope = target === "__global__" ? "global" : "project";
        const path = scope === "project" ? target : undefined;
        void commit(
          () =>
            api.services.memory.add(
              {
                scope,
                text,
                title: title || undefined,
                category: category || undefined,
              },
              path,
            ),
          t("memory.saved"),
          { scope, path, text },
        );
      } else {
        void commit(
          () =>
            api.services.memory.update(
              entry.scope,
              entry.id,
              { text, title, category },
              entry.path,
            ),
          t("memory.saved"),
          { scope: entry.scope, path: entry.path, id: entry.id },
        );
      }
    });
    form.addEventListener("keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        form.requestSubmit();
      } else if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        cancel.click();
      }
    });
    return form;
  };

  const firstEntry = () => {
    const all = [
      ...(snapshot?.global ?? []).map((entry) => ({
        entry,
        ref: { kind: "entry", scope: "global", id: entry.id },
      })),
      ...projectList().flatMap((project) =>
        project.entries.map((entry) => ({
          entry,
          ref: { kind: "entry", scope: "project", path: project.path, id: entry.id },
        })),
      ),
    ].sort((a, b) => b.entry.updatedAt - a.entry.updatedAt);
    return all[0];
  };

  const renderInstructions = () => {
    instrEl.replaceChildren();
    const head = document.createElement("div");
    head.className = "mw-instr-head";
    head.innerHTML = `${ICONS.file}<span>${escapeHtml(t("memory.agentsTitle"))}</span>`;
    instrEl.append(head);
    for (const file of instructions) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "mw-instr-row";
      row.dataset.scope = file.scope;
      if (!file.exists) row.classList.add("missing");
      if (selected?.kind === "instruction" && selected.scope === file.scope) {
        row.classList.add("active");
      }
      row.title = file.path;
      const name = document.createElement("span");
      name.className = "mw-instr-name";
      name.textContent =
        file.scope === "global" ? t("memory.instructionGlobal") : t("memory.instructionProject");
      const state = document.createElement("span");
      state.className = "mw-instr-state";
      state.textContent = file.exists ? "AGENTS.md" : t("memory.instructionMissing");
      row.append(name, state);
      row.addEventListener("click", () => selectInstruction(file.scope));
      instrEl.append(row);
    }
  };

  const renderInstructionView = (file) => {
    const view = document.createElement("article");
    view.className = "mw-view";
    const top = document.createElement("div");
    top.className = "mw-view-top";
    const meta = document.createElement("div");
    meta.className = "mw-view-meta";
    const scope = document.createElement("span");
    scope.className = "mw-badge";
    scope.textContent = scopeLabel(file.scope);
    meta.append(scope);
    const actions = document.createElement("div");
    actions.className = "mw-view-actions";
    if (file.exists) {
      actions.append(
        iconButton(ICONS.external, t("memory.instructionOpen"), () => {
          api.ui.closeOverlay();
          void api.ui.openFile(file.path).catch(() => {
            api.ui.toast(t("memory.agentsMissing"), "warning");
          });
        }),
      );
    }
    top.append(meta, actions);
    view.append(top);

    const heading = document.createElement("h3");
    heading.className = "mw-view-title";
    heading.textContent =
      file.scope === "global" ? t("memory.instructionGlobal") : t("memory.instructionProject");
    view.append(heading);

    const path = document.createElement("div");
    path.className = "mw-path";
    const pathText = document.createElement("span");
    pathText.textContent = file.path;
    path.append(pathText);
    view.append(path);

    if (!file.exists) {
      const empty = emptyState(t("memory.instructionMissing"), t("memory.instructionMissingHint"));
      const create = document.createElement("button");
      create.type = "button";
      create.className = "mw-btn primary";
      create.textContent = t("memory.instructionCreate");
      create.addEventListener("click", () => void createInstruction(file.scope));
      empty.append(create);
      view.append(empty);
      return view;
    }
    const body = document.createElement("p");
    body.className = "mw-view-text mono";
    body.textContent = instructionError || instructionBody || t("memory.instructionEmpty");
    view.append(body);
    return view;
  };

  const paintDetail = () => {
    if (disposed) return;
    detailEl.replaceChildren();
    if (draft) {
      detailEl.append(renderEditor(draft.entry, draft.mode === "new"));
      return;
    }
    if (selected?.kind === "instruction") {
      const file = instructions.find((item) => item.scope === selected.scope);
      if (file) {
        detailEl.append(renderInstructionView(file));
        return;
      }
    }
    const entry = entryFor(selected);
    if (!entry) {
      detailEl.append(emptyState(t("memory.detailEmpty"), t("memory.detailEmptyHint")));
      return;
    }
    const project = selected.scope === "project" ? projectFor(selected.path) : undefined;
    const view = document.createElement("article");
    view.className = "mw-view";

    const top = document.createElement("div");
    top.className = "mw-view-top";
    const meta = document.createElement("div");
    meta.className = "mw-view-meta";
    const scope = document.createElement("span");
    scope.className = "mw-badge";
    scope.textContent = scopeLabel(entry.scope);
    meta.append(scope);
    if (project) {
      const name = document.createElement("span");
      name.className = "mw-badge name";
      name.textContent = project.name;
      meta.append(name);
    }
    if (entry.category) {
      const category = document.createElement("span");
      category.className = "mw-badge";
      category.textContent = t(`memory.category.${entry.category}`);
      meta.append(category);
    }
    if (entry.source) {
      const source = document.createElement("span");
      source.className = `mw-badge${entry.source === "auto" ? " auto" : ""}`;
      source.textContent = t(`memory.source.${entry.source}`);
      meta.append(source);
    }
    const date = formatDate(entry.updatedAt || entry.createdAt);
    if (date) {
      const time = document.createElement("span");
      time.className = "mw-view-time";
      time.textContent = t("memory.updated", { date });
      meta.append(time);
    }
    const actions = document.createElement("div");
    actions.className = "mw-view-actions";
    actions.append(
      iconButton(ICONS.pencil, t("memory.edit"), () =>
        setDraft({
          mode: "edit",
          entry: {
            scope: entry.scope,
            path: project?.path,
            id: entry.id,
            title: entry.title ?? "",
            text: entry.text,
            category: entry.category,
          },
        }),
      ),
      iconButton(ICONS.trash, t("memory.remove"), () => {
        if (!deleteArmed) {
          deleteArmed = true;
          api.ui.toast(`${t("memory.remove")}?`, "warning");
          clearTimeout(deleteTimer);
          deleteTimer = setTimeout(() => {
            deleteArmed = false;
          }, 2600);
          return;
        }
        deleteArmed = false;
        void commit(
          () => api.services.memory.remove(entry.scope, entry.id, project?.path),
          t("memory.removed"),
        );
      }),
    );
    top.append(meta, actions);
    view.append(top);

    if (project) {
      const path = document.createElement("div");
      path.className = "mw-path";
      const pathText = document.createElement("span");
      pathText.textContent = project.path;
      path.append(pathText);
      view.append(path);
    }

    if (entry.title) {
      const heading = document.createElement("h3");
      heading.className = "mw-view-title";
      heading.textContent = entry.title;
      view.append(heading);
    }
    const scopeEntries =
      entry.scope === "global" ? (snapshot?.global ?? []) : (project?.entries ?? []);
    const budget = entry.scope === "global" ? MEMORY_GLOBAL_MAX_CHARS : MEMORY_PROJECT_MAX_CHARS;
    const injected = planMemoryBudget(scopeEntries, budget).included.some(
      (candidate) => candidate.id === entry.id,
    );
    if (!injected) {
      const note = document.createElement("p");
      note.className = "mw-budget-note";
      note.textContent = t("memory.budget.dropped");
      view.append(note);
    }
    const body = document.createElement("p");
    body.className = `mw-view-text${entry.title ? "" : " lead"}`;
    body.textContent = entry.text;
    view.append(body);
    detailEl.append(view);
  };

  const commit = async (task, toast, ref) => {
    try {
      await task();
      snapshot = await api.services.memory.projects();
      error = undefined;
      draft = undefined;
      const target = ref ? entryFor({ kind: "entry", ...ref }) : undefined;
      if (target) {
        selected = { kind: "entry", scope: ref.scope, path: ref.path, id: ref.id };
      } else if (ref?.text) {
        const group =
          ref.scope === "global" ? snapshot.global : (projectFor(ref.path)?.entries ?? []);
        const match = group.find((entry) => entry.text === ref.text);
        if (match) {
          selected = { kind: "entry", scope: ref.scope, path: ref.path, id: match.id };
        }
      }
      if (!entryFor(selected)) {
        const first = firstEntry();
        selected = first?.ref;
      }
      paintChrome();
      paintList();
      renderInstructions();
      paintDetail();
      if (toast) api.ui.toast(toast, "success");
    } catch (cause) {
      api.ui.toast(cause instanceof Error ? cause.message : String(cause), "error");
    }
  };

  const load = async () => {
    try {
      [snapshot, instructions] = await Promise.all([
        api.services.memory.projects(),
        api.services.memory.instructions(),
      ]);
      error = undefined;
    } catch (cause) {
      error = `${t("memory.failed")}: ${cause instanceof Error ? cause.message : String(cause)}`;
    }
    if (disposed) return;
    if (selected?.kind === "entry" && !entryFor(selected)) {
      const first = firstEntry();
      selected = first?.ref;
    }
    paintChrome();
    paintList();
    renderInstructions();
    paintDetail();
  };

  root.querySelector('[data-action="close"]').addEventListener("click", () => api.ui.closeOverlay());
  root.querySelector('[data-action="new"]').addEventListener("click", () => {
    const project =
      selected?.kind === "entry" && selected.scope === "project"
        ? projectFor(selected.path)
        : currentProject();
    const scope = filter === "global" || !project ? "global" : "project";
    setDraft({
      mode: "new",
      entry: {
        scope,
        path: scope === "project" ? project.path : undefined,
        title: "",
        text: "",
        category: undefined,
      },
    });
  });
  searchInput.addEventListener("input", () => {
    query = searchInput.value;
    paintList();
  });
  autoBtn.addEventListener("click", () => {
    const next = snapshot?.autoCapture === false;
    void commit(
      () => api.services.memory.setAutoCapture(next),
      next ? t("memory.autoCaptureOn") : t("memory.autoCaptureOff"),
    );
  });
  clearBtn.addEventListener("click", () => {
    if (clearTimer) clearTimeout(clearTimer);
    if (!clearArmed) {
      clearArmed = true;
      paintChrome();
      clearTimer = setTimeout(() => {
        clearArmed = false;
        paintChrome();
      }, 2600);
      return;
    }
    clearArmed = false;
    void commit(async () => {
      await api.services.memory.clear("global");
      let next;
      for (const project of projectList()) {
        next = await api.services.memory.clear("project", project.path);
      }
      return next ?? api.services.memory.projects();
    }, t("memory.clearAllDone"));
  });

  const onChanged = () => void load();
  window.addEventListener("memory-changed", onChanged);
  const offWorkspace = api.events.on("workspace", () => void load());
  const offLocale = api.i18n.onChange(() => {
    paintChrome();
    paintList();
    renderInstructions();
    paintDetail();
  });

  paintChrome();
  void load();

  return () => {
    disposed = true;
    if (clearTimer) clearTimeout(clearTimer);
    if (deleteTimer) clearTimeout(deleteTimer);
    offWorkspace();
    offLocale();
    window.removeEventListener("memory-changed", onChanged);
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
