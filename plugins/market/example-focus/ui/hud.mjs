import { STYLE, formatTime, remaining } from "./shared.mjs";
import { EN, ZH_CN } from "./locales.mjs";

export function mount(root, api) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.dataset.pwUi = "focus-hud";
  root.innerHTML = `<style>${STYLE}
    [data-pw-ui="focus-hud"] .hud { display:flex; align-items:center; gap:10px; padding:10px 11px; margin:0 2px 9px; }
    [data-pw-ui="focus-hud"] .hud-badge { display:grid; place-items:center; width:30px; height:30px; border-radius:50%; border:2px solid var(--color-accent); color:var(--color-accent); font:700 9.5px var(--font-mono); flex:none; }
    [data-pw-ui="focus-hud"] .hud-main { flex:1; min-width:0; }
    [data-pw-ui="focus-hud"] .hud-title { font:600 12px var(--font-ui); color:var(--color-text); display:flex; align-items:center; gap:6px; white-space:nowrap; }
    [data-pw-ui="focus-hud"] .hud-time { font:600 12px var(--font-mono); color:var(--color-accent); }
    [data-pw-ui="focus-hud"] .hud-sub { font:10.5px var(--font-ui); color:var(--color-text-muted); margin-top:3px; }
    [data-pw-ui="focus-hud"] .hud-bar { height:3px; border-radius:2px; background:var(--color-border); margin-top:8px; overflow:hidden; }
    [data-pw-ui="focus-hud"] .hud-fill { height:100%; width:0; background:var(--color-accent); transition:width 1s linear; }
    [data-pw-ui="focus-hud"] .hud-actions { display:flex; gap:4px; flex:none; }
  </style>`;
  const off = api.events.on("plugin:data", () => {
    void load();
  });
  const offLocale = api.i18n.onChange(() => render());
  let data = {};
  let duration = 25;
  let interval;

  async function load() {
    const [stored, settings] = await Promise.all([api.store.get(), api.settings.get()]);
    data = stored ?? {};
    duration = Number(settings.duration) || 25;
    render();
  }

  function render() {
    const left = remaining(data);
    const running = data?.endsAt && left > 0;
    root.innerHTML = `<style>${STYLE}
      [data-pw-ui="focus-hud"] .hud { display:flex; align-items:center; gap:10px; padding:10px 11px; margin:0 2px 9px; }
      [data-pw-ui="focus-hud"] .hud-badge { display:grid; place-items:center; width:30px; height:30px; border-radius:50%; border:2px solid var(--color-accent); color:var(--color-accent); font:700 9.5px var(--font-mono); flex:none; }
      [data-pw-ui="focus-hud"] .hud-main { flex:1; min-width:0; }
      [data-pw-ui="focus-hud"] .hud-title { font:600 12px var(--font-ui); color:var(--color-text); display:flex; align-items:center; gap:6px; white-space:nowrap; }
      [data-pw-ui="focus-hud"] .hud-time { font:600 12px var(--font-mono); color:var(--color-accent); }
      [data-pw-ui="focus-hud"] .hud-sub { font:10.5px var(--font-ui); color:var(--color-text-muted); margin-top:3px; }
      [data-pw-ui="focus-hud"] .hud-bar { height:3px; border-radius:2px; background:var(--color-border); margin-top:8px; overflow:hidden; }
      [data-pw-ui="focus-hud"] .hud-fill { height:100%; width:${running ? `${Math.round((left / (data.minutes * 60000)) * 100)}%` : "0%"}; background:var(--color-accent); transition:width 1s linear; }
      [data-pw-ui="focus-hud"] .hud-actions { display:flex; gap:4px; flex:none; }
    </style>
    <div class="focus-card hud" data-plugin-root="${api.plugin.id}">
      <div class="hud-badge">${running ? Math.ceil(left / 60000) : duration}</div>
      <div class="hud-main">
        <div class="hud-title">${running ? escapeHtml(data.label) : escapeHtml(t("focus.hud.title"))} ${running ? `<span class="hud-time">${formatTime(left)}</span>` : ""}</div>
        <div class="hud-sub">${running ? escapeHtml(t("focus.hud.pinned")) : escapeHtml(t("focus.hud.slot"))}</div>
        <div class="hud-bar"><div class="hud-fill"></div></div>
      </div>
      <div class="hud-actions">
        ${running ? `<button class="focus-btn" data-action="reset">${escapeHtml(t("focus.reset"))}</button>` : `<button class="focus-btn focus-btn-primary" data-action="start">${escapeHtml(t("focus.start"))}</button>`}
      </div>
    </div>`;
    root.querySelector('[data-action="start"]')?.addEventListener("click", () => api.services.commands.invoke("focus.start"));
    root.querySelector('[data-action="reset"]')?.addEventListener("click", () => api.services.commands.invoke("focus.reset"));
  }

  load();
  interval = setInterval(render, 1000);
  return () => {
    clearInterval(interval);
    off();
    offLocale();
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
