import { iconSvg } from "@wanderpilot/plugin-api/icons";
import { Blocks, MessageSquare, Plug, Puzzle, Search, Sparkles } from "lucide";
import { EN, ZH_CN } from "./locales.mjs";

// lucide glyphs. The previous version carried a `svg(paths)` helper and copied
// lucide's path data by hand into each call — the same geometry, retyped, which is
// how a copied path drifts from the real one when lucide updates.
const ICONS = {
  chats: iconSvg(MessageSquare, { size: 18 }),
  search: iconSvg(Search, { size: 18 }),
  // Blocks, not PanelLeft: this opens the plugins page, and PanelLeft is the
  // "collapse the sidebar" glyph — it described the wrong thing entirely.
  capabilities: iconSvg(Blocks, { size: 18 }),
  skills: iconSvg(Sparkles, { size: 18 }),
  mcp: iconSvg(Plug, { size: 18 }),
  // Puzzle, not Box: Box is the artifacts mark (and the git submodule mark).
  // An extension is a piece you fit into something that already exists,
  // which is what the puzzle shape says and a plain box does not.
  extensions: iconSvg(Puzzle, { size: 18 }),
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
