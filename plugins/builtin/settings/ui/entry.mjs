import { iconSvg } from "@wanderpilot/plugin-api/icons";
import { Settings } from "lucide";
import { EN, ZH_CN } from "./locales.mjs";

const ICON =
  iconSvg(Settings, { size: 18 });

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
