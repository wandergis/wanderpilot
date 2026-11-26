import { EN, ZH_CN } from "./locales.mjs";

const ICONS = {
  // Lucide "folder-plus", verbatim. Hand-drawing it produced a plus that did not
  // sit where lucide's does — the geometry below is copied from the real glyph so
  // this icon matches the rest of the icon set.
  folderPlus:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>',
};

const STYLE = `
[data-pw-ui="workspace"] { position:relative; display:flex; flex-direction:column; min-width:0; }
[data-pw-ui="workspace"] .w-bar { display:flex; align-items:center; gap:5px; height:26px; padding:0 1px 0 var(--sidebar-inset, 3px); }
/* A group heading at the same weight as the folder names it introduces.
   It was 10.5/700/uppercase/0.14em — a micro-caption scaled for a 60px label,
   sitting above 12.5px folders. All-caps plus wide tracking is how you make text
   *smaller* while pretending to emphasise it. */
[data-pw-ui="workspace"] .w-label { font:var(--sidebar-weight-group) var(--sidebar-text-group) var(--font-ui); color:var(--color-text-muted); }
[data-pw-ui="workspace"] .w-count { min-width:16px; padding:1px 5px; border-radius:999px; background:var(--color-selection); color:var(--color-text-dim); font:var(--sidebar-weight-meta) var(--sidebar-text-meta)/1.3 var(--font-mono); text-align:center; }
[data-pw-ui="workspace"] .w-gap { flex:1; }
[data-pw-ui="workspace"] .w-add { display:inline-flex; align-items:center; gap:5px; height:24px; padding:0 7px 0 5px; border:0; border-radius:6px; background:transparent; color:var(--color-text); font:var(--sidebar-weight-group) var(--sidebar-text-group) var(--font-ui); cursor:pointer; transition:background .12s ease, color .12s ease; }
[data-pw-ui="workspace"] .w-add svg { flex:none; }
[data-pw-ui="workspace"] .w-add:hover { background:var(--color-selection); color:var(--color-text); }
`;

/**
 * The Projects header above the session tree. It owns exactly one action — pick
 * a folder to add to the workspace list. Project switching and conversation
 * lists live in the tree below, worktrees belong to a checkout (use the
 * `/workspace.worktree` command), so neither repeats here.
 */
export function mount(root, api) {
  root.dataset.pwUi = "workspace";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="w-bar">
      <span class="w-label">${t("workspace.projects")}</span>
      <span class="w-count" data-testid="projects-count">0</span>
      <span class="w-gap"></span>
      <button class="w-add" type="button" data-testid="projects-add" aria-label="${t("workspace.add")}">${ICONS.folderPlus}<span>${t("workspace.new")}</span></button>
    </div>
  `;

  const count = root.querySelector('[data-testid="projects-count"]');
  const addButton = root.querySelector('[data-testid="projects-add"]');
  let state = { cwd: "", home: "", recent: [] };

  const paint = () => {
    count.textContent = String(state.recent.length);
  };

  addButton.addEventListener("click", async () => {
    const picked = await api.services.workspace.pick();
    if (!picked || picked === state.cwd) return;
    try {
      state = await api.services.workspace.switch(picked);
      paint();
    } catch (error) {
      api.ui.toast(String(error instanceof Error ? error.message : error), "error");
    }
  });

  let refreshTimer;
  const refresh = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(async () => {
      state = await api.services.workspace.state();
      paint();
    }, 250);
  };

  const offWorkspace = api.events.on("workspace", refresh);
  const offSessions = api.events.on("session", refresh);
  const offLocale = api.i18n.onChange(() => {
    const label = root.querySelector(".w-label");
    if (label) label.textContent = t("workspace.projects");
    addButton.title = t("workspace.add");
    addButton.setAttribute("aria-label", t("workspace.add"));
    const text = addButton.querySelector("span");
    if (text) text.textContent = t("workspace.new");
  });

  void api.services.workspace
    .state()
    .then((next) => {
      state = next;
      paint();
    })
    .catch(() => paint());

  return () => {
    clearTimeout(refreshTimer);
    offWorkspace();
    offSessions();
    offLocale();
  };
}
