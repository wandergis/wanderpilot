const ICON = '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.45"><path d="M10 3.2a6.8 6.8 0 1 0 0 13.6c1.1 0 1.6-.7 1.6-1.5 0-.6-.3-1-.3-1.6 0-.8.6-1.4 1.5-1.4h1.3c1.2 0 2.1-.9 2.1-2.1C16.2 6 13.4 3.2 10 3.2Z"/><circle cx="7" cy="8" r=".9" fill="currentColor" stroke="none"/><circle cx="10" cy="6.5" r=".9" fill="currentColor" stroke="none"/><circle cx="13" cy="8" r=".9" fill="currentColor" stroke="none"/></svg>';
const SEARCH_ICON =
  '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8.8" cy="8.8" r="4.6"/><path d="m12.2 12.2 3.3 3.3"/></svg>';

const PAGE = 40;
const SOURCES = ["builtin", "plugin", "pi", "ghostty"];
const GROUP_LABELS = {
  builtin: "themes.group.builtin",
  plugin: "themes.group.plugin",
  pi: "themes.group.pi",
  ghostty: "themes.group.ghostty",
};

const STYLE = `
[data-pw-ui="theme-switcher"] { position:relative; display:flex; align-items:center; }
[data-pw-ui="theme-switcher"] .t-btn { display:inline-flex; align-items:center; gap:7px; border:0; background:transparent; color:var(--color-text-muted); font:11px var(--font-ui); padding:4px 6px; border-radius:5px; cursor:pointer; }
[data-pw-ui="theme-switcher"] .t-btn:hover { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="theme-switcher"] .t-dot { width:8px; height:8px; border-radius:50%; background:var(--color-accent); box-shadow:0 0 0 2px var(--color-accent-soft); }
[data-pw-ui="theme-switcher"] .t-menu { position:absolute; right:0; bottom:30px; width:268px; display:flex; flex-direction:column; gap:6px; padding:7px; border:1px solid var(--color-border-strong); border-radius:10px; background:var(--color-panel-raised); box-shadow:0 16px 40px var(--color-shadow); z-index:60; }
[data-pw-ui="theme-switcher"] .t-search { display:flex; align-items:center; gap:6px; padding:5px 8px; border:1px solid var(--color-border); border-radius:6px; color:var(--color-text-dim); }
[data-pw-ui="theme-switcher"] .t-search:focus-within { border-color:var(--color-accent); }
[data-pw-ui="theme-switcher"] .t-search input { flex:1; min-width:0; border:0; outline:none; background:transparent; color:var(--color-text); font:11.5px var(--font-ui); }
[data-pw-ui="theme-switcher"] .t-list { display:flex; flex-direction:column; gap:1px; max-height:320px; overflow:auto; overscroll-behavior:contain; scrollbar-width:thin; }
[data-pw-ui="theme-switcher"] .t-group { padding:7px 8px 3px; font:600 9px var(--font-ui); letter-spacing:.12em; text-transform:uppercase; color:var(--color-text-dim); }
[data-pw-ui="theme-switcher"] .t-option { display:flex; align-items:center; gap:8px; width:100%; border:0; background:transparent; color:var(--color-text); padding:6px 8px; border-radius:5px; font:11.5px var(--font-ui); cursor:pointer; text-align:left; }
[data-pw-ui="theme-switcher"] .t-option:hover { background:var(--color-selection); }
[data-pw-ui="theme-switcher"] .t-option.active { background:var(--color-accent-soft); }
[data-pw-ui="theme-switcher"] .t-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="theme-switcher"] .t-swatch { flex:none; width:12px; height:12px; border-radius:3px; border:1px solid rgba(0,0,0,.18); }
[data-pw-ui="theme-switcher"] .t-source { margin-left:auto; flex:none; font:9px var(--font-mono); color:var(--color-text-dim); text-transform:uppercase; letter-spacing:.04em; }
[data-pw-ui="theme-switcher"] .t-foot { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:1px 4px 0; font:10px var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="theme-switcher"] .t-more { border:1px solid var(--color-border); border-radius:5px; background:transparent; color:var(--color-text-muted); font:10.5px var(--font-ui); padding:3px 8px; cursor:pointer; }
[data-pw-ui="theme-switcher"] .t-more:hover { color:var(--color-text); border-color:var(--color-border-strong); background:var(--color-selection); }
[data-pw-ui="theme-switcher"] .t-empty { padding:14px 8px; font:11px var(--font-ui); color:var(--color-text-dim); text-align:center; }
`;

