import { EN, ZH_CN } from "./locales.mjs";

const ICONS = {
  rewind:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4.2 7.4h6.4a5.2 5.2 0 1 1-4.9 6.9"/><path d="M4.2 4.2v3.2h3.2"/></svg>',
  fork: '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="6" cy="5" r="1.7"/><circle cx="6" cy="15" r="1.7"/><circle cx="14" cy="9" r="1.7"/><path d="M6 6.7v6.6M6 9c0-2.2 1.6-2.6 6.3-2.6"/></svg>',
  close:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/></svg>',
};

const STYLE = `
[data-pw-ui="session-history"] { display:flex; flex-direction:column; gap:0; min-height:0; }
[data-pw-ui="session-history"] .h-head { display:flex; align-items:flex-start; justify-content:space-between; padding:2px 2px 14px; border-bottom:1px solid var(--color-border); }
[data-pw-ui="session-history"] .h-title { font:600 15px var(--font-ui); color:var(--color-text); letter-spacing:.01em; }
[data-pw-ui="session-history"] .h-sub { margin-top:5px; font:var(--sidebar-weight-meta) var(--sidebar-text-meta)/1.5 var(--font-ui); color:var(--color-text-dim); max-width:420px; }
[data-pw-ui="session-history"] .h-close { width:26px; height:26px; display:grid; place-items:center; border:1px solid transparent; border-radius:6px; background:transparent; color:var(--color-text-muted); cursor:pointer; }
[data-pw-ui="session-history"] .h-close:hover { border-color:var(--color-border); color:var(--color-text); }
[data-pw-ui="session-history"] .h-list { display:flex; flex-direction:column; gap:2px; overflow:auto; min-height:0; padding:8px 0 2px; max-height:min(56vh, 520px); }
[data-pw-ui="session-history"] .h-item { display:flex; align-items:flex-start; gap:10px; padding:6px 6px; border-radius:7px; }
[data-pw-ui="session-history"] .h-item:hover { background:var(--color-selection); }
[data-pw-ui="session-history"] .h-index { flex:none; width:24px; height:24px; display:grid; place-items:center; border:1px solid var(--color-border); border-radius:50%; font:var(--sidebar-weight-meta) var(--sidebar-text-meta) var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="session-history"] .h-body { flex:1; min-width:0; }
[data-pw-ui="session-history"] .h-text { font:var(--sidebar-weight-body) var(--sidebar-text-body)/1.5 var(--font-ui); color:var(--color-text); overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
[data-pw-ui="session-history"] .h-actions { display:flex; gap:4px; flex:none; align-self:center; }
[data-pw-ui="session-history"] .h-btn { display:inline-flex; align-items:center; gap:5px; padding:5px 8px; border:1px solid var(--color-border); border-radius:5px; background:transparent; color:var(--color-text-muted); font:var(--sidebar-weight-meta) var(--sidebar-text-meta) var(--font-ui); cursor:pointer; white-space:nowrap; }
[data-pw-ui="session-history"] .h-btn:hover { border-color:var(--color-accent); color:var(--color-text); }
[data-pw-ui="session-history"] .h-btn.confirm { border-color:var(--color-warning); color:var(--color-warning); }
[data-pw-ui="session-history"] .h-btn[disabled] { opacity:.5; cursor:default; }
[data-pw-ui="session-history"] .h-empty { padding:28px 10px; text-align:center; font:var(--sidebar-weight-meta) var(--sidebar-text-meta)/1.6 var(--font-mono); color:var(--color-text-dim); }
`;

const textOf = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

