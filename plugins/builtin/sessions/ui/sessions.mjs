import { isProjectOpen, projectKey, switchProject, toggleProject } from "./expansion.mjs";
import { archivedDrawerRows, isActiveProject, projectOfSession, projectRows } from "./tree.mjs";

const ICONS = {
  plus: '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 4v12M4 10h12"/></svg>',
  search: '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8.6" cy="8.6" r="4.8"/><path d="m12.2 12.2 3.3 3.3"/></svg>',
  trash: '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M4.5 6.5h11M8 4h4M6.2 6.5l.7 9.2h6.2l.7-9.2"/></svg>',
  pencil: '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="m4.5 15.5.7-3.2 7.6-7.6a1.4 1.4 0 0 1 2 0l.5.5a1.4 1.4 0 0 1 0 2l-7.6 7.6-3.2.7Z"/></svg>',
  history:
    '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 10a7.5 7.5 0 1 0 7.5-7.5A8.12 8.12 0 0 0 4.38 4.78L2.5 6.67"/><path d="M2.5 2.5v4.17h4.17"/><path d="M10 5.83V10l3.33 1.67"/></svg>',
  pin: '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M7.4 3.5h5.2l-.7 4.2 2.6 2.4H5.5l2.6-2.4z"/><path d="M10 10.1v6.2"/></svg>',
  archive: '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3.5" y="4.5" width="13" height="3.4" rx=".8"/><path d="M4.6 7.9v7.6h10.8V7.9M8.2 10.6h3.6"/></svg>',
  export: '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M10 3.6v8.2M6.8 8.8 10 12l3.2-3.2"/><path d="M4.4 13.4v2.4h11.2v-2.4"/></svg>',
  copy: '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="7" y="7" width="8" height="8" rx="1.4"/><path d="M5 12.5V5.4A1.4 1.4 0 0 1 6.4 4h7.1"/></svg>',
  alert: '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M10 3.2 17 16H3z"/><path d="M10 7.6v3.7M10 13.5v.2" stroke-linecap="round"/></svg>',
  more: '<svg viewBox="0 0 20 20" width="13" height="13" fill="currentColor"><circle cx="4.5" cy="10" r="1.2"/><circle cx="10" cy="10" r="1.2"/><circle cx="15.5" cy="10" r="1.2"/></svg>',
  folder:
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/></svg>',
  reveal:
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10.7 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v4.1"/><path d="m21 21-1.9-1.9"/><circle cx="17" cy="17" r="3"/></svg>',
  chevron:
    '<svg viewBox="0 0 20 20" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m7 5.5 4.5 4.5L7 14.5"/></svg>',
};

