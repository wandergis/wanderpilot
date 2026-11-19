import { EN, ZH_CN } from "./locales.mjs";

const ICONS = {
  gauge:
    '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 11a5.2 5.2 0 1 1 10 0"/><path d="m8 11 2.6-3.2"/><circle cx="8" cy="11" r="1"/></svg>',
  chevron:
    '<svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m4.5 6.5 3.5 3.5 3.5-3.5"/></svg>',
  compress:
    '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M8 2.5v4M6.2 4.8 8 6.6l1.8-1.8M8 13.5v-4M6.2 11.2 8 9.4l1.8 1.8"/><path d="M3 8h10"/></svg>',
};

const STYLE = `
[data-pw-ui="models-context"] { position:relative; display:inline-flex; align-items:center; }
[data-pw-ui="models-context"] .cx-pill { display:inline-flex; flex:none; align-items:center; gap:5px; height:24px; padding:0 8px 0 6px; border:1px solid var(--color-border); border-radius:999px; background:transparent; color:var(--color-text-muted); font:11px var(--font-mono); white-space:nowrap; cursor:pointer; }
[data-pw-ui="models-context"] .cx-pill:hover { color:var(--color-text); border-color:var(--color-border-strong); background:var(--color-selection); }
[data-pw-ui="models-context"] .cx-pill svg { color:var(--color-accent); }
[data-pw-ui="models-context"] .cx-used { color:var(--color-text-muted); }
[data-pw-ui="models-context"] .cx-sep { color:var(--color-text-dim); opacity:.55; }
[data-pw-ui="models-context"] .cx-window { color:var(--color-text-dim); font-size:10px; }
[data-pw-ui="models-context"] .cx-arc { width:20px; height:20px; display:grid; place-items:center; }
[data-pw-ui="models-context"] .cx-arc svg { transform:rotate(-90deg); }
[data-pw-ui="models-context"] .cx-arc .track { stroke:var(--color-border); }
[data-pw-ui="models-context"] .cx-arc .value { stroke:var(--color-accent); transition:stroke-dashoffset .3s ease; }
[data-pw-ui="models-context"].warn .cx-arc .value { stroke:var(--color-warning); }
[data-pw-ui="models-context"].danger .cx-arc .value { stroke:var(--color-danger); }
[data-pw-ui="models-context"] .cx-pop { position:absolute; bottom:calc(100% + 8px); left:0; width:266px; padding:12px; border:1px solid var(--color-border); border-radius:9px; background:var(--color-panel); box-shadow:0 14px 40px rgba(0,0,0,.34); z-index:40; }
[data-pw-ui="models-context"] .cx-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:9px; }
[data-pw-ui="models-context"] .cx-title { font:600 11px var(--font-ui); letter-spacing:.02em; color:var(--color-text); }
[data-pw-ui="models-context"] .cx-num { font:11px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="models-context"] .cx-bar { height:4px; border-radius:2px; background:var(--color-border); overflow:hidden; }
[data-pw-ui="models-context"] .cx-bar span { display:block; height:100%; width:0; background:var(--color-accent); transition:width .3s ease; }
[data-pw-ui="models-context"].warn .cx-bar span { background:var(--color-warning); }
[data-pw-ui="models-context"].danger .cx-bar span { background:var(--color-danger); }
[data-pw-ui="models-context"] .cx-row { display:flex; align-items:baseline; justify-content:space-between; margin-top:7px; font:10.5px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="models-context"] .cx-section { margin-top:12px; padding-top:11px; border-top:1px solid var(--color-border); }
[data-pw-ui="models-context"] .cx-label { display:block; margin-bottom:7px; font:10px var(--font-ui); letter-spacing:.08em; text-transform:uppercase; color:var(--color-text-dim); }
[data-pw-ui="models-context"] .cx-levels { display:flex; flex-wrap:wrap; gap:4px; }
[data-pw-ui="models-context"] .cx-level { padding:3px 8px; border:1px solid var(--color-border); border-radius:5px; background:transparent; color:var(--color-text-muted); font:10.5px var(--font-ui); cursor:pointer; }
[data-pw-ui="models-context"] .cx-level:hover { color:var(--color-text); }
[data-pw-ui="models-context"] .cx-level.active { border-color:var(--color-accent); color:var(--color-accent); background:var(--color-selection); }
[data-pw-ui="models-context"] .cx-action { display:flex; align-items:center; gap:7px; width:100%; margin-top:11px; padding:6px 9px; border:1px solid var(--color-border); border-radius:6px; background:transparent; color:var(--color-text); font:11px var(--font-ui); cursor:pointer; }
[data-pw-ui="models-context"] .cx-action:hover { border-color:var(--color-accent); background:var(--color-selection); }
[data-pw-ui="models-context"] .cx-action svg { color:var(--color-accent); }
[data-pw-ui="models-context"] .cx-action[disabled] { opacity:.55; cursor:default; border-color:var(--color-border); background:transparent; }
[data-pw-ui="models-context"] .cx-hint { margin-top:7px; font:10px var(--font-mono); color:var(--color-text-dim); line-height:1.45; }
[data-pw-ui="models-context"] .cx-empty { font:10.5px var(--font-mono); color:var(--color-text-dim); }
`;

