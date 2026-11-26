import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import xtermCss from "@xterm/xterm/css/xterm.css";
import { TERMINAL_FONTS, resolveTerminalFont } from "../../shared/fonts.mjs";

const ICONS = {
  restart:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M15.5 8.5A5.8 5.8 0 1 0 15 13"/><path d="M15.7 4.8v3.9h-3.9"/></svg>',
  clear:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4.5 6h11M8 6V4.6h4V6M6.2 6l.7 9.4h6.2L13.8 6"/></svg>',
  terminal:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3.2" y="4" width="13.6" height="12" rx="1.6"/><path d="m6.6 8.4 2.2 2.1-2.2 2.1M10.8 12.6h3"/></svg>',
  plus: '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 4.4v11.2M4.4 10h11.2"/></svg>',
  close:
    '<svg viewBox="0 0 20 20" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/></svg>',
  copy:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="7" y="7" width="8" height="8" rx="1.4"/><path d="M13 7V5.6A1.6 1.6 0 0 0 11.4 4H5.6A1.6 1.6 0 0 0 4 5.6v5.8A1.6 1.6 0 0 0 5.6 13H7"/></svg>',
  paste:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M7.4 4.8H6.2A1.2 1.2 0 0 0 5 6v8.8A1.2 1.2 0 0 0 6.2 16h7.6a1.2 1.2 0 0 0 1.2-1.2V6a1.2 1.2 0 0 0-1.2-1.2h-1.2"/><rect x="7.4" y="3.2" width="5.2" height="3.2" rx="1"/></svg>',
  selectAll:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M4 7V5.5A1.5 1.5 0 0 1 5.5 4H7M13 4h1.5A1.5 1.5 0 0 1 16 5.5V7M16 13v1.5a1.5 1.5 0 0 1-1.5 1.5H13M7 16H5.5A1.5 1.5 0 0 1 4 14.5V13"/><rect x="7.6" y="7.6" width="4.8" height="4.8" rx="1"/></svg>',
  eye:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3.6 10S6.2 5.9 10 5.9 16.4 10 16.4 10 13.8 14.1 10 14.1 3.6 10 3.6 10Z"/><circle cx="10" cy="10" r="1.8"/></svg>',
  check:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m5 10.4 3.2 3.1L15 6.8"/></svg>',
};

