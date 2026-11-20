import { EN, ZH_CN } from "./locales.mjs";

const STYLE = `
[data-pw-ui="author-entry"] { display:flex; justify-content:center; width:100%; }
[data-pw-ui="author-entry"] .au-btn { display:grid; place-items:center; width:36px; height:36px; padding:0; border:1px solid transparent; border-radius:10px; background:transparent; cursor:pointer; transition:background .14s ease, border-color .14s ease; }
[data-pw-ui="author-entry"] .au-btn:hover { background:var(--color-selection); border-color:var(--color-border); }
[data-pw-ui="author-entry"] .au-avatar { width:28px; height:28px; border-radius:8px; object-fit:cover; display:block; }
:root[data-appearance="dark"] [data-pw-ui="author-entry"] .au-avatar { filter:invert(1); }
`;

export function mount(root, api) {
  root.dataset.pwUi = "author-entry";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.innerHTML = `<style>${STYLE}</style><button class="au-btn" type="button" title="${t("settings.author.entry")}" aria-label="${t("settings.author.open")}"><img class="au-avatar" src="wander-plugin://builtin.settings/assets/author.jpg" alt="" width="28" height="28" /></button>`;
  root.querySelector("button").addEventListener("click", () => {
    api.ui.showOverlay("settings", "about");
  });
  return api.i18n.onChange(() => {
    const button = root.querySelector("button");
    if (!button) return;
    button.title = t("settings.author.entry");
    button.setAttribute("aria-label", t("settings.author.open"));
  });
}