const STYLE = `
[data-pw-ui="sessions"] { display:flex; flex-direction:column; height:100%; min-height:0; gap:10px; }
/* Inset the whole field, glyph included, instead of padding the wrapper: the
   glyph is absolutely positioned against this box, so moving only the input
   shrank the gap between the magnifier and the frame from 9px to 6px. */
[data-pw-ui="sessions"] .s-search { position:relative; margin-right:4px; }
/* left = the field's own inset (4px) + the column inset, so the glyph still
   lines up with the compose icon even though the box moved in. */
/* The field is inset by 4px, and an absolutely positioned child resolves
   against the padding box — so subtract that 4px to keep the glyph on the same
   line as the compose icon above it. */
/* The wrapper sits 4px in from the column, so 6 here lands the glyph on the
   same line as the compose icon (4 + 6 = the column inset). */
[data-pw-ui="sessions"] .s-search svg { position:absolute; left:var(--sidebar-inset, 10px); top:50%; transform:translateY(-50%); color:var(--color-text-dim); }
[data-pw-ui="sessions"] .s-search input { width:100%; box-sizing:border-box; padding:5px 9px 5px 28px; border:1px solid var(--color-border); border-radius:7px; background:var(--color-code-bg); color:var(--color-text); font:400 var(--sidebar-text-body)/1.3 var(--font-ui); outline:none; }
[data-pw-ui="sessions"] .s-search input:focus { border-color:var(--color-border-strong); box-shadow:0 0 0 2px var(--color-accent-soft); }
[data-pw-ui="sessions"] .s-list { display:flex; flex-direction:column; gap:2px; overflow:auto; min-height:0; padding-right:2px; }
[data-pw-ui="sessions"] .s-item { position:relative; padding:3px 8px 3px 9px; border-radius:7px; border:1px solid transparent; cursor:pointer; transition:background .14s ease, border-color .14s ease; }
[data-pw-ui="sessions"] .s-item.active { background:color-mix(in srgb, var(--color-text) 7%, var(--color-sidebar)); }
[data-pw-ui="sessions"] .s-item:hover { background:var(--color-selection); }
/* Two levels, not one: the folder is the heading (12.5/600) and the conversation
   is its content (12.5/400). Matching weights made every session look like a
   heading and every group divider look like a caption. */
[data-pw-ui="sessions"] .s-name { font:var(--sidebar-weight-body) var(--sidebar-text-body)/15px var(--font-ui); color:var(--color-text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
/* The title is its own element so the marquee can measure it alone. */
[data-pw-ui="sessions"] .s-title { display:inline; }
/* The short id belongs to the metadata line: it identifies the row, it is not part
   of its name, and putting it beside the name cost the name a sixth of the row. */
[data-pw-ui="sessions"] .s-id { flex:none; letter-spacing:.02em; }
[data-pw-ui="sessions"] .s-item.needs-room:hover, [data-pw-ui="sessions"] .s-item.needs-room:focus-within { padding-right:92px; }
[data-pw-ui="sessions"] .s-item:hover .s-title[data-marquee="true"] { text-overflow:clip; animation:s-marquee var(--s-marquee-duration, 4s) linear infinite alternate; }
@keyframes s-marquee { from { text-indent:0; } to { text-indent:var(--s-marquee-shift, 0); } }
@media (prefers-reduced-motion: reduce) { [data-pw-ui="sessions"] .s-item:hover .s-title[data-marquee="true"] { animation:none; } }
[data-pw-ui="sessions"] .s-pin { display:inline-grid; place-items:center; width:12px; margin-right:5px; color:var(--color-accent); vertical-align:-2px; }
/* A section label, not a row: smaller than a conversation, but medium weight so
   it reads as a control rather than a disabled caption. */
/* A group heading, peer to the projects label — not a caption under it. It was
   smaller than the session titles it introduces, so the drawer read as disabled
   furniture. Same size and weight as a folder name; the icon and the toggle
   behaviour are what say it is a control. */
[data-pw-ui="sessions"] .s-archive-toggle { display:flex; align-items:center; gap:6px; align-self:flex-start; margin:8px 2px 2px calc(var(--sidebar-inset, 10px) - 6px); padding:4px 6px; border:0; background:transparent; color:var(--color-text); font:var(--sidebar-weight-group) var(--sidebar-text-group) var(--font-ui); cursor:pointer; border-radius:6px; }
[data-pw-ui="sessions"] .s-archive-toggle:hover { color:var(--color-text); background:var(--color-selection); }
/* 6px around a middot was sized for the older, taller row; at this density it reads
   as a gap rather than a separator. */
[data-pw-ui="sessions"] .s-meta { display:flex; gap:4px; align-items:center; min-width:0; margin-top:0; white-space:nowrap; font:var(--sidebar-weight-meta) var(--sidebar-text-meta)/1.15 var(--font-mono); color:var(--color-text-dim); transition:opacity .12s ease; }
[data-pw-ui="sessions"] .s-meta .s-count, [data-pw-ui="sessions"] .s-meta .s-dot, [data-pw-ui="sessions"] .s-meta .s-started { flex:none; }
[data-pw-ui="sessions"] .s-meta .s-time { flex:0 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; }
[data-pw-ui="sessions"] .s-item:hover .s-meta, [data-pw-ui="sessions"] .s-item:focus-within .s-meta { opacity:.55; }
[data-pw-ui="sessions"] .s-live { display:inline-block; width:6px; height:6px; margin:0 7px 1px 0; border-radius:50%; background:var(--color-accent); vertical-align:middle; animation:s-pulse 1.4s ease-in-out infinite; }
@keyframes s-pulse { 0%,100% { opacity:.35 } 50% { opacity:1 } }
[data-pw-ui="sessions"] .s-attention { display:inline-block; flex:none; width:6px; height:6px; border-radius:50%; }
[data-pw-ui="sessions"] .s-attention.done { background:var(--color-success); }
[data-pw-ui="sessions"] .s-attention.error { background:var(--color-danger); }
[data-pw-ui="sessions"] .s-actions { position:absolute; right:5px; top:50%; display:flex; align-items:center; gap:2px; padding:0; border:0; background:transparent; opacity:0; visibility:hidden; pointer-events:none; transform:translateY(-50%); transition:opacity .1s ease; }
[data-pw-ui="sessions"] .s-item:hover .s-actions, [data-pw-ui="sessions"] .s-item:focus-within .s-actions { opacity:1; visibility:visible; pointer-events:auto; }
[data-pw-ui="sessions"] .s-icon-btn { position:relative; display:grid; place-items:center; width:24px; height:24px; padding:0; border:0; border-radius:5px; background:transparent; color:var(--color-text-muted); cursor:pointer; }
[data-pw-ui="sessions"] .s-icon-btn svg { width:15px; height:15px; }
[data-pw-ui="sessions"] .s-icon-btn:hover { color:var(--color-text); }
[data-pw-ui="sessions"] .s-empty { padding:22px 8px; text-align:center; color:var(--color-text-dim); font-size:var(--sidebar-text-body); line-height:1.6; }
[data-pw-ui="sessions"] .s-rename { width:100%; box-sizing:border-box; border:1px solid var(--color-accent); border-radius:4px; padding:3px 5px; background:var(--color-code-bg); color:var(--color-text); font:var(--sidebar-weight-group) var(--sidebar-text-group) var(--font-ui); outline:none; }
[data-pw-ui="sessions"] .s-item.editing .s-name, [data-pw-ui="sessions"] .s-item.editing .s-meta { display:none; }
[data-pw-ui="sessions"] .s-menu { position:fixed; z-index:80; min-width:160px; padding:3px; border:1px solid var(--color-border-strong); border-radius:7px; background:var(--color-panel); box-shadow:0 16px 44px var(--color-shadow); }
[data-pw-ui="sessions"] .s-menu-item { display:flex; align-items:center; gap:7px; width:100%; padding:4px 7px; border:0; border-radius:4px; background:transparent; color:var(--color-text); font:400 var(--sidebar-text-body)/1.35 var(--font-ui); text-align:left; cursor:pointer; }
[data-pw-ui="sessions"] .s-menu-item svg { flex:none; color:var(--color-text-dim); }
[data-pw-ui="sessions"] .s-menu-item:hover { background:var(--color-selection); }
[data-pw-ui="sessions"] .s-menu-item.danger { color:var(--color-danger); }
[data-pw-ui="sessions"] .s-menu-item.danger svg { color:var(--color-danger); }
[data-pw-ui="sessions"] .s-menu-sep { height:1px; margin:3px 5px; background:var(--color-border); }
[data-pw-ui="sessions"] .s-projects { display:flex; flex-direction:column; gap:2px; }
/* The chevron is the tree's leftmost mark, so it sets this column's start line.
   Without the inset the row was flush with the panel edge and the folder glyph
   landed 14px right of the compose icon above it. */
[data-pw-ui="sessions"] .s-project { display:flex; align-items:center; gap:2px; padding-left:8.5px; border-radius:7px; }
[data-pw-ui="sessions"] .s-project:hover { background:var(--color-selection); }
[data-pw-ui="sessions"] .s-project-toggle { flex:none; display:grid; place-items:center; width:14px; height:26px; padding:0; border:0; border-radius:4px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
/* No background of its own: the whole row already tints on hover, so a second
   layer on the chevron painted the same colour twice and the chevron looked like
   a separate control floating inside the highlight. Only the icon brightens. */
[data-pw-ui="sessions"] .s-project-toggle:hover { color:var(--color-text); }
[data-pw-ui="sessions"] .s-project-chevron { display:grid; place-items:center; transition:transform .13s ease; }
[data-pw-ui="sessions"] .s-project.active .s-project-chevron { color:var(--color-accent); }
[data-pw-ui="sessions"] .s-project[data-open="true"] .s-project-chevron { transform:rotate(90deg); }
[data-pw-ui="sessions"] .s-project-select { flex:1; min-width:0; display:flex; align-items:center; gap:7px; padding:4px 6px 4px 0; border:0; background:transparent; color:var(--color-text); cursor:pointer; text-align:left; font:inherit; }
[data-pw-ui="sessions"] .s-project-new { flex:none; display:grid; place-items:center; width:22px; height:22px; margin-right:4px; padding:0; border:0; border-radius:5px; background:transparent; color:var(--color-text-dim); opacity:.55; cursor:pointer; transition:opacity .12s ease, color .12s ease; }
[data-pw-ui="sessions"] .s-project:hover .s-project-new, [data-pw-ui="sessions"] .s-project:focus-within .s-project-new { opacity:1; }
/* Same rule as the "more" button: the row is already tinted, so only the glyph
   changes on hover. */
[data-pw-ui="sessions"] .s-project-new:hover { color:var(--color-text); }
[data-pw-ui="sessions"] .s-project-more { flex:none; display:grid; place-items:center; width:22px; height:22px; padding:0; border:0; border-radius:5px; background:transparent; color:var(--color-text-dim); opacity:0; cursor:pointer; transition:opacity .12s ease, color .12s ease; }
[data-pw-ui="sessions"] .s-project:hover .s-project-more, [data-pw-ui="sessions"] .s-project:focus-within .s-project-more { opacity:.85; }
/* No background of its own — the row already tints on hover, and a second layer
   of the same colour made the button look like a control floating inside the
   highlight. Only the glyph brightens. */
[data-pw-ui="sessions"] .s-project-more:hover { opacity:1; color:var(--color-text); }
[data-pw-ui="sessions"] .s-project-folder { flex:none; display:grid; place-items:center; color:var(--color-text-dim); }
[data-pw-ui="sessions"] .s-project.active .s-project-folder { color:var(--color-accent); }
[data-pw-ui="sessions"] .s-project .w-project-name { flex:1; min-width:0; font:var(--sidebar-weight-group) var(--sidebar-text-group) var(--font-ui); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
[data-pw-ui="sessions"] .s-project-alias { flex:1; min-width:0; height:23px; margin-right:6px; padding:2px 6px; font:var(--sidebar-weight-group) var(--sidebar-text-group) var(--font-ui); }
[data-pw-ui="sessions"] .s-project-warn { flex:none; display:grid; place-items:center; width:18px; height:18px; color:var(--color-warning); cursor:help; }
[data-pw-ui="sessions"] .s-project-attention { flex:none; display:inline-flex; align-items:center; justify-content:center; min-width:15px; height:15px; padding:0 4px; border-radius:999px; font:600 var(--sidebar-text-meta) var(--font-mono); }
[data-pw-ui="sessions"] .s-project-attention.done { background:color-mix(in srgb, var(--color-success) 15%, transparent); color:var(--color-success); }
[data-pw-ui="sessions"] .s-project-attention.error { background:color-mix(in srgb, var(--color-danger) 15%, transparent); color:var(--color-danger); }
[data-pw-ui="sessions"] .s-project-body { display:flex; flex-direction:column; gap:2px; margin:1px 0 5px 13px; padding-left:9px; border-left:1px solid var(--color-border); }
/* The drawer spans projects, so it hangs off the panel edge rather than any one
   folder's rail — and its rows keep the same indent as a project's sessions so
   the eye reads them as conversations, not as another level. */
[data-pw-ui="sessions"] .s-archive-drawer { display:flex; flex-direction:column; gap:2px; margin:1px 0 0 13px; padding-left:9px; border-left:1px solid var(--color-border); }
/* Pinned to the foot of the column: the session list above it scrolls, this does
   not. It grows only while the drawer is open, and caps itself so a large archive
   can never push the toggle off the bottom. */
[data-pw-ui="sessions"] .s-footer { flex:none; display:flex; flex-direction:column; min-height:0; margin-top:auto; }
[data-pw-ui="sessions"] .s-footer[data-open="true"] .s-archive-drawer { overflow-y:auto; max-height:40vh; }
[data-pw-ui="sessions"] .s-owner { flex:0 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; color:var(--color-text-dim); opacity:.8; }
[data-pw-ui="sessions"] .s-project-empty { padding:9px 8px 11px; color:var(--color-text-dim); font:var(--sidebar-weight-meta) var(--sidebar-text-meta)/1.5 var(--font-ui); text-align:left; }
`;

