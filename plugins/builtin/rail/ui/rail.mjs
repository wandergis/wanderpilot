import { EN, ZH_CN } from "./locales.mjs";

const svg = (paths) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

const ICONS = {
  chats: svg(
    '<path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/><path d="M12 11h.01"/><path d="M16 11h.01"/><path d="M8 11h.01"/>',
  ),
  search: svg('<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>'),
  capabilities: svg(
    '<path d="M10 22V7a1 1 0 0 0-1-1H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5a1 1 0 0 0-1-1H2"/><rect x="14" y="2" width="8" height="8" rx="1"/>',
  ),
  skills: svg(
    '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
  ),
  mcp: svg(
    '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z"/>',
  ),
  extensions: svg(
    '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
  ),
};

const STYLE = `
[data-pw-ui="rail"] { display:flex; flex-direction:column; align-items:center; gap:4px; width:100%; padding:2px 0; }
[data-pw-ui="rail"] .r-btn { position:relative; display:grid; place-items:center; width:36px; height:36px; padding:0; border:1px solid transparent; border-radius:10px; background:transparent; color:var(--color-text-dim); cursor:pointer; transition:color .14s ease, background .14s ease, border-color .14s ease; }
[data-pw-ui="rail"] .r-btn:hover { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="rail"] .r-btn.active { border-color:var(--color-border); background:var(--color-panel-raised); color:var(--color-text); }
[data-pw-ui="rail"] .r-btn.active::before { content:""; position:absolute; left:-8px; top:11px; bottom:11px; width:2px; border-radius:2px; background:var(--color-accent); }
[data-pw-ui="rail"] .r-sep { width:18px; height:1px; margin:5px 0 4px; background:var(--color-border); }
`;

/**
 * The top of the rail is workspace navigation only: conversations, search, and
 * the customize entries. Configuration surfaces (providers, usage, about,
 * settings) contribute to `app.rail.bottom` from their own plugins, so the two
 * groups cannot drift into each other here.
 */
const ITEMS = [
  { id: "chats", icon: "chats", label: "rail.conversations", active: true },
  { id: "search", icon: "search", label: "rail.search", command: "search.open" },
  {
    id: "plugins",
    icon: "capabilities",
    label: "rail.plugins",
    command: "customize.plugins",
    sepBefore: true,
  },
  { id: "skills", icon: "skills", label: "rail.skills", command: "customize.skills" },
  {
    id: "extensions",
    icon: "extensions",
    label: "rail.extensions",
    command: "customize.extensions",
  },
  { id: "mcp", icon: "mcp", label: "rail.mcp", command: "customize.mcp" },
];

export function mount(root, api) {
  root.dataset.pwUi = "rail";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.innerHTML = `<style>${STYLE}</style>`;

  let chatsButton;
  let currentOverlay = document.body.dataset.overlay ?? "";
  let sidebarCollapsed =
    document.querySelector(".workspace")?.classList.contains("sidebar-collapsed") ?? false;
  const syncSidebar = (collapsed) => {
    sidebarCollapsed = collapsed;
    if (!chatsButton) return;
    chatsButton.classList.toggle("active", !collapsed && !currentOverlay);
    chatsButton.setAttribute("aria-pressed", String(!collapsed));
    chatsButton.title = collapsed
      ? t("rail.showConversations")
      : t("rail.hideConversations");
    chatsButton.setAttribute("aria-label", chatsButton.title);
  };
  const onSidebarState = (event) => syncSidebar(Boolean(event.detail?.collapsed));
  window.addEventListener("workbench:sidebar-state", onSidebarState);

  const syncOverlay = (id) => {
    currentOverlay = id;
    for (const button of root.querySelectorAll(".r-btn[data-action]")) {
      if (button.dataset.action === "chats") continue;
      button.classList.toggle("active", button.dataset.action === id);
    }
    syncSidebar(sidebarCollapsed);
  };
  const onOverlayState = (event) => syncOverlay(event.detail?.id ?? "");
  window.addEventListener("workbench:overlay-state", onOverlayState);

  const run = (command) => {
    void api.services.commands.invoke(command).catch((error) => {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
    });
  };

  for (const item of ITEMS) {
    if (item.sepBefore) {
      const separator = document.createElement("div");
      separator.className = "r-sep";
      root.append(separator);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = `r-btn${item.active ? " active" : ""}`;
    button.dataset.action = item.id;
    button.title = t(item.label);
    button.setAttribute("aria-label", t(item.label));
    button.dataset.labelKey = item.label;
    button.innerHTML = ICONS[item.icon];
    if (item.id === "chats") {
      chatsButton = button;
      button.setAttribute("aria-pressed", "true");
      button.addEventListener("click", () => {
        // A page can cover the conversation; the conversations button is the
        // universal "back" affordance. Without an open surface it toggles the
        // conversation panel instead.
        if (document.body.dataset.overlay) {
          api.ui.closeOverlay();
          return;
        }
        window.dispatchEvent(new CustomEvent("workbench:sidebar-toggle"));
      });
    } else {
      button.addEventListener("click", () => {
        if (document.body.dataset.overlay === item.id) {
          api.ui.closeOverlay();
          return;
        }
        run(item.command);
      });
    }
    root.append(button);
  }
  syncSidebar(sidebarCollapsed);
  syncOverlay(currentOverlay);

  const offLocale = api.i18n.onChange(() => {
    for (const button of root.querySelectorAll(".r-btn[data-label-key]")) {
      const label = t(button.dataset.labelKey);
      button.title = label;
      button.setAttribute("aria-label", label);
    }
    syncSidebar(sidebarCollapsed);
  });

  return () => {
    offLocale();
    window.removeEventListener("workbench:sidebar-state", onSidebarState);
    window.removeEventListener("workbench:overlay-state", onOverlayState);
  };
}