export function mount(root, api) {
  const t = api.i18n.t;
  root.dataset.pwUi = "theme-switcher";
  root.innerHTML = `<style>${STYLE}</style><button class="t-btn" type="button" aria-haspopup="dialog" aria-expanded="false"><span class="t-dot"></span><span data-role="name">${t("themes.button")}</span>${ICON}</button>`;
  const button = root.querySelector(".t-btn");
  const name = root.querySelector('[data-role="name"]');
  const dot = root.querySelector(".t-dot");
  /** Registered themes (built-in + plugins + the active Ghostty palette). */
  let registered = [];
  /** Lazily scanned Ghostty catalog; `undefined` means "not scanned yet". */
  let ghostty;
  let ghosttyPromise;
  let activeId = "";
  let open = false;
  let query = "";
  let limit = PAGE;

  const allThemes = () => {
    const seen = new Map();
    for (const theme of [...registered, ...(ghostty ?? [])]) {
      if (theme.id === "workbench-emergency") continue;
      if (!seen.has(theme.id)) seen.set(theme.id, theme);
    }
    return [...seen.values()];
  };

  const activeTheme = () => allThemes().find((theme) => theme.id === activeId);

  const paintButton = () => {
    const active = activeTheme();
    name.textContent = active?.name ?? activeId ?? "Theme";
    if (active) {
      dot.style.background = active.colors.accent;
      dot.style.boxShadow = `0 0 0 2px ${active.colors.accentSoft}`;
    }
  };

  const ensureGhostty = () => {
    ghosttyPromise ??= api.services.themes
      .ghostty()
      .then((list) => {
        ghostty = Array.isArray(list) ? list : [];
      })
      .catch(() => {
        ghostty = [];
      })
      .finally(() => {
        paintButton();
        if (open) renderList();
      });
    return ghosttyPromise;
  };

  const refresh = async () => {
    const [list, active] = await Promise.all([
      api.services.themes.list(),
      api.services.themes.active(),
    ]);
    registered = Array.isArray(list) ? list : [];
    activeId = active ?? "";
    paintButton();
    if (open) renderList();
  };

  const renderMenu = () => {
    root.querySelector(".t-menu")?.remove();
    const menu = document.createElement("div");
    menu.className = "t-menu";
    menu.setAttribute("role", "dialog");
    menu.setAttribute("aria-label", t("settings.themeSearch"));
    menu.addEventListener("click", (event) => event.stopPropagation());
    menu.innerHTML = `<label class="t-search">${SEARCH_ICON}<input data-role="theme-search" placeholder="${escapeHtml(t("settings.themeSearch"))}" spellcheck="false" aria-label="${escapeHtml(t("settings.themeSearch"))}" /></label><div class="t-list" data-role="theme-list"></div><div class="t-foot" data-role="theme-foot"></div>`;
    root.appendChild(menu);
    button.setAttribute("aria-expanded", "true");

    const input = menu.querySelector('[data-role="theme-search"]');
    input.value = query;
    input.addEventListener("input", () => {
      query = input.value;
      limit = PAGE;
      renderList();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
      button.focus();
    });
    renderList();
    input.focus();
    ensureGhostty();
  };

  const renderList = () => {
    const menu = root.querySelector(".t-menu");
    const list = menu?.querySelector('[data-role="theme-list"]');
    const foot = menu?.querySelector('[data-role="theme-foot"]');
    if (!list || !foot) return;
    const needle = query.trim().toLowerCase();
    const groups = new Map();
    for (const theme of allThemes()) {
      const label = theme.name ?? theme.id;
      if (needle && !label.toLowerCase().includes(needle)) continue;
      const source = SOURCES.includes(theme.source) ? theme.source : "plugin";
      if (!groups.has(source)) groups.set(source, []);
      groups.get(source).push(theme);
    }

    list.replaceChildren();
    let total = 0;
    let shown = 0;
    for (const source of SOURCES) {
      const items = (groups.get(source) ?? []).sort((a, b) => a.name.localeCompare(b.name));
      total += items.length;
      let heading;
      for (const theme of items) {
        if (shown >= limit) break;
        if (!heading) {
          heading = document.createElement("div");
          heading.className = "t-group";
          heading.textContent = t(GROUP_LABELS[source]);
          list.appendChild(heading);
        }
        list.appendChild(themeOption(theme, source));
        shown += 1;
      }
      if (shown >= limit) break;
    }

    foot.replaceChildren();
    if (total === 0) {
      const empty = document.createElement("span");
      empty.className = "t-empty";
      empty.textContent = t("themes.empty", { query });
      list.appendChild(empty);
      return;
    }
    const count = document.createElement("span");
    count.textContent =
      t("themes.count", { count: total }) +
      (ghostty === undefined ? ` · ${t("settings.themeScanning")}` : "");
    foot.appendChild(count);
    if (total > shown) {
      const more = document.createElement("button");
      more.className = "t-more";
      more.type = "button";
      more.textContent = t("settings.themeMore", { count: total - shown });
      more.addEventListener("click", () => {
        limit += PAGE * 2;
        renderList();
      });
      foot.appendChild(more);
    }
  };

  const themeOption = (theme, source) => {
    const option = document.createElement("button");
    option.className = `t-option${theme.id === activeId ? " active" : ""}`;
    option.type = "button";
    option.dataset.themeId = theme.id;
    option.dataset.source = source;
    option.title = `${theme.name} · ${source}`;
    option.innerHTML = `<span class="t-swatch" style="background:linear-gradient(135deg, ${escapeHtml(theme.colors.canvas)}, ${escapeHtml(theme.colors.accent)})"></span><span class="t-name">${escapeHtml(theme.name)}</span><span class="t-source">${escapeHtml(source)}</span>`;
    option.addEventListener("click", async (event) => {
      event.stopPropagation();
      try {
        if (source === "ghostty") await api.services.themes.applyGhostty(theme.id);
        else await api.services.themes.apply(theme.id);
      } catch (error) {
        api.ui.toast(error instanceof Error ? error.message : String(error), "error");
        return;
      }
      query = "";
      limit = PAGE;
      close();
      void refresh();
    });
    return option;
  };

  const close = () => {
    if (!open) return;
    open = false;
    button.setAttribute("aria-expanded", "false");
    root.querySelector(".t-menu")?.remove();
  };

  button.addEventListener("click", (event) => {
    event.stopPropagation();
    // `close()` refuses when `open` is already false, so flipping the flag before
    // calling it made the second click a no-op: the state said closed, the menu
    // stayed. Branch on the current value and let close() do the clearing.
    if (open) {
      close();
      return;
    }
    open = true;
    renderMenu();
  });
  const onDocumentClick = () => close();
  const onKeyDown = (event) => {
    if (event.key !== "Escape" || !open) return;
    close();
    button.focus();
  };
  document.addEventListener("click", onDocumentClick);
  document.addEventListener("keydown", onKeyDown);
  const offTheme = api.events.on("theme", () => void refresh());
  void refresh();

  return () => {
    document.removeEventListener("click", onDocumentClick);
    document.removeEventListener("keydown", onKeyDown);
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
