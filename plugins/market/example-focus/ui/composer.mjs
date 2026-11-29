import { STYLE } from "./shared.mjs";
import { EN, ZH_CN } from "./locales.mjs";

const ICON = '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="10" cy="10" r="6.2"/><path d="M10 6.8V10l2.2 1.5"/></svg>';

export function mount(root, api) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.dataset.pwUi = "focus-composer";
  const paint = () => {
    root.innerHTML = `<style>${STYLE}
      [data-pw-ui="focus-composer"] button { display:inline-flex; align-items:center; gap:5px; border:0; background:transparent; color:var(--color-text-muted); font:11px var(--font-ui); padding:5px 7px; border-radius:5px; cursor:pointer; }
      [data-pw-ui="focus-composer"] button:hover { background:var(--color-selection); color:var(--color-accent); }
    </style><button title="${t("focus.composer.title")}">${ICON}<span>${t("focus.composer")}</span></button>`;
    root.querySelector("button").addEventListener("click", () =>
      api.services.commands.invoke("focus.start"),
    );
  };
  paint();
  return api.i18n.onChange(paint);
}
