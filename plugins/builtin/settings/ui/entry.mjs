import { EN, ZH_CN } from "./locales.mjs";

const ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/></svg>';

const STYLE = `
[data-pw-ui="settings-entry"] { display:flex; justify-content:center; width:100%; }
[data-pw-ui="settings-entry"] .se-btn { display:grid; place-items:center; width:36px; height:36px; padding:0; border:1px solid transparent; border-radius:10px; background:transparent; color:var(--color-text-dim); cursor:pointer; transition:color .14s ease, background .14s ease, border-color .14s ease; }
[data-pw-ui="settings-entry"] .se-btn:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
`;

export function mount(root, api) {
  root.dataset.pwUi = "settings-entry";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.innerHTML = `<style>${STYLE}</style><button class="se-btn" type="button" title="${t("settings.entry.title")}" aria-label="${t("settings.entry.open")}">${ICON}</button>`;
  root.querySelector("button").addEventListener("click", () => {
    if (document.body.dataset.overlay === "settings") {
      api.ui.closeOverlay();
      return;
    }
    api.ui.showOverlay("settings");
  });
  return api.i18n.onChange(() => {
    const button = root.querySelector("button");
    if (!button) return;
    button.title = t("settings.entry.title");
    button.setAttribute("aria-label", t("settings.entry.open"));
  });
}