export function mount(root, api) {
  root.dataset.pwUi = "session-history";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="h-head">
      <div>
        <div class="h-title">${t("sessions.history")}</div>
        <div class="h-sub">${t("sessions.history.sub")}</div>
      </div>
      <button type="button" class="h-close" data-action="close" title="${t("sessions.history.close")}" aria-label="${t("sessions.history.close")}">${ICONS.close}</button>
    </div>
    <div class="h-list" data-role="list"><div class="h-empty">${t("sessions.history.loading")}</div></div>
  `;

  const list = root.querySelector('[data-role="list"]');
  let checkpoints = [];
  let busy = "";
  let confirmRewind = "";
  let confirmTimer = 0;
  let disposed = false;

  const render = () => {
    if (disposed) return;
    if (checkpoints.length === 0) {
      list.innerHTML = `<div class="h-empty">${t("sessions.history.empty")}</div>`;
      return;
    }
    list.innerHTML = [...checkpoints]
      .reverse()
      .map((checkpoint) => {
        const number = checkpoint.index + 1;
        const disabled = busy === checkpoint.id ? "disabled" : "";
        const confirm = confirmRewind === checkpoint.id;
        return `
          <div class="h-item">
            <span class="h-index">${number}</span>
            <div class="h-body"><div class="h-text">${escapeHtml(textOf(checkpoint.text) || t("sessions.history.emptyPrompt"))}</div></div>
            <div class="h-actions">
              <button type="button" class="h-btn${confirm ? " confirm" : ""}" data-action="rewind" data-id="${escapeAttr(checkpoint.id)}" ${disabled}>
                ${ICONS.rewind}<span>${confirm ? t("sessions.history.confirm") : t("sessions.history.rewind")}</span>
              </button>
              <button type="button" class="h-btn" data-action="fork" data-id="${escapeAttr(checkpoint.id)}" ${disabled}>
                ${ICONS.fork}<span>${t("sessions.history.fork")}</span>
              </button>
            </div>
          </div>`;
      })
      .join("");

    for (const button of list.querySelectorAll("[data-action]")) {
      button.addEventListener("click", () => {
        const id = button.dataset.id;
        if (button.dataset.action === "rewind") {
          if (confirmRewind !== id) {
            confirmRewind = id;
            clearTimeout(confirmTimer);
            confirmTimer = setTimeout(() => {
              confirmRewind = "";
              render();
            }, 4000);
            render();
            return;
          }
          void run(id, "rewind");
        } else {
          void run(id, "fork");
        }
      });
    }
  };

  const run = async (id, action) => {
    if (busy) return;
    busy = id;
    render();
    try {
      if (action === "rewind") {
        const text = await api.services.sessions.rewind(id);
        if (typeof text === "string" && text.length > 0) {
          window.dispatchEvent(
            new CustomEvent("workbench:composer-draft", { detail: { text } }),
          );
        }
        api.ui.toast(t("sessions.history.rewound"), "success");
      } else {
        await api.services.sessions.fork(id);
        api.ui.toast(t("sessions.history.forked"), "success");
      }
      api.ui.closeOverlay();
    } catch (error) {
      api.ui.toast(String(error instanceof Error ? error.message : error), "error");
      busy = "";
      render();
    }
  };

  root.querySelector('[data-action="close"]').addEventListener("click", () => api.ui.closeOverlay());

  void (async () => {
    try {
      checkpoints = await api.services.sessions.checkpoints();
      if (!disposed) render();
    } catch (error) {
      if (disposed) return;
      list.innerHTML = `<div class="h-empty">${escapeHtml(String(error instanceof Error ? error.message : error))}</div>`;
    }
  })();

  const offLocale = api.i18n.onChange(() => {
    const title = root.querySelector(".h-title");
    if (title) title.textContent = t("sessions.history");
    const sub = root.querySelector(".h-sub");
    if (sub) sub.textContent = t("sessions.history.sub");
    const close = root.querySelector('[data-action="close"]');
    if (close) {
      close.title = t("sessions.history.close");
      close.setAttribute("aria-label", t("sessions.history.close"));
    }
    render();
  });

  return () => {
    disposed = true;
    clearTimeout(confirmTimer);
    offLocale();
  };
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => {
    if (char === "&") return "&amp;";
    if (char === "<") return "&lt;";
    if (char === ">") return "&gt;";
    if (char === '"') return "&quot;";
    return "&#39;";
  });
}

function escapeAttr(value) {
  return escapeHtml(String(value));
}