function formatTokens(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1)}m`;
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 100_000 ? 0 : 1)}k`;
  return String(Math.round(value));
}

function arc(percent) {
  const clamped = Math.max(0, Math.min(100, percent ?? 0));
  const circumference = 2 * Math.PI * 7;
  const offset = circumference - (clamped / 100) * circumference;
  return `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
    <circle class="track" cx="10" cy="10" r="7" fill="none" stroke-width="2.4"></circle>
    <circle class="value" cx="10" cy="10" r="7" fill="none" stroke-width="2.4"
      stroke-linecap="round" stroke-dasharray="${circumference.toFixed(2)}"
      stroke-dashoffset="${offset.toFixed(2)}"></circle>
  </svg>`;
}

export function mount(root, api) {
  root.dataset.pwUi = "models-context";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const style = document.createElement("style");
  style.textContent = STYLE;
  root.append(style);

  const host = document.createElement("div");
  host.innerHTML = `
    <button type="button" class="cx-pill" data-action="toggle" aria-haspopup="dialog" aria-expanded="false" title="${t("models.context.title")}">
      <span class="cx-arc" data-role="arc">${arc(0)}</span>
      <span data-role="compact-label">${t("models.context.label")}</span>
      ${ICONS.chevron}
    </button>
  `;
  root.append(host);

  const pill = host.querySelector('[data-action="toggle"]');
  const arcHost = host.querySelector('[data-role="arc"]');
  const label = host.querySelector('[data-role="compact-label"]');
  let info;
  let open = false;
  let busy = false;
  let disposed = false;
  let timer = 0;

  const close = () => {
    open = false;
    pill.setAttribute("aria-expanded", "false");
    host.querySelector(".cx-pop")?.remove();
  };

  const render = () => {
    const percent = typeof info?.percent === "number" ? info.percent : 0;
    root.classList.toggle("warn", percent >= 70 && percent < 90);
    root.classList.toggle("danger", percent >= 90);
    arcHost.innerHTML = arc(percent);
    if (info?.tokens) {
      label.innerHTML = `<span class="cx-used">${formatTokens(info.tokens)}</span><span class="cx-sep">/</span><span class="cx-window">${formatTokens(info.contextWindow)}</span>`;
      pill.setAttribute(
        "aria-label",
        t("models.context.usedAria", {
          percent: percent.toFixed(0),
          used: formatTokens(info.tokens),
          total: formatTokens(info.contextWindow),
        }),
      );
    } else {
      label.textContent = t("models.context.label");
      pill.setAttribute("aria-label", t("models.context.estimate"));
    }
    pill.title = info?.tokens
      ? t("models.context.usedTitle", { percent: percent.toFixed(1) })
      : t("models.context.estimate");
    if (open) renderPopover();
  };

  const renderPopover = () => {
    host.querySelector(".cx-pop")?.remove();
    const percent = typeof info?.percent === "number" ? info.percent : 0;
    const levels = Array.isArray(info?.thinkingLevels) ? info.thinkingLevels : [];
    const pop = document.createElement("div");
    pop.className = "cx-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", t("models.context.controls"));
    pop.innerHTML = `
      <div class="cx-head">
        <span class="cx-title">${t("models.context.window")}</span>
        <span class="cx-num">${typeof info?.percent === "number" ? `${percent.toFixed(1)}%` : "—"}</span>
      </div>
      ${
        info?.contextWindow
          ? `<div class="cx-bar"><span style="width:${Math.min(100, percent)}%"></span></div>
             <div class="cx-row"><span>${t("models.context.used", { tokens: formatTokens(info?.tokens ?? null) })}</span><span>${t("models.context.windowValue", { tokens: formatTokens(info.contextWindow) })}</span></div>`
          : `<div class="cx-empty">${t("models.context.empty")}</div>`
      }
      ${
        levels.length > 0
          ? `<div class="cx-section">
               <span class="cx-label">${t("models.context.reasoning")}</span>
               <div class="cx-levels">${levels
                 .map(
                   (level) =>
                     `<button type="button" class="cx-level${level === info.thinkingLevel ? " active" : ""}" data-level="${level}">${level}</button>`,
                 )
                 .join("")}</div>
             </div>`
          : ""
      }
      <button type="button" class="cx-action" data-action="compact" ${busy ? "disabled" : ""}>
        ${ICONS.compress}<span>${busy ? t("models.context.compacting") : t("models.context.compact")}</span>
      </button>
      <div class="cx-hint">${t("models.context.hint")}</div>
    `;
    host.append(pop);

    pop.querySelector('[data-action="compact"]')?.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      renderPopover();
      try {
        info = await api.services.agent.compact();
        api.ui.toast(t("models.context.compacted"), "success");
      } catch (error) {
        api.ui.toast(String(error instanceof Error ? error.message : error), "error");
      } finally {
        busy = false;
        if (!disposed) render();
      }
    });
    for (const button of pop.querySelectorAll("[data-level]")) {
      button.addEventListener("click", async () => {
        try {
          info = await api.services.agent.setThinking(button.dataset.level);
          render();
        } catch (error) {
          api.ui.toast(String(error instanceof Error ? error.message : error), "error");
        }
      });
    }
  };

  const refresh = async () => {
    try {
      info = await api.services.agent.context();
      if (!disposed) render();
    } catch {
      // Session may still be booting; the next event retries.
    }
  };

  const scheduleRefresh = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void refresh(), 350);
  };

  const onToggle = (event) => {
    event.stopPropagation();
    open = !open;
    pill.setAttribute("aria-expanded", String(open));
    if (open) {
      renderPopover();
      // The composer, model picker and command palette can change the level
      // without this plugin knowing; always start from a fresh snapshot.
      void refresh();
    } else {
      close();
    }
  };
  // The shell repaints its reasoning chip from the same event, so mirror it
  // here to keep both surfaces on one snapshot while the popover stays open.
  const onContextEvent = (event) => {
    const detail = event.detail;
    if (!detail || typeof detail.thinkingLevel !== "string") return;
    info = detail;
    if (!disposed) render();
  };
  const onDocumentClick = (event) => {
    if (open && !root.contains(event.target)) close();
  };
  const onKey = (event) => {
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      close();
      pill.focus();
    }
  };

  pill.addEventListener("click", onToggle);
  window.addEventListener("workbench:agent-context", onContextEvent);
  document.addEventListener("click", onDocumentClick);
  document.addEventListener("keydown", onKey, true);
  const offAgent = api.events.on("agent", scheduleRefresh);
  const offSession = api.events.on("session", scheduleRefresh);
  const offLocale = api.i18n.onChange(() => {
    pill.title = t("models.context.title");
    render();
  });

  void refresh();

  return () => {
    disposed = true;
    clearTimeout(timer);
    offAgent();
    offSession();
    offLocale();
    window.removeEventListener("workbench:agent-context", onContextEvent);
    document.removeEventListener("click", onDocumentClick);
    document.removeEventListener("keydown", onKey, true);
  };
}