const STYLE = `
[data-pw-ui="terminal"] { display:flex; flex-direction:column; height:100%; min-height:0; gap:3px; }
[data-pw-ui="terminal"] .t-head { display:flex; align-items:center; gap:5px; min-height:var(--panel-head-h); padding:0 0 3px; border-bottom:1px solid var(--color-border); }
[data-pw-ui="terminal"] .t-cwd { display:inline-flex; align-items:center; gap:6px; min-width:0; color:var(--color-text-muted); }
[data-pw-ui="terminal"] .t-cwd svg { flex:none; color:var(--color-accent); }
[data-pw-ui="terminal"] .t-cwd-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:10.5px var(--font-mono); }
[data-pw-ui="terminal"] .t-spacer { flex:1; }
[data-pw-ui="terminal"] .t-state { flex:none; display:inline-flex; align-items:center; gap:5px; font:10px var(--font-mono); color:var(--color-text-dim); white-space:nowrap; }
[data-pw-ui="terminal"] .t-state .dot { width:6px; height:6px; border-radius:50%; background:var(--color-text-dim); }
[data-pw-ui="terminal"] .t-state.running .dot { background:var(--color-accent); animation:t-pulse 1.1s ease-in-out infinite; }
@keyframes t-pulse { 50% { opacity:.35; } }
[data-pw-ui="terminal"] .t-icon-btn { flex:none; width:var(--panel-control-size); height:var(--panel-control-size); display:grid; place-items:center; padding:0; border:1px solid transparent; background:transparent; color:var(--color-text-muted); border-radius:5px; cursor:pointer; }
[data-pw-ui="terminal"] .t-icon-btn:hover { border-color:var(--color-border); color:var(--color-text); background:var(--color-selection); }
/* One size for every toolbar glyph. The SVGs carry their own width/height and
   they disagree — 8, 11, 12, 13 — so the row looked ragged. Sizing from CSS
   keeps them together and lets the whole row be retuned from one token. */
[data-pw-ui="terminal"] .t-icon-btn svg { width:var(--panel-icon-size); height:var(--panel-icon-size); display:block; }
[data-pw-ui="terminal"] .t-tabs { display:flex; align-items:center; gap:2px; min-height:var(--panel-row-h); overflow-x:auto; overflow-y:hidden; padding:0 1px; }
[data-pw-ui="terminal"] .t-tabs::-webkit-scrollbar { height:3px; }
[data-pw-ui="terminal"] .t-tab { flex:none; display:flex; align-items:center; gap:2px; height:var(--panel-row-h); max-width:150px; padding:0 2px 0 7px; border:0; border-radius:5px; color:var(--color-text-muted); font:10.5px var(--font-mono); cursor:pointer; }
[data-pw-ui="terminal"] .t-tab:hover { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="terminal"] .t-tab.active { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="terminal"] .t-tab-title { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="terminal"] .t-tab-ro { flex:none; padding:0 3px; border:1px solid var(--color-warning); border-radius:3px; color:var(--color-warning); font:8.5px/1.4 var(--font-mono); text-transform:uppercase; }
[data-pw-ui="terminal"] .t-tab-close { flex:none; width:17px; height:17px; display:grid; place-items:center; padding:0; border:0; border-radius:4px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
[data-pw-ui="terminal"] .t-tab-close:hover { background:var(--color-panel); color:var(--color-text); }
[data-pw-ui="terminal"] .t-terms { position:relative; flex:1; min-height:0; display:flex; container-type:inline-size; }
/* A collapsed panel is a zero-width track, but the terminal box still occupies
   its own padding + border — 14px, which is the thin strip that showed up while
   the inspector was hidden. Below this width there is nothing to show, so the
   box stops reserving space entirely. */
/* Set from fitNow when the panel has no usable width. The box's padding and
   border still occupy 14px in a zero-width track, which is the thin strip that
   appeared while the inspector was hidden. */
[data-pw-ui="terminal"] .t-terms[data-collapsed="true"] .t-term { display:none; }
[data-pw-ui="terminal"] .t-term { flex:1; min-width:0; min-height:0; border:1px solid var(--color-border); border-radius:7px; overflow:hidden; background:var(--color-code-bg); padding:2px 4px 2px 8px; }
[data-pw-ui="terminal"] .t-term[hidden] { display:none; }
[data-pw-ui="terminal"] .t-term .xterm { height:100%; }
[data-pw-ui="terminal"] .t-term .xterm-viewport { background:transparent !important; }
[data-pw-ui="terminal"] .t-hint { font:10px var(--font-mono); color:var(--color-text-dim); padding:0 2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }

.wb-term-menu { position:fixed; z-index:95; min-width:198px; padding:4px; border:1px solid var(--color-border-strong); border-radius:8px; background:var(--color-panel); box-shadow:0 16px 44px var(--color-shadow); }
.wb-term-menu [role="menuitem"] { display:flex; align-items:center; gap:8px; width:100%; padding:6px 8px; border:0; border-radius:5px; background:transparent; color:var(--color-text); font:12px var(--font-ui); text-align:left; cursor:pointer; }
.wb-term-menu [role="menuitem"]:hover:not(:disabled) { background:var(--color-selection); }
.wb-term-menu [role="menuitem"]:disabled { opacity:.42; cursor:default; }
.wb-term-menu .wb-term-icon { flex:none; display:grid; place-items:center; width:14px; color:var(--color-text-muted); }
.wb-term-menu .wb-term-key { margin-left:auto; font:10px var(--font-mono); color:var(--color-text-dim); }
.wb-term-menu .wb-term-check { flex:none; display:grid; place-items:center; width:12px; color:var(--color-accent); opacity:0; }
.wb-term-menu [aria-checked="true"] .wb-term-check { opacity:1; }
.wb-term-menu .wb-term-sep { height:1px; margin:4px 6px; background:var(--color-border); }
`;

