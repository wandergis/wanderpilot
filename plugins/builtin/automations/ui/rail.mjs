import { EN, ZH_CN } from "./locales.mjs";

const ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 1.8"/></svg>';

const STYLE = `
.au-rail { display:grid; place-items:center; width:36px; height:36px; padding:0; border:1px solid transparent;
  border-radius:10px; background:transparent; color:var(--color-text-dim); cursor:pointer;
  transition:color .14s ease, background .14s ease, border-color .14s ease; }
.au-rail:hover { background:var(--color-selection); color:var(--color-text); }
.au-rail.active { border-color:var(--color-border); background:var(--color-panel-raised); color:var(--color-text); }
.au-rail.active::before { content:""; position:absolute; left:-8px; top:11px; bottom:11px; width:2px; border-radius:2px; background:var(--color-accent); }
.au-rail:focus-visible { outline:none; border-color:var(--color-accent); color:var(--color-text); }
`;

export function mount(root, api) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const style = document.createElement("style");
  style.textContent = STYLE;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "au-rail";
  button.title = t("automations.title");
  button.setAttribute("aria-label", t("automations.open"));
  button.dataset.testid = "rail-automations";
  button.innerHTML = ICON;
  button.addEventListener("click", () => {
    void api.services.commands.invoke("automations.open").catch((error) => {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
    });
  });
  root.append(style, button);

  const syncActive = (id) => {
    const active = id === "automations";
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  };
  syncActive(document.body.dataset.overlay ?? "");
  const onOverlayState = (event) => syncActive(event.detail?.id ?? "");
  window.addEventListener("workbench:overlay-state", onOverlayState);

  const offLocale = api.i18n.onChange(() => {
    button.title = t("automations.title");
    button.setAttribute("aria-label", t("automations.open"));
  });
  return () => {
    window.removeEventListener("workbench:overlay-state", onOverlayState);
    offLocale();
    root.replaceChildren();
  };
}
