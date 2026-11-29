import { STYLE, formatTime, remaining } from "./shared.mjs";
import { EN, ZH_CN } from "./locales.mjs";

export function mount(root, api) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.dataset.pwUi = "focus-chip";
  root.innerHTML = `<style>${STYLE}
    [data-pw-ui="focus-chip"] .chip { display:inline-flex; align-items:center; gap:6px; border:0; background:transparent; color:var(--color-text-muted); font:10.5px var(--font-mono); padding:3px 5px; border-radius:4px; cursor:pointer; }
    [data-pw-ui="focus-chip"] .chip:hover { background:var(--color-selection); color:var(--color-text); }
    [data-pw-ui="focus-chip"] .ring { width:8px; height:8px; border-radius:50%; border:1.5px solid var(--color-accent); }
    [data-pw-ui="focus-chip"] .ring.live { background:var(--color-accent); box-shadow:0 0 0 3px var(--color-accent-soft); }
  </style><button class="chip"><span class="ring"></span><span data-role="text">${t("focus.idle")}</span></button>`;
  let data = {};
  const render = () => {
    const left = remaining(data);
    const chip = root.querySelector(".chip");
    chip.querySelector('[data-role="text"]').textContent =
      left > 0 ? t("focus.running", { time: formatTime(left) }) : t("focus.idle");
    chip.querySelector(".ring").classList.toggle("live", left > 0);
  };
  root.querySelector(".chip").addEventListener("click", () =>
    api.services.commands.invoke("focus.start"),
  );
  const off = api.events.on("plugin:data", async () => {
    data = (await api.store.get()) ?? {};
    render();
  });
  const offLocale = api.i18n.onChange(render);
  (async () => {
    data = (await api.store.get()) ?? {};
    render();
  })();
  const interval = setInterval(render, 1000);
  return () => {
    clearInterval(interval);
    off();
    offLocale();
  };
}