function cssVar(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

const ANSI_DARK = {
  black: "#1b1713",
  red: "#c9705f",
  green: "#7fa463",
  yellow: "#d3a271",
  blue: "#7fa3c0",
  magenta: "#b58ba6",
  cyan: "#79b3a8",
  white: "#e8e1d5",
  brightBlack: "#8a8177",
  brightRed: "#d98a79",
  brightGreen: "#9cbf7e",
  brightYellow: "#e0b988",
  brightBlue: "#9db8cf",
  brightMagenta: "#c9a3bb",
  brightCyan: "#93c9be",
  brightWhite: "#f5efe4",
};

const ANSI_LIGHT = {
  black: "#24292f",
  red: "#cf222e",
  green: "#116329",
  yellow: "#7d4e00",
  blue: "#0550ae",
  magenta: "#8250df",
  cyan: "#1b7c83",
  white: "#3d444d",
  brightBlack: "#6e7781",
  brightRed: "#a40e26",
  brightGreen: "#1a7f37",
  brightYellow: "#633c01",
  brightBlue: "#0969da",
  brightMagenta: "#a475f9",
  brightCyan: "#3192aa",
  brightWhite: "#57606a",
};

function palette() {
  const light = document.documentElement.dataset.appearance === "light";
  const ansi = light ? ANSI_LIGHT : ANSI_DARK;
  return {
    background: cssVar("--color-code-bg", "#14110e"),
    foreground: cssVar("--color-text", "#e8e1d5"),
    cursor: cssVar("--color-accent", "#dd8a5c"),
    cursorAccent: cssVar("--color-code-bg", "#14110e"),
    selectionBackground: cssVar("--color-selection", "#2a231d"),
    ...ansi,
  };
}

let paletteCache = { key: "", value: null };

function currentPalette() {
  const root = document.documentElement;
  const key = `${root.dataset.appearance}|${cssVar("--color-code-bg", "")}|${cssVar("--color-text", "")}`;
  if (paletteCache.key !== key) paletteCache = { key, value: palette() };
  return paletteCache.value;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function mount(root, api) {
  root.dataset.pwUi = "terminal";
  const tr = (key, params) => api.i18n.t(key, params);
  const style = document.createElement("style");
  style.textContent = `${xtermCss}\n${STYLE}`;
  root.append(style);

  root.insertAdjacentHTML(
    "beforeend",
    `
    <div class="t-head">
      <span class="t-cwd">${ICONS.terminal}<span class="t-cwd-name" data-role="cwd"></span></span>
      <span class="t-spacer"></span>
      <span class="t-state" data-role="state"><span class="dot"></span><span data-role="state-text">${tr("terminal.starting")}</span></span>
      <button class="t-icon-btn" data-action="clear" title="${tr("terminal.clear")}" aria-label="${tr("terminal.clear")}">${ICONS.clear}</button>
      <button class="t-icon-btn" data-action="restart" title="${tr("terminal.restart")}" aria-label="${tr("terminal.restart")}">${ICONS.restart}</button>
      <button class="t-icon-btn" data-action="new" title="${tr("terminal.new")}" aria-label="${tr("terminal.new")}">${ICONS.plus}</button>
    </div>
    <div class="t-tabs" data-role="tabs"></div>
    <div class="t-terms" data-role="terms"></div>
    <div class="t-hint">${tr("terminal.menuHint")}</div>
  `,
  );

  const tabsEl = root.querySelector('[data-role="tabs"]');
  const termsEl = root.querySelector('[data-role="terms"]');
  const cwdEl = root.querySelector('[data-role="cwd"]');
  const state = root.querySelector('[data-role="state"]');
  const stateText = root.querySelector('[data-role="state-text"]');
  const entries = new Map();
  let activeId = "";
  let fontFamily = TERMINAL_FONTS.nerd;
  let fontSize = 11;
  let disposed = false;
  let lastSize = "";
  let resizeTimer = 0;

  const activeEntry = () => entries.get(activeId);

  const updateHeader = (session) => {
    const running = Boolean(session?.running);
    state.classList.toggle("running", running);
    stateText.textContent = running
      ? tr("terminal.stateRunning")
      : session?.exitCode
        ? tr("terminal.stateExited", { code: session.exitCode })
        : tr("terminal.starting");
    if (session?.cwd) {
      const parts = session.cwd.split("/").filter(Boolean);
      cwdEl.textContent = parts.at(-1) ?? session.cwd;
      cwdEl.title = session.cwd;
    }
  };

  /** Hidden panels keep old pixels; refresh once the host is actually laid out. */
  const syncEntryTheme = (entry) => {
    const theme = currentPalette();
    if (theme !== entry.theme) {
      entry.theme = theme;
      entry.term.options.theme = theme;
      entry.themeDirty = true;
    }
    if (entry.themeDirty && entry.host.offsetParent !== null) {
      entry.themeDirty = false;
      entry.term.refresh(0, Math.max(0, entry.term.rows - 1));
    }
  };

  const fitNow = () => {
    const entry = activeEntry();
    if (!entry) return;
    // A hidden panel is a zero-width grid track: `offsetParent` is null and the
    // width reads 0. Fitting to it resizes the terminal to one or two columns,
    // and xterm then reflows every line to that width — the text stays shredded
    // after the panel returns, because only the geometry is restored, not the
    // wrapping.
    //
    // Checked two ways because the observer can fire on the frame where the
    // track is collapsing but the box has not reached zero yet, and a width
    // check alone let that frame through.
    const width = termsEl.getBoundingClientRect().width;
    // Below this the panel is collapsing or collapsed: there is nothing to draw,
    // and the box's own padding + border would still reserve a 14px strip down
    // the window. `hidden` keeps that strip out of the layout entirely.
    if (termsEl.offsetParent === null || width < 40) {
      termsEl.dataset.collapsed = "true";
      return;
    }
    delete termsEl.dataset.collapsed;
    try {
      entry.fit.fit();
    } catch {
      return;
    }
    syncEntryTheme(entry);
    const size = `${entry.term.cols}x${entry.term.rows}`;
    if (size === lastSize) return;
    lastSize = size;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      void api.services.terminal
        .resizeSession(entry.term.cols, entry.term.rows, entry.status.id)
        .catch(() => {});
    }, 120);
  };

  const renderTabs = () => {
    tabsEl.innerHTML = "";
    for (const entry of entries.values()) {
      const tab = document.createElement("div");
      tab.className = `t-tab${entry.status.id === activeId ? " active" : ""}`;
      tab.dataset.testid = "terminal-tab";
      tab.dataset.sessionId = entry.status.id;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(entry.status.id === activeId));
      tab.innerHTML = `<span class="t-tab-title">${escapeHtml(entry.status.title)}</span>${entry.readOnly ? `<span class="t-tab-ro">${tr("terminal.readOnly")}</span>` : ""}<button class="t-tab-close" type="button" title="${tr("terminal.close")}" aria-label="${tr("terminal.close")}">${ICONS.close}</button>`;
      tab.addEventListener("click", () => activate(entry.status.id));
      tab.querySelector(".t-tab-close").addEventListener("click", (event) => {
        event.stopPropagation();
        void closeTab(entry.status.id);
      });
      tabsEl.appendChild(tab);
    }
  };

  const setVisibility = () => {
    for (const [id, entry] of entries) entry.host.hidden = id !== activeId;
  };

  const activate = (id) => {
    const entry = entries.get(id);
    if (!entry) return;
    activeId = id;
    lastSize = "";
    setVisibility();
    renderTabs();
    updateHeader(entry.status);
    void api.services.terminal.selectSession(id).catch(() => {});
    requestAnimationFrame(() => {
      fitNow();
      entry.term.focus();
    });
  };

  const createEntry = (status) => {
    const existing = entries.get(status.id);
    if (existing) {
      existing.status = status;
      return existing;
    }
    const host = document.createElement("div");
    host.className = "t-term";
    host.dataset.sessionId = status.id;
    host.hidden = status.id !== activeId;
    termsEl.appendChild(host);
    const theme = currentPalette();
    const term = new Terminal({
      fontFamily,
      fontSize,
      lineHeight: 1.3,
      cursorBlink: true,
      scrollback: 5000,
      theme,
      convertEol: false,
      allowTransparency: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    if (status.buffer) term.write(status.buffer);
    term.onData((data) => {
      void api.services.terminal.writeSession(data, status.id).catch((error) => {
        if (!disposed) api.ui.toast(String(error instanceof Error ? error.message : error), "error");
      });
    });
    const entry = { status, term, fit, host, theme, themeDirty: false, readOnly: false };
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown" || !event.metaKey || event.ctrlKey || event.altKey) return true;
      if (event.code === "KeyC" && term.hasSelection()) {
        event.preventDefault();
        event.stopPropagation();
        void copySelection(entry);
        return false;
      }
      if (event.code === "KeyV") {
        event.preventDefault();
        event.stopPropagation();
        void pasteClipboard(entry);
        return false;
      }
      if (event.code === "KeyA") {
        event.preventDefault();
        event.stopPropagation();
        term.selectAll();
        return false;
      }
      return true;
    });
    entries.set(status.id, entry);
    return entry;
  };

  const syncSessions = (list, preferredId) => {
    const known = new Set(list.map((session) => session.id));
    for (const [id, entry] of entries) {
      if (known.has(id)) continue;
      entry.term.dispose();
      entry.host.remove();
      entries.delete(id);
    }
    for (const session of list) createEntry(session);
    const fallback = list[list.length - 1]?.id ?? "";
    activeId =
      preferredId && entries.has(preferredId)
        ? preferredId
        : entries.has(activeId)
          ? activeId
          : fallback;
    setVisibility();
    renderTabs();
    updateHeader(activeEntry()?.status);
    requestAnimationFrame(fitNow);
  };

  const reloadSessions = async (preferredId) => {
    const list = await api.services.terminal.sessions();
    if (disposed) return list;
    syncSessions(list, preferredId);
    return list;
  };

  const newTab = async () => {
    const created = await api.services.terminal.createSession();
    if (disposed) return;
    createEntry(created);
    activate(created.id);
  };

  const closeTab = async (id) => {
    const entry = entries.get(id);
    if (!entry) return;
    const list = [...entries.values()];
    const index = list.findIndex((item) => item.status.id === id);
    await api.services.terminal.closeSession(id);
    if (disposed) return;
    entry.term.dispose();
    entry.host.remove();
    entries.delete(id);
    if (entries.size === 0) {
      await newTab();
      return;
    }
    const next = list[index + 1] ?? list[index - 1];
    activate(next.status.id);
  };

  let menuEl;

  const closeMenu = () => {
    menuEl?.remove();
    menuEl = undefined;
  };

  const copySelection = async (entry) => {
    const text = entry?.term.getSelection();
    if (!text) return false;
    await navigator.clipboard.writeText(text).catch(() => {});
    return true;
  };

  const pasteClipboard = async (entry) => {
    if (!entry || entry.readOnly) return false;
    const text = await navigator.clipboard.readText().catch(() => "");
    if (!text) return false;
    entry.term.paste(text);
    entry.term.focus();
    return true;
  };

  const restartEntry = async (entry) => {
    try {
      entry.term.reset();
      const session = await api.services.terminal.restartSession(entry.status.id);
      entry.status = session;
      if (entry.status.id === activeId) updateHeader(session);
      renderTabs();
      entry.term.focus();
    } catch (error) {
      api.ui.toast(String(error instanceof Error ? error.message : error), "error");
    }
  };

  const toggleReadOnly = (entry) => {
    entry.readOnly = !entry.readOnly;
    entry.term.options.disableStdin = entry.readOnly;
    renderTabs();
  };

  const openMenu = (entry, x, y) => {
    closeMenu();
    const menu = document.createElement("div");
    menu.className = "wb-term-menu";
    menu.setAttribute("role", "menu");

    const addItem = ({ icon, label, key, checked, disabled, run }) => {
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "menuitem");
      if (checked !== undefined) item.setAttribute("aria-checked", String(checked));
      item.disabled = Boolean(disabled);
      item.innerHTML = `<span class="wb-term-icon">${icon ?? ""}</span><span>${escapeHtml(label)}</span>${
        checked === undefined ? "" : `<span class="wb-term-check">${ICONS.check}</span>`
      }${key ? `<span class="wb-term-key">${escapeHtml(key)}</span>` : ""}`;
      item.addEventListener("click", () => {
        closeMenu();
        run();
      });
      menu.append(item);
    };
    const addSeparator = () => {
      const line = document.createElement("div");
      line.className = "wb-term-sep";
      menu.append(line);
    };

    addItem({
      icon: ICONS.copy,
      label: tr("terminal.copy"),
      key: "⌘C",
      disabled: !entry.term.hasSelection(),
      run: () => void copySelection(entry),
    });
    addItem({
      icon: ICONS.paste,
      label: tr("terminal.paste"),
      key: "⌘V",
      disabled: entry.readOnly,
      run: () => void pasteClipboard(entry),
    });
    addItem({
      icon: ICONS.selectAll,
      label: tr("terminal.selectAll"),
      key: "⌘A",
      run: () => entry.term.selectAll(),
    });
    addSeparator();
    addItem({
      icon: ICONS.clear,
      label: tr("terminal.clear"),
      run: () => {
        entry.term.clear();
        entry.term.focus();
      },
    });
    addItem({
      icon: ICONS.restart,
      label: tr("terminal.restart"),
      run: () => void restartEntry(entry),
    });
    addItem({
      icon: ICONS.eye,
      label: tr("terminal.readOnly"),
      checked: Boolean(entry.readOnly),
      run: () => toggleReadOnly(entry),
    });
    addSeparator();
    addItem({
      icon: ICONS.plus,
      label: tr("terminal.new"),
      run: () =>
        void newTab().catch((error) =>
          api.ui.toast(String(error instanceof Error ? error.message : error), "error"),
        ),
    });
    addItem({
      icon: ICONS.close,
      label: tr("terminal.close"),
      run: () => void closeTab(entry.status.id),
    });

    document.body.append(menu);
    const box = menu.getBoundingClientRect();
    const left = Math.max(8, Math.min(x, window.innerWidth - box.width - 8));
    const top = y + box.height + 8 > window.innerHeight ? Math.max(8, y - box.height) : y;
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menuEl = menu;
  };

  const applyFont = (settings) => {
    // Settings events are partial patches; only the terminal patch carries it.
    if (!settings?.terminal) return;
    const terminal = settings?.terminal ?? {};
    const raw = typeof terminal.fontFamily === "string" ? terminal.fontFamily.trim() : "";
    fontFamily = resolveTerminalFont(raw);
    fontSize = Number(terminal.fontSize) || 11;
    for (const entry of entries.values()) {
      entry.term.options.fontFamily = fontFamily;
      entry.term.options.fontSize = fontSize;
    }
    root.dataset.fontSize = String(fontSize);
    fitNow();
  };

  // The panel's width animates over 240ms, so a resize fires on every frame of a
  // collapse and a fit on each one reflows the text a little narrower — by the
  // time it settles the lines are shredded and only the geometry comes back.
  // Waiting for the width to stop changing means one fit, at the final size.
  let fitTimer;
  const observer = new ResizeObserver(() => {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(() => fitNow(), 180);
  });
  observer.observe(termsEl);

  const boot = async () => {
    const settings = await api.services.settings.get().catch(() => ({}));
    if (disposed) return;
    applyFont(settings);
    let list = await api.services.terminal.sessions();
    if (disposed) return;
    if (list.length === 0) {
      const created = await api.services.terminal.createSession();
      if (disposed) return;
      list = [created];
    }
    syncSessions(list, list[list.length - 1]?.id);
    activate(activeId);
  };
  void boot().catch((error) => {
    if (disposed) return;
    stateText.textContent = tr("terminal.stateUnavailable");
    api.ui.toast(String(error instanceof Error ? error.message : error), "error");
  });

  const offEvent = api.events.on("terminal", (payload) => {
    if (!payload || typeof payload !== "object") return;
    if (payload.type === "terminal-data" && typeof payload.data === "string") {
      const entry = entries.get(payload.sessionId);
      if (entry) entry.term.write(payload.data);
      return;
    }
    if (payload.type === "terminal-session" && payload.session?.id) {
      const next = payload.session;
      const entry = entries.get(next.id);
      if (!entry) {
        void reloadSessions(next.id);
        return;
      }
      entry.status = next;
      if (next.id === activeId) updateHeader(next);
      renderTabs();
    }
  });
  const offSettings = api.events.on("settings", (payload) => applyFont(payload));
  const offLocale = api.i18n.onChange(() => {
    for (const [action, key] of [
      ["clear", "terminal.clear"],
      ["restart", "terminal.restart"],
      ["new", "terminal.new"],
    ]) {
      const button = root.querySelector(`[data-action="${action}"]`);
      if (!button) continue;
      button.title = tr(key);
      button.setAttribute("aria-label", tr(key));
    }
    const hint = root.querySelector(".t-hint");
    if (hint) hint.textContent = tr("terminal.menuHint");
    renderTabs();
  });
  const offTheme = api.events.on("theme", () => {
    paletteCache = { key: "", value: null };
    for (const entry of entries.values()) syncEntryTheme(entry);
  });
  const offWorkspace = api.events.on("workspace", () => {
    for (const entry of entries.values()) {
      entry.term.dispose();
      entry.host.remove();
    }
    entries.clear();
    activeId = "";
    lastSize = "";
    void boot().catch(() => {});
  });

  const onContextMenu = (event) => {
    const host = event.target instanceof Element ? event.target.closest(".t-term") : null;
    if (!host) return;
    event.preventDefault();
    const id = host.dataset.sessionId;
    if (id && id !== activeId) activate(id);
    const entry = entries.get(id) ?? activeEntry();
    if (!entry) return;
    openMenu(entry, event.clientX, event.clientY);
  };
  const onMenuPointer = (event) => {
    if (menuEl && event.target instanceof Node && !menuEl.contains(event.target)) closeMenu();
  };
  const onMenuKey = (event) => {
    if (event.key === "Escape") closeMenu();
  };
  termsEl.addEventListener("contextmenu", onContextMenu);
  document.addEventListener("pointerdown", onMenuPointer, true);
  document.addEventListener("keydown", onMenuKey, true);
  document.addEventListener("scroll", closeMenu, true);
  window.addEventListener("blur", closeMenu);
  window.addEventListener("resize", closeMenu);

  root.querySelector('[data-action="clear"]').addEventListener("click", () => {
    activeEntry()?.term.clear();
    activeEntry()?.term.focus();
  });
  root.querySelector('[data-action="new"]').addEventListener("click", () => {
    void newTab().catch((error) =>
      api.ui.toast(String(error instanceof Error ? error.message : error), "error"),
    );
  });
  root.querySelector('[data-action="restart"]').addEventListener("click", () => {
    const entry = activeEntry();
    if (!entry) return;
    void restartEntry(entry);
  });

  const focusPanel = (event) => {
    window.dispatchEvent(
      new CustomEvent("workbench:panel-focus", { detail: { panel: "terminal.panel" } }),
    );
    void reloadSessions().then((list) => {
      if (event?.detail?.activateLast && list.length > 0) {
        activate(list[list.length - 1].id);
      }
      requestAnimationFrame(() => {
        fitNow();
        activeEntry()?.term.focus();
      });
    });
  };
  window.addEventListener("workbench:terminal-focus", focusPanel);

  return () => {
    disposed = true;
    clearTimeout(resizeTimer);
    closeMenu();
    observer.disconnect();
    offEvent();
    offSettings();
    offLocale();
    offTheme();
    offWorkspace();
    termsEl.removeEventListener("contextmenu", onContextMenu);
    document.removeEventListener("pointerdown", onMenuPointer, true);
    document.removeEventListener("keydown", onMenuKey, true);
    document.removeEventListener("scroll", closeMenu, true);
    window.removeEventListener("blur", closeMenu);
    window.removeEventListener("resize", closeMenu);
    window.removeEventListener("workbench:terminal-focus", focusPanel);
    for (const entry of entries.values()) entry.term.dispose();
    entries.clear();
  };
}
