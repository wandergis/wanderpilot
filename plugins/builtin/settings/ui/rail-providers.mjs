import { iconSvg } from "@wanderpilot/plugin-api/icons";
import { Router } from "lucide";
/**
 * Providers entry on the rail footer.
 *
 * It lives in the footer next to Settings rather than in the main stack: a
 * model provider is configured once and revisited rarely, so it belongs with
 * the other configuration surfaces, not beside Conversations and Search.
 */
import { EN, ZH_CN } from "./locales.mjs";

const ICON =
  // Router: a provider is not "a machine" and not "the cloud", it is the thing that
  // sends each request to whichever upstream serves it — the gateway is literally a
  // router. Cloud was the previous pick and it only said "somewhere else".
  iconSvg(Router, { size: 18 });

const STYLE = `
[data-pw-ui="rail-providers"] { display:flex; justify-content:center; width:100%; }
[data-pw-ui="rail-providers"] .rp-btn { display:grid; place-items:center; width:36px; height:36px; padding:0; border:1px solid transparent; border-radius:10px; background:transparent; color:var(--color-text-dim); cursor:pointer; transition:color .14s ease, background .14s ease, border-color .14s ease; }
[data-pw-ui="rail-providers"] .rp-btn:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
`;

export function mount(root, api) {
  root.dataset.pwUi = "rail-providers";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.innerHTML = `<style>${STYLE}</style><button class="rp-btn" type="button" title="${t("settings.railProviders.title")}" aria-label="${t("settings.railProviders.open")}">${ICON}</button>`;
  root.querySelector("button").addEventListener("click", () => {
    if (document.body.dataset.overlay === "settings") {
      api.ui.closeOverlay();
      return;
    }
    void api.services.commands.invoke("settings.open-models").catch(() => {});
  });
  return api.i18n.onChange(() => {
    const button = root.querySelector("button");
    if (!button) return;
    button.title = t("settings.railProviders.title");
    button.setAttribute("aria-label", t("settings.railProviders.open"));
  });
}