export function mount(root, api) {
  const t = api.i18n.t;
  root.dataset.pwUi = "sessions";
  root.innerHTML = `
    <style>${STYLE}</style>
    <label class="s-search">${ICONS.search}<input data-role="search" placeholder="${t("sessions.search")}" spellcheck="false" /></label>
    <div class="s-list" data-role="list"></div>
    <div class="s-footer" data-role="archive"></div>
  `;

  const list = root.querySelector('[data-role="list"]');
  const archiveHost = root.querySelector('[data-role="archive"]');
  const search = root.querySelector('[data-role="search"]');
  const offLocale = api.i18n.onChange(() => {
    search.placeholder = t("sessions.search");
    render();
  });
  let sessions = [];
  let filter = "";
  let editing = null;
  let editingProject = null;
  let aliasDraft = "";
  let showArchived = false;
  let projects = [];
  let activePath = "";
  // Which workspace the cached session list belongs to. Rendering trusts the
  // list only for this path, so a refresh that lands mid-switch can never paint
  // another project's conversations under the active row.
  let sessionsPath = "";
  let overrides = new Map();
  const remoteSessions = new Map();
  const remoteLoads = new Map();

  const relative = (iso) => api.i18n.formatCompactAge(iso);

  const matches = (session) => {
    if (!filter) return true;
    return `${session.name ?? ""} ${session.firstMessage}`.toLowerCase().includes(filter);
  };

  const projectName = (path) => {
    const row = projects.find((project) => project.path === path);
    if (row?.name) return row.name;
    const parts = String(path ?? "").split("/").filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : path;
  };

  const loadProject = async (path) => {
    const key = projectKey(path);
    const seq = (remoteLoads.get(key) ?? 0) + 1;
    remoteLoads.set(key, seq);
    const rows = await api.services.workspace.sessions(path).catch(() => []);
    if (remoteLoads.get(key) === seq) remoteSessions.set(key, rows);
  };

  /**
   * The archive drawer, once for the whole list.
   *
   * It used to render inside each project body, so archiving three sessions in
   * three projects grew three separate "Hide archived (n)" rows — each one a
   * different count, all sharing one open/closed flag, so opening the first
   * also opened the others. Archiving is a cross-project concept; the drawer
   * belongs at the foot of the column, not under every folder.
   */
  const paintArchivedDrawer = (container, archived) => {
    container.dataset.open = String(archived.length > 0 && (showArchived || Boolean(filter)));
    if (archived.length === 0) return;
    const toggle = document.createElement("button");
    toggle.className = "s-archive-toggle";
    toggle.dataset.action = "toggle-archived";
    toggle.setAttribute("aria-expanded", String(showArchived));
    toggle.innerHTML = `${ICONS.archive}<span>${t(
      showArchived ? "sessions.hideArchived" : "sessions.showArchived",
      { count: archived.length },
    )}</span>`;
    toggle.addEventListener("click", () => {
      showArchived = !showArchived;
      render();
    });
    container.appendChild(toggle);
    if (!showArchived && !filter) return;
    const drawer = document.createElement("div");
    drawer.className = "s-archive-drawer";
    for (const session of archived) {
      // Say where each row came from: the drawer spans every project, so a bare
      // title under the last folder reads as a session of that folder.
      const owner = projectOfSession({
        id: session.id,
        cwd: activePath,
        sessions,
        sessionsPath,
        remote: remoteSessions,
      });
      drawer.appendChild(renderSession(session, undefined, owner ? projectName(owner) : undefined));
    }
    container.appendChild(drawer);
  };

  const paintActiveList = (container, rows) => {
    const available = rows.filter((session) => !session.archived);
    for (const session of available.filter((session) => session.pinned)) {
      container.appendChild(renderSession(session));
    }
    for (const session of available.filter((session) => !session.pinned)) {
      container.appendChild(renderSession(session));
    }
  };

  let sessionMenu = null;
  /**
   * What the open menu is about — a session id, or `project:<path>`.
   *
   * Element identity does not work as the toggle key: the row is re-rendered
   * between clicks, so `anchor === previousAnchor` is always false and every
   * re-click looked like a fresh open.
   */
  let sessionMenuKey = null;
  const onMenuOutside = (event) => {
    if (!sessionMenu) return;
    if (sessionMenu.contains(event.target)) return;
    // mousedown runs before click. Closing here when the press lands on the
    // trigger means the click that follows always sees "no menu open" and
    // re-creates it, so the button can never dismiss its own menu. The trigger
    // is marked with data-menu-trigger for exactly this check.
    if (event.target instanceof Element && event.target.closest("[data-menu-trigger]")) return;
    closeSessionMenu();
  };
  const onMenuKey = (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeSessionMenu();
  };
  const closeSessionMenu = () => {
    if (!sessionMenu) return;
    sessionMenu.remove();
    sessionMenu = null;
    sessionMenuKey = null;
    document.removeEventListener("mousedown", onMenuOutside, true);
    document.removeEventListener("keydown", onMenuKey, true);
    window.removeEventListener("scroll", closeSessionMenu, true);
    window.removeEventListener("resize", closeSessionMenu);
  };
  const sessionMenuItem = (menu, label, icon, action, danger = false) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `s-menu-item${danger ? " danger" : ""}`;
    button.setAttribute("role", "menuitem");
    button.innerHTML = `${icon}<span>${escapeHtml(label)}</span>`;
    button.addEventListener("click", () => {
      closeSessionMenu();
      void action();
    });
    menu.appendChild(button);
  };
  const exportSession = async (session) => {
    try {
      const file = await api.services.sessions.exportAs(session.id);
      if (!file) return;
      api.ui.toast(t("sessions.exported", { path: file }), "success");
    } catch (error) {
      api.ui.toast(String(error?.message ?? error), "error");
    }
  };
  const copySessionPath = async (session) => {
    try {
      await navigator.clipboard.writeText(session.path);
      api.ui.toast(t("sessions.pathCopied"), "success");
    } catch (error) {
      api.ui.toast(String(error?.message ?? error), "error");
    }
  };
  const deleteSession = async (session) => {
    if (!window.confirm(t("sessions.confirmDelete"))) return;
    await api.services.sessions.remove(session.id);
    refresh();
  };
  const openSessionMenu = (session, anchor) => {
    // Toggle on the session id, not the element: the row is re-rendered between
    // clicks, so an identity check is always false and never closes.
    const key = `session:${session.id}`;
    const reopening = sessionMenuKey === key;
    closeSessionMenu();
    if (reopening) return;
    const menu = document.createElement("div");
    menu.className = "s-menu";
    menu.setAttribute("role", "menu");
    sessionMenuItem(menu, t("sessions.rename"), ICONS.pencil, () => {
      editing = session.id;
      render();
    });
    sessionMenuItem(menu, t("sessions.export"), ICONS.export, () => exportSession(session));
    sessionMenuItem(menu, t("sessions.copyPath"), ICONS.copy, () => copySessionPath(session));
    const separator = document.createElement("div");
    separator.className = "s-menu-sep";
    menu.appendChild(separator);
    sessionMenuItem(menu, t("sessions.delete"), ICONS.trash, () => deleteSession(session), true);
    menu.style.left = "-9999px";
    menu.style.top = "-9999px";
    root.appendChild(menu);
    sessionMenu = menu;
    sessionMenuKey = key;
    const rect = anchor.getBoundingClientRect();
    const left = Math.max(
      8,
      Math.min(rect.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8),
    );
    const top = Math.max(
      8,
      Math.min(rect.bottom + 4, window.innerHeight - menu.offsetHeight - 8),
    );
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    document.addEventListener("mousedown", onMenuOutside, true);
    document.addEventListener("keydown", onMenuKey, true);
    window.addEventListener("scroll", closeSessionMenu, true);
    window.addEventListener("resize", closeSessionMenu);
  };

  const removeProject = async (project) => {
    if (project.active && projects.length <= 1) {
      api.ui.toast(t("sessions.keepOneProject"), "warning");
      return;
    }
    if (!window.confirm(t("sessions.removeProjectConfirm", { name: project.name }))) return;
    try {
      await api.services.workspace.remove(project.path);
      api.ui.toast(t("sessions.removeProjectDone", { name: project.name }), "success");
      await refresh();
    } catch (error) {
      api.ui.toast(String(error?.message ?? error), "error");
    }
  };

  const revealProject = async (project) => {
    try {
      await api.services.files.reveal(project.path);
    } catch (error) {
      api.ui.toast(String(error?.message ?? error), "error");
    }
  };

  /**
   * The project row has no session to act on, so it gets its own menu. Editing
   * changes only the display name; removing only drops the folder from the
   * list, so disk and transcripts stay put and it is safe to re-add later.
   */
  const openProjectMenu = (project, anchor) => {
    // Same toggle contract, keyed on the project rather than the button.
    const key = `project:${project.path}`;
    const reopening = sessionMenuKey === key;
    closeSessionMenu();
    if (reopening) return;
    const menu = document.createElement("div");
    menu.className = "s-menu";
    menu.setAttribute("role", "menu");
    sessionMenuItem(menu, t("sessions.renameProject"), ICONS.pencil, () => {
      editingProject = project.path;
      aliasDraft = project.name;
      render();
    });
    sessionMenuItem(menu, t("sessions.revealInFinder"), ICONS.reveal, () =>
      revealProject(project),
    );
    const separator = document.createElement("div");
    separator.className = "s-menu-sep";
    menu.appendChild(separator);
    sessionMenuItem(
      menu,
      t("sessions.removeProject"),
      ICONS.trash,
      () => removeProject(project),
      true,
    );
    menu.style.left = "-9999px";
    menu.style.top = "-9999px";
    root.appendChild(menu);
    sessionMenu = menu;
    sessionMenuKey = key;
    const rect = anchor.getBoundingClientRect();
    const left = Math.max(
      8,
      Math.min(rect.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8),
    );
    const top = Math.max(
      8,
      Math.min(rect.bottom + 4, window.innerHeight - menu.offsetHeight - 8),
    );
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    document.addEventListener("mousedown", onMenuOutside, true);
    document.addEventListener("keydown", onMenuKey, true);
    window.addEventListener("scroll", closeSessionMenu, true);
    window.addEventListener("resize", closeSessionMenu);
  };

  const paintProject = (container, project) => {
    const key = projectKey(project.path);
    // The workspace cwd is the only source of truth for "active": a project
    // row's own flag can be one refresh behind the session list next to it,
    // which used to attach one project's conversations to another row.
    const isActive = isActiveProject(key, activePath);
    const rows = projectRows({
      path: key,
      cwd: activePath,
      sessions,
      sessionsPath,
      remote: remoteSessions,
    });
    const runningHere = rows.filter((session) => session.running && !session.archived).length;
    const attentionRows = rows.filter(
      (session) => session.attention && !session.archived && !session.running,
    );
    const attentionTone = attentionRows.some((session) => session.attention === "error")
      ? "error"
      : "done";
    const matchedRows = rows.filter(matches);
    const available = matchedRows.filter((session) => !session.archived);
    if (filter && available.length === 0 && !isActive) return;
    const open = isProjectOpen(overrides, project.path, {
      active: isActive,
      filtering: Boolean(filter),
    });
    const header = document.createElement("div");
    header.className = `s-project${isActive ? " active" : ""}`;
    header.dataset.testid = "project-row";
    header.dataset.path = project.path;
    if (isActive) header.setAttribute("aria-current", "true");
    if (open) header.dataset.open = "true";
    const selectMarkup =
      editingProject === project.path
        ? `<input class="s-rename s-project-alias" data-role="alias" value="${escapeHtml(
            aliasDraft,
          )}" placeholder="${escapeHtml(
            t("sessions.aliasPlaceholder"),
          )}" spellcheck="false" aria-label="${escapeHtml(
            t("sessions.renameProject"),
          )}" />`
        : `<button class="s-project-select" type="button" data-action="select" title="${escapeHtml(
            t("sessions.switchTo", { name: project.name }),
          )}">
        <span class="s-project-folder">${ICONS.folder}</span>
        <span class="w-project-name">${escapeHtml(project.name)}</span>
        ${
          attentionRows.length > 0
            ? `<span class="s-project-attention ${attentionTone}" title="${escapeHtml(
                t("sessions.attentionProject", { count: attentionRows.length }),
              )}" aria-label="${escapeHtml(
                t("sessions.attentionProject", { count: attentionRows.length }),
              )}">${attentionRows.length}</span>`
            : ""
        }
        ${
          runningHere > 1
            ? `<span class="s-project-warn" title="${escapeHtml(
                t("sessions.conflictHint", { count: runningHere }),
              )}" aria-label="${escapeHtml(t("sessions.conflictHint", { count: runningHere }))}">${ICONS.alert}</span>`
            : ""
        }
      </button>`;
    header.innerHTML = `
      <button class="s-project-toggle" type="button" data-action="toggle" aria-expanded="${open}" title="${t(
        open ? "sessions.hideConversations" : "sessions.showConversations",
      )}" aria-label="${t(
        open ? "sessions.hideConversations" : "sessions.showConversations",
      )}"><span class="s-project-chevron">${ICONS.chevron}</span></button>
      ${selectMarkup}
      <button class="s-project-more" type="button" data-menu-trigger data-action="more" aria-label="${escapeHtml(
        t("sessions.projectMenu", { name: project.name }),
      )}" aria-haspopup="menu">${ICONS.more}</button>
      <button class="s-project-new" type="button" data-action="new" aria-label="${escapeHtml(
        t("sessions.newIn", { name: project.name }),
      )}">${ICONS.plus}</button>
    `;
    container.appendChild(header);
    header.querySelector('[data-action="toggle"]').addEventListener("click", async () => {
      const willOpen = !isProjectOpen(overrides, project.path, { active: isActive });
      overrides = toggleProject(overrides, project.path, { active: isActive });
      if (willOpen && !isActive && !remoteSessions.has(key)) {
        await loadProject(project.path);
      }
      render();
    });
    const aliasInput = header.querySelector('[data-role="alias"]');
    if (aliasInput) {
      let settled = false;
      const finish = async (save) => {
        if (settled) return;
        settled = true;
        const value = aliasInput.value;
        editingProject = null;
        if (!save || value.trim() === project.name.trim()) {
          render();
          return;
        }
        try {
          await api.services.workspace.setAlias(project.path, value);
          await refresh();
        } catch (error) {
          api.ui.toast(String(error?.message ?? error), "error");
          render();
        }
      };
      aliasInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          void finish(true);
        } else if (event.key === "Escape" && !event.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          void finish(false);
        }
      });
      aliasInput.addEventListener("blur", () => void finish(true));
      requestAnimationFrame(() => {
        aliasInput.focus();
        aliasInput.select();
      });
    }
    header.querySelector('[data-action="select"]')?.addEventListener("click", async (event) => {
      event.stopPropagation();
      if (isActive) {
        if (!open) {
          overrides = toggleProject(overrides, project.path, { active: true });
          render();
        }
        return;
      }
      await api.services.workspace.switch(project.path);
      await refresh();
    });
    header.querySelector('[data-action="new"]').addEventListener("click", async (event) => {
      event.stopPropagation();
      try {
        await api.services.workspace.newSession(project.path);
        await refresh();
      } catch (error) {
        api.ui.toast(String(error?.message ?? error), "error");
      }
    });
    header.querySelector('[data-action="more"]').addEventListener("click", (event) => {
      event.stopPropagation();
      openProjectMenu(project, event.currentTarget);
    });
    if (!open) return;
    const body = document.createElement("div");
    body.className = "s-project-body";
    if (isActive) {
      paintActiveList(body, matchedRows);
      if (body.childElementCount === 0) {
        body.innerHTML = `<div class="s-empty s-project-empty">${
          filter ? t("sessions.noMatch") : t("sessions.noSessions") + " " + t("sessions.startOne")
        }</div>`;
      }
    } else if (available.length === 0) {
      body.innerHTML = `<div class="s-project-empty">${t("sessions.noSessions")}</div>`;
    } else {
      for (const session of available) body.appendChild(renderSession(session, project.path));
    }
    container.appendChild(body);
  };

  const render = () => {
    // Background refreshes rebuild the tree; while the alias input is open that
    // would wipe the caret and the draft, so leave the row alone until it is
    // committed or cancelled.
    if (editingProject && list.querySelector('[data-role="alias"]')) return;
    // The tree is rebuilt on every refresh; keep the viewport pinned so a
    // session switch never scrolls the list out from under the pointer.
    const scrollTop = list.scrollTop;
    try {
      list.innerHTML = "";
      archiveHost.innerHTML = "";
      const matched = sessions.filter(matches);
      // Every archived session in every project, so the drawer at the foot of
      // the column counts once instead of once per folder.
      const archived = archivedDrawerRows(sessions, matches);
      if (projects.length === 0) {
        if (matched.length === 0) {
          list.innerHTML = `<div class="s-empty">${
            filter
              ? t("sessions.noMatch")
              : `${t("sessions.noSessions")}<br />${t("sessions.startOne")}`
          }</div>`;
          return;
        }
        paintActiveList(list, matched);
        paintArchivedDrawer(archiveHost, archived);
        return;
      }
      // Order is the user's project order, not recency: switching into a group
      // must not hoist it to the top and yank the rows around.
      const container = document.createElement("div");
      container.className = "s-projects";
      list.appendChild(container);
      for (const project of projects) paintProject(container, project);
      paintArchivedDrawer(archiveHost, archived);
    } finally {
      if (list.scrollTop !== scrollTop) list.scrollTop = scrollTop;
    }
  };

  /**
   * One conversation row.
   *
   * `projectPath` marks a row that lives under *another* project's folder (click
   * it and the workspace switches). `ownerLabel` is the different job the archive
   * drawer needs: the row is yours, but it came from somewhere, and the drawer
   * lists several projects at once.
   */
  /**
   * The short id shown next to a session name.
   *
   * Two conversations can be called the same thing; they cannot share an id, and
   * this is what tells them apart.
   *
   * Not the first group alone. Session ids are UUIDv7, whose leading bits are a
   * millisecond timestamp — two sessions started in the same few seconds share
   * their whole first group, and the first version of this did exactly that to two
   * rows sitting next to each other. Taking the head of both the timestamp and the
   * random part is what makes it a short hash rather than a short clock.
   */
  const shortId = (id) => {
    const [stamp = "", random = ""] = String(id ?? "").split("-");
    // Four of the timestamp, then the first group of the random part: `01a2-17f4`.
    // Eight characters stay scannable, the hyphen keeps the two halves from reading
    // as one number, and the random group is what stops two sessions created in the
    // same millisecond from printing the same label.
    return `${stamp.slice(0, 4)}-${random.slice(0, 4)}`;
  };

  /**
   * The start time, but only when it says something the relative time does not.
   *
   * The row has one line for `id · count · started · last active`, and on a
   * half-hour-old session "started 21:00" and "13 分钟" describe the same moment
   * twice. The start earns its width only once the two have drifted apart, which is
   * exactly when the reader can no longer infer it.
   */
  const STARTED_DISTINCT_MS = 60 * 60 * 1000;

  const startTime = (session) => {
    const created = Date.parse(session.created ?? "");
    const modified = Date.parse(session.modified ?? "");
    if (!Number.isFinite(created)) return "";
    if (Number.isFinite(modified) && modified - created < STARTED_DISTINCT_MS) return "";
    const at = startedAt(session);
    if (!at) return "";
    return `<span class="s-dot">·</span><span class="s-started" title="${escapeHtml(
      t("sessions.startedTitle", { at }),
    )}">${escapeHtml(at)}</span>`;
  };

  /** First start, in the compact form the row has room for. */
  const startedAt = (session) => {
    const at = Date.parse(session.created ?? "");
    if (!Number.isFinite(at)) return "";
    return new Date(at).toLocaleString(api.i18n.locale ?? "zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const renderSession = (session, projectPath, ownerLabel) => {
    const foreign = Boolean(projectPath);
    const item = document.createElement("div");
    item.className = `s-item${foreign ? " foreign" : ""}${session.active ? " active" : ""}${
      session.pinned ? " pinned" : ""
    }${session.running ? " running" : ""}${editing === session.id ? " editing" : ""}`;
    item.dataset.sessionId = session.id;
    if (foreign) item.title = t("sessions.openIn", { name: projectName(projectPath) });
    const title = session.name || session.firstMessage || t("sessions.untitled");
    item.innerHTML = `
      <div class="s-name">${
        session.pinned ? `<span class="s-pin">${ICONS.pin}</span>` : ""
      }${
        session.running
          ? `<span class="s-live" role="img" aria-label="${t("sessions.running")}" title="${t(
              "sessions.running",
            )}"></span>`
          : ""
      }<span class="s-title">${escapeHtml(title)}</span></div>
      <div class="s-meta"><span class="s-id" title="${t("sessions.idTitle", {
        id: session.id,
      })}">${shortId(session.id)}</span><span class="s-dot">·</span>${
        session.attention && !session.running
          ? `<span class="s-attention ${session.attention}" role="img" title="${escapeHtml(
              t(session.attention === "error" ? "sessions.attentionError" : "sessions.attentionDone"),
            )}" aria-label="${escapeHtml(
              t(session.attention === "error" ? "sessions.attentionError" : "sessions.attentionDone"),
            )}"></span>`
          : ""
      }<span class="s-count">${t(
        `sessions.msg.${session.messageCount === 1 ? "one" : "other"}`,
        { count: session.messageCount },
      )}</span>${startTime(session)}<span class="s-dot">·</span><span class="s-time">${relative(
        session.modified,
      )}</span>${
        ownerLabel
          ? `<span class="s-dot">·</span><span class="s-owner">${escapeHtml(ownerLabel)}</span>`
          : ""
      }</div>
      ${
        foreign
          ? ""
          : `<div class="s-actions">
        <button class="s-icon-btn" data-action="pin" title="${t(session.pinned ? "sessions.unpin" : "sessions.pin")}" aria-label="${t(session.pinned ? "sessions.unpin" : "sessions.pin")}">${ICONS.pin}</button>
        <button class="s-icon-btn" data-action="archive" title="${t(session.archived ? "sessions.restore" : "sessions.archive")}" aria-label="${t(session.archived ? "sessions.restore" : "sessions.archive")}">${ICONS.archive}</button>
        <button class="s-icon-btn" data-menu-trigger data-action="more" title="${t("sessions.more")}" aria-label="${t("sessions.more")}" aria-haspopup="menu">${ICONS.more}</button>
      </div>`
      }
    `;
    item.addEventListener("click", async (event) => {
      if (event.target.closest("[data-action]")) return;
      if (foreign) {
        try {
          await api.services.workspace.openSession(projectPath, session.id);
          await refresh();
        } catch (error) {
          api.ui.toast(String(error?.message ?? error), "error");
        }
        return;
      }
      await api.services.sessions.select(session.id);
      await refresh();
    });
    // At rest the title owns the full row and truncates with an ellipsis. The
    // action strip floats over the right edge on hover, so only a title that
    // would reach under it gives up a gutter (the shrunk clip box doubles as the
    // marquee's travel, revealing the tail and easing back in alternate mode).
    // The title, not the row label: the label now also holds the short id, and
    // measuring it would count the id as text that needs room.
    const label = item.querySelector(".s-title");
    const ACTION_STRIP = 82;
    // A tail clipped by a few characters reads fine; only long titles scroll,
    // otherwise the shift clips the leading pin glyph for no benefit.
    const MARQUEE_MIN = 48;
    // scrollWidth clamps to the clip box for short content, so measure the text
    // itself: a Range rect reports the intrinsic width even while ellipsized.
    const titleWidth = () => {
      if (!label) return 0;
      const range = document.createRange();
      range.selectNodeContents(label);
      return range.getBoundingClientRect().width;
    };
    const fitTitle = () => {
      if (!label || foreign) return;
      // Drop the gutter first: the measurement has to reflect the rest state,
      // and a leftover class from a previous hover would shrink the clip box.
      item.classList.remove("needs-room");
      const text = titleWidth();
      if (text <= label.clientWidth - ACTION_STRIP + 2) {
        item.removeAttribute("title");
        delete label.dataset.marquee;
        label.style.removeProperty("--s-marquee-shift");
        label.style.removeProperty("--s-marquee-duration");
        return;
      }
      item.classList.add("needs-room");
      // Native tooltip as the fallback for tails too short to justify scrolling.
      item.title = title;
      const overflow = text - label.clientWidth;
      if (overflow < MARQUEE_MIN) {
        delete label.dataset.marquee;
        label.style.removeProperty("--s-marquee-shift");
        label.style.removeProperty("--s-marquee-duration");
        return;
      }
      label.dataset.marquee = "true";
      label.style.setProperty("--s-marquee-shift", `-${Math.ceil(overflow)}px`);
      // Constant speed regardless of distance: 42px/s reads comfortably and
      // keeps long titles from sprinting past.
      label.style.setProperty(
        "--s-marquee-duration",
        `${Math.max(0.6, overflow / 42)}s`,
      );
    };
    item.addEventListener("mouseenter", fitTitle);
    item.addEventListener("focusin", fitTitle);
    if (!foreign) {
      item.querySelector('[data-action="pin"]').addEventListener("click", async (event) => {
        event.stopPropagation();
        sessions = await api.services.sessions.setPinned(session.id, !session.pinned);
        render();
      });
      item.querySelector('[data-action="archive"]').addEventListener("click", async (event) => {
        event.stopPropagation();
        sessions = await api.services.sessions.setArchived(session.id, !session.archived);
        render();
      });
      item.querySelector('[data-action="more"]').addEventListener("click", (event) => {
        event.stopPropagation();
        openSessionMenu(session, event.currentTarget);
      });
    }
    if (editing === session.id) {
      const input = document.createElement("input");
      input.className = "s-rename";
      input.value = session.name || "";
      input.placeholder = t("sessions.namePlaceholder");
      input.addEventListener("keydown", async (event) => {
        if (event.key === "Enter") {
          await api.services.sessions.rename(session.id, input.value.trim());
          editing = null;
          refresh();
        }
        if (event.key === "Escape" && !event.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          editing = null;
          render();
        }
      });
      input.addEventListener("blur", () => {
        editing = null;
        render();
      });
      item.insertBefore(input, item.firstChild);
      setTimeout(() => input.focus(), 0);
    }
    return item;
  };

  let refreshSeq = 0;
  const refresh = async () => {
    const seq = ++refreshSeq;
    // One snapshot keeps cwd, project rows and the session list from the same
    // generation. Three independent calls could resolve on either side of a
    // project switch and paint one project's conversations under another.
    const snapshot = await api.services.workspace.snapshot();
    if (seq !== refreshSeq) return;
    const cwd = snapshot.cwd;
    const seen = new Set();
    sessions = snapshot.sessions;
    sessionsPath = cwd;
    projects = snapshot.projects
      .filter((project) => {
        const key = projectKey(project.path);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((project) => ({
        ...project,
        active: projectKey(project.path) === projectKey(cwd),
      }));
    if (!seen.has(projectKey(cwd))) {
      projects = [
        {
          path: cwd,
          name: projectName(cwd),
          sessions: sessions.length,
          active: true,
        },
        ...projects,
      ];
    }
    if (projectKey(activePath) !== projectKey(cwd)) {
      // Only the project you land in is forced open; groups the user expanded
      // elsewhere keep their state instead of collapsing on every switch.
      overrides = switchProject(overrides, activePath, cwd);
      activePath = cwd;
      // The snapshot just became the active list; drop the cached copy that
      // was loaded while the project was still collapsed.
      remoteSessions.delete(projectKey(cwd));
    }
    for (const project of projects) {
      if (project.active) continue;
      if (!isProjectOpen(overrides, project.path, { filtering: Boolean(filter) })) continue;
      if (!remoteSessions.has(projectKey(project.path))) await loadProject(project.path);
    }
    if (seq !== refreshSeq) return;
    render();
  };

  search.addEventListener("input", async () => {
    filter = search.value.trim().toLowerCase();
    if (filter) {
      await Promise.all(
        projects
          .filter((project) => !project.active)
          .map((project) => loadProject(project.path)),
      );
    }
    render();
  });
  const focusSearch = () => {
    // A command can arrive while the sidebar is collapsed; reveal it first.
    window.dispatchEvent(new CustomEvent("workbench:sidebar-reveal"));
    requestAnimationFrame(() => {
      search.focus();
      if (document.activeElement !== search) requestAnimationFrame(() => search.focus());
    });
  };
  window.addEventListener("workbench:focus-session-search", focusSearch);
  const offSession = api.events.on("session", refresh);
  const offConflict = api.events.on("conflict", (conflict) => {
    if (!conflict?.path) return;
    api.ui.toast(t("sessions.conflict", { path: conflict.path }), "warning");
  });
  let statusTimer;
  const offStatus = api.events.on("status", (state) => {
    if (state?.background) {
      // A background engine belongs to another conversation, possibly in
      // another project. Keep whichever list holds it in sync without
      // stealing the current selection.
      const running = state?.status === "running";
      sessions = sessions.map((session) =>
        session.id === state?.sessionId ? { ...session, running } : session,
      );
      for (const [path, rows] of remoteSessions) {
        if (!rows.some((session) => session.id === state?.sessionId)) continue;
        remoteSessions.set(
          path,
          rows.map((session) =>
            session.id === state?.sessionId ? { ...session, running } : session,
          ),
        );
      }
      render();
      return;
    }
    // Paint the live marker straight from the engine state: a disk-backed
    // session list can resolve late and clobber the running flag.
    const running = state?.status === "running";
    // Only the session this event belongs to changes; another row may still be
    // running in the background and must keep its dot.
    sessions = sessions.map((session) =>
      session.id === state?.sessionId ? { ...session, running } : session,
    );
    render();
    clearTimeout(statusTimer);
    const known = sessions.some((session) => session.id === state?.sessionId);
    if (!running || !known) statusTimer = setTimeout(refresh, running ? 150 : 300);
  });
  const offAttention = api.events.on("attention", (event) => {
    const sessionId = event?.sessionId;
    const kind = event?.kind;
    if (!sessionId || (kind !== "done" && kind !== "error" && kind !== null)) return;
    const mark = (rows) =>
      rows.map((session) =>
        session.id === sessionId ? { ...session, attention: kind ?? undefined } : session,
      );
    sessions = mark(sessions);
    for (const [path, rows] of remoteSessions) {
      if (rows.some((session) => session.id === sessionId)) {
        remoteSessions.set(path, mark(rows));
      }
    }
    render();
  });
  refresh();

  return () => {
    closeSessionMenu();
    window.removeEventListener("workbench:focus-session-search", focusSearch);
    offSession();
    offConflict();
    offStatus();
    offAttention();
    offLocale();
    clearTimeout(statusTimer);
  };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
