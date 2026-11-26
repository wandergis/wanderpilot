import { iconSvg } from "@wanderpilot/plugin-api/icons";
import { BookOpen } from "lucide";
const ICON =
  iconSvg(BookOpen, { size: 18 });

const STYLE = `
[data-pw-ui="memory-rail"] .mrw-btn { position:relative; display:grid; place-items:center; width:36px; height:36px; padding:0; border:1px solid transparent; border-radius:10px; background:transparent; color:var(--color-text-dim); cursor:pointer; transition:color .14s ease, background .14s ease, border-color .14s ease; }
[data-pw-ui="memory-rail"] .mrw-btn:hover { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="memory-rail"] .mrw-btn.active { border-color:var(--color-border); background:var(--color-panel-raised); color:var(--color-text); }
[data-pw-ui="memory-rail"] .mrw-btn.active::before { content:""; position:absolute; left:-8px; top:11px; bottom:11px; width:2px; border-radius:2px; background:var(--color-accent); }
[data-pw-ui="memory-rail"] .mrw-btn:focus-visible { outline:2px solid var(--color-accent); outline-offset:1px; }
`;

export function mount(root, api) {
  root.dataset.pwUi = "memory-rail";
  root.innerHTML = `<style>${STYLE}</style>`;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mrw-btn";
  button.title = api.i18n.t("memory.title");
  button.setAttribute("aria-label", api.i18n.t("memory.title"));
  button.innerHTML = ICON;
  button.addEventListener("click", () => {
    if (document.body.dataset.overlay === "memory") {
      api.ui.closeOverlay();
      return;
    }
    void api.services.commands.invoke("memory.open").catch((error) => {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
    });
  });
  root.append(button);

  // The rail is the page's activity bar: keep it lit while the page is open.
  const syncActive = (id) => {
    const active = id === "memory";
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  };
  syncActive(document.body.dataset.overlay ?? "");
  const onOverlayState = (event) => syncActive(event.detail?.id ?? "");
  window.addEventListener("workbench:overlay-state", onOverlayState);

  return () => {
    window.removeEventListener("workbench:overlay-state", onOverlayState);
    root.replaceChildren();
  };
}
