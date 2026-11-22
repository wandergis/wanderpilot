/**
 * Providers entry on the rail footer.
 *
 * It lives in the footer next to Settings rather than in the main stack: a
 * model provider is configured once and revisited rarely, so it belongs with
 * the other configuration surfaces, not beside Conversations and Search.
 */
import { EN, ZH_CN } from "./locales.mjs";

// A chip outline with a pin on each side: reads as "a thing you plug a model
// into" without borrowing the electrical-plug metaphor, which at 18px looks like
// a USB cable.
const ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="5" width="14" height="14" rx="2.5"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/></svg>';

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