import { iconSvg } from "@wanderpilot/plugin-api/icons";
import { selectPanelContent } from "@wanderpilot/plugin-api/selection";
import { ChevronRight, Plus, RotateCw, Square, Trash2 } from "lucide";

// lucide glyph, not hand-drawn. The old map mixed three viewBoxes (16/20/24) and
// two stroke widths, so the plus, the trash and the stop square had different
// optical weights in one row of buttons.
const ICONS = {
  caret: iconSvg(ChevronRight, { size: 12 }),
  refresh: iconSvg(RotateCw, { size: 13 }),
  stop: iconSvg(Square, { size: 12 }),
  plus: iconSvg(Plus, { size: 13 }),
  trash: iconSvg(Trash2, { size: 13 }),
};

const STYLE = `
[data-pw-ui="processes"] { width:min(880px,100%); margin:0 auto 6px; border:1px solid var(--color-border);
  border-radius:12px; background:color-mix(in srgb, var(--color-panel) 94%, transparent); overflow:hidden; }
[data-pw-ui="processes"] [hidden] { display:none !important; }
[data-pw-ui="processes"] .pa-head { display:flex; align-items:center; gap:6px; padding:6px 10px 6px 13px; }
[data-pw-ui="processes"] .pa-toggle { display:flex; align-items:center; gap:7px; flex:1; min-width:0; padding:0;
  border:0; background:transparent; color:var(--color-text-muted); font:11.5px var(--font-ui); text-align:left; cursor:pointer; }
[data-pw-ui="processes"] .pa-toggle:hover { color:var(--color-text); }
[data-pw-ui="processes"] .pa-caret { display:flex; color:var(--color-text-dim); transition:transform .15s ease; }
[data-pw-ui="processes"].open .pa-caret { transform:rotate(90deg); }
[data-pw-ui="processes"] .pa-title { font-weight:600; color:var(--color-text); white-space:nowrap; }
[data-pw-ui="processes"] .pa-summary { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
  font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="processes"] .pa-live { width:5px; height:5px; border-radius:50%; background:var(--color-success);
  box-shadow:0 0 0 3px color-mix(in srgb, var(--color-success) 16%, transparent); }
[data-pw-ui="processes"] .pa-icon-btn { display:grid; place-items:center; width:var(--panel-control-size); height:var(--panel-control-size); border:1px solid transparent;
  border-radius:5px; background:transparent; color:var(--color-text-dim); cursor:pointer;
  /* The UA gives a button a 1px 6px padding; inside a 20px grid box that pushes the
     13px glyph 4px off centre, which is exactly what made these three look wrong. */
  padding:0; }
[data-pw-ui="processes"] .pa-icon-btn:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="processes"] .pa-body { border-top:1px solid var(--color-border); }
[data-pw-ui="processes"] .pa-rows { max-height:132px; overflow:auto; padding:2px 0; }
[data-pw-ui="processes"] .pa-row { display:grid; grid-template-columns:8px minmax(0,1fr) auto; gap:8px; align-items:center;
  padding:5px 10px 5px 13px; cursor:pointer; }
[data-pw-ui="processes"] .pa-row:hover { background:var(--color-selection); }
[data-pw-ui="processes"] .pa-row.active { background:var(--color-panel-raised); box-shadow:inset 2px 0 0 var(--color-accent); }
[data-pw-ui="processes"] .pa-row > span:nth-child(2) { display:block; min-width:0; }
[data-pw-ui="processes"] .pa-dot { width:6px; height:6px; border-radius:50%; background:var(--color-text-dim); }
[data-pw-ui="processes"] .pa-dot.running { background:var(--color-success); }
[data-pw-ui="processes"] .pa-dot.failed { background:var(--color-danger); }
[data-pw-ui="processes"] .pa-name { display:block; font:600 11px var(--font-ui); color:var(--color-text);
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="processes"] .pa-cmd { display:block; max-width:100%; font:10.5px/1.5 var(--font-mono); color:var(--color-text-dim);
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="processes"] .pa-meta { display:flex; align-items:center; gap:6px; font:10.5px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="processes"] .pa-stop { display:grid; place-items:center; width:20px; height:20px; padding:0; border:1px solid var(--color-border);
  border-radius:4px; background:transparent; color:var(--color-text-muted); cursor:pointer; }
[data-pw-ui="processes"] .pa-stop:hover { border-color:var(--color-danger); color:var(--color-danger); }
[data-pw-ui="processes"] .pa-output { margin:0; padding:8px 13px 10px; border-top:1px solid var(--color-border);
  background:var(--color-code-bg); font:10.5px/1.55 var(--font-mono); white-space:pre-wrap; word-break:break-word;
  max-height:150px; overflow:auto; }
/* Lots of normal output lands on stderr (python's http.server logs every request there), so
   neither stream is coloured red; failure is signalled by the header dot and the exit status. */
[data-pw-ui="processes"] .pa-line-stderr { color:var(--color-text-muted); }
[data-pw-ui="processes"] .pa-line-stdout { color:var(--color-text-muted); }
[data-pw-ui="processes"] .pa-empty { padding:10px 13px; font-size:11px; line-height:1.6; color:var(--color-text-dim); }
[data-pw-ui="processes"] .pa-form { display:grid; gap:5px; padding:8px 10px 9px 13px; border-top:1px solid var(--color-border); }
[data-pw-ui="processes"] .pa-form-row { display:flex; gap:6px; }
[data-pw-ui="processes"] .pa-input { flex:1; min-width:0; box-sizing:border-box; padding:4px 8px; border:1px solid var(--color-border);
  border-radius:5px; background:var(--color-code-bg); color:var(--color-text); font:10.5px var(--font-mono); outline:none; }
[data-pw-ui="processes"] .pa-input:focus { border-color:var(--color-accent); }
[data-pw-ui="processes"] .pa-input[data-field="name"] { flex:0 0 88px; }
[data-pw-ui="processes"] .pa-run { padding:4px 10px; border:1px solid var(--color-border-strong); border-radius:5px;
  background:var(--color-panel-raised); color:var(--color-text); font:600 10.5px var(--font-ui); cursor:pointer; }
[data-pw-ui="processes"] .pa-run:hover { border-color:var(--color-accent); }
[data-pw-ui="processes"] .pa-hint { font:10.5px/1.5 var(--font-ui); color:var(--color-text-dim); }
`;

const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const LIVE = new Set(["running", "terminating", "terminate_timeout"]);
const live = (status) => LIVE.has(status);

const elapsed = (info) => {
  const seconds = Math.max(0, Math.round(((info.endTime ?? Date.now()) - info.startTime) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h`;
};

export function mount(root, api) {
  const t = api.i18n.t;
  let list = [];
  let selected = "";
  let output = [];
  let open = false;
  let formOpen = false;
  let busy = false;
  let disposed = false;

  root.dataset.pwUi = "processes";
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="pa-head">
      <button class="pa-toggle" type="button" data-action="toggle" aria-expanded="false">
        <span class="pa-caret">${ICONS.caret}</span>
        <span class="pa-title">${t("processes.title")}</span>
        <span class="pa-live" data-role="live" hidden></span>
        <span class="pa-summary" data-role="summary"></span>
      </button>
      <button class="pa-icon-btn" type="button" data-action="toggle-form" title="${t("processes.runTitle")}" aria-label="${t("processes.runTitle")}">${ICONS.plus}</button>
      <button class="pa-icon-btn" type="button" data-action="clear" title="${t("processes.clear")}" aria-label="${t("processes.clear")}">${ICONS.trash}</button>
      <button class="pa-icon-btn" type="button" data-action="refresh" title="${t("processes.refresh")}" aria-label="${t("processes.refresh")}">${ICONS.refresh}</button>
    </div>
    <div class="pa-body" data-role="body" hidden>
      <div class="pa-rows" data-role="rows"></div>
      <pre class="pa-output" data-role="output" hidden></pre>
      <div class="pa-form" data-role="form" hidden>
        <div class="pa-form-row">
          <input class="pa-input" data-field="name" placeholder="${t("processes.namePlaceholder")}" spellcheck="false" />
          <input class="pa-input" data-field="command" placeholder="${t("processes.commandPlaceholder")}" spellcheck="false" />
          <button class="pa-run" type="button" data-action="start">${t("processes.start")}</button>
        </div>
        <div class="pa-hint">${t("processes.hint")}</div>
      </div>
    </div>
  `;

  const summaryEl = root.querySelector('[data-role="summary"]');
  const liveEl = root.querySelector('[data-role="live"]');
  const bodyEl = root.querySelector('[data-role="body"]');
  const rowsEl = root.querySelector('[data-role="rows"]');
  const outputEl = root.querySelector('[data-role="output"]');
  const formEl = root.querySelector('[data-role="form"]');
  const toggleEl = root.querySelector('[data-action="toggle"]');

  const paint = () => {
    const running = list.filter((entry) => live(entry.status)).length;
    const finished = list.length - running;
    const visible = list.length > 0 || formOpen;
    root.hidden = !visible;
    if (!visible) return;
    summaryEl.textContent = finished
      ? `${t("processes.runningCount", { count: running })} · ${t("processes.finishedCount", { count: finished })}`
      : t("processes.runningCount", { count: running });
    liveEl.hidden = running === 0;
    toggleEl.setAttribute("aria-expanded", String(open));
    root.classList.toggle("open", open);
    bodyEl.hidden = !open || (list.length === 0 && !formOpen);
    formEl.hidden = !formOpen;

    if (!selected || !list.some((entry) => entry.id === selected)) {
      selected = list.find((entry) => live(entry.status))?.id ?? list[0]?.id ?? "";
    }
    rowsEl.innerHTML =
      list.length === 0
        ? `<div class="pa-empty">${t("processes.emptyList")}</div>`
        : list
            .map((entry) => {
              const state = live(entry.status)
                ? "running"
                : entry.success === false
                  ? "failed"
                  : "";
              return `<div class="pa-row${entry.id === selected ? " active" : ""}" role="button" tabindex="0" data-process="${escapeHtml(entry.id)}">
                <span class="pa-dot ${state}"></span>
                <span>
                  <span class="pa-name">${escapeHtml(entry.name)}</span>
                  <span class="pa-cmd">${escapeHtml(entry.command)}</span>
                </span>
                <span class="pa-meta">${live(entry.status) ? elapsed(entry) : escapeHtml(entry.status)}${
                  live(entry.status)
                    ? `<button class="pa-stop" type="button" data-stop="${escapeHtml(entry.id)}" title="${escapeHtml(t("processes.stopTitle", { name: entry.name }))}" aria-label="${escapeHtml(t("processes.stopTitle", { name: entry.name }))}">${ICONS.stop}</button>`
                    : ""
                }</span>
              </div>`;
            })
            .join("");

    outputEl.hidden = !open || !selected;
    if (outputEl.hidden) return;
    const stick = outputEl.scrollTop + outputEl.clientHeight >= outputEl.scrollHeight - 20;
    outputEl.innerHTML =
      output.length === 0
        ? `<span class="pa-line-stdout">${t("processes.emptyOutputSelected")}</span>`
        : output
            .map((line) => `<span class="pa-line-${line.type}">${escapeHtml(line.text)}</span>`)
            .join("\n");
    if (stick) outputEl.scrollTop = outputEl.scrollHeight;
  };

  const refresh = async () => {
    if (disposed) return;
    try {
      list = await api.services.processes.list();
      if (selected) output = await api.services.processes.output(selected, 200);
    } catch {
      list = [];
      output = [];
    }
    if (!disposed) paint();
  };

  const start = async () => {
    if (busy) return;
    const name = root.querySelector('[data-field="name"]')?.value.trim() || "process";
    const command = root.querySelector('[data-field="command"]')?.value.trim();
    if (!command) {
      root.querySelector('[data-field="command"]')?.focus();
      return;
    }
    busy = true;
    try {
      const state = await api.services.workspace.state();
      const result = await api.services.processes.start(name, command, state.cwd);
      if (!result.ok) throw new Error(result.error ?? "Could not start process");
      formOpen = false;
      open = true;
      selected = result.id ?? "";
      root.querySelector('[data-field="command"]').value = "";
      await refresh();
    } catch (cause) {
      api.ui.toast(cause instanceof Error ? cause.message : String(cause), "error");
    } finally {
      busy = false;
    }
  };

  const stop = async (id) => {
    try {
      const result = await api.services.processes.kill(id);
      if (!result.ok) throw new Error(result.error ?? "Could not stop process");
      await refresh();
    } catch (cause) {
      api.ui.toast(cause instanceof Error ? cause.message : String(cause), "error");
    }
  };

  toggleEl.addEventListener("click", () => {
    if (list.length === 0) formOpen = true;
    else open = !open;
    paint();
  });
  root.querySelector('[data-action="toggle-form"]').addEventListener("click", () => {
    formOpen = !formOpen;
    open = true;
    paint();
    if (formOpen) root.querySelector('[data-field="command"]')?.focus();
  });
  root.querySelector('[data-action="refresh"]').addEventListener("click", () => void refresh());
  root.querySelector('[data-action="start"]').addEventListener("click", () => void start());
  root.querySelector('[data-action="clear"]').addEventListener("click", async () => {
    try {
      await api.services.processes.clear();
      await refresh();
    } catch (cause) {
      api.ui.toast(cause instanceof Error ? cause.message : String(cause), "error");
    }
  });
  rowsEl.addEventListener("click", (event) => {
    const stopButton = event.target.closest("[data-stop]");
    if (stopButton) {
      event.stopPropagation();
      void stop(stopButton.dataset.stop);
      return;
    }
    const row = event.target.closest("[data-process]");
    if (!row) return;
    selected = row.dataset.process;
    open = true;
    void refresh();
  });
  formEl.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      formOpen = false;
      paint();
      return;
    }
    if (event.key === "Enter") void start();
  });
  const focus = async () => {
    open = true;
    await refresh();
    if (list.length === 0) formOpen = true;
    paint();
  };
  const onFocus = () => void focus();
  window.addEventListener("workbench:processes-focus", onFocus);
  const offAgent = api.events.on("agent", () => void refresh());

  paint();
  // Command output is the thing people copy out of this panel, and it is not
  // focusable, so Cmd+A used to select the whole window.
  const stopSelectAll = selectPanelContent(root, [".pa-output", ".pa-body"]);

  void refresh();
  const timer = setInterval(() => {
    if (disposed || !root.isConnected) return;
    if (document.visibilityState !== "visible") return;
    void refresh();
  }, 1200);

  return () => {
    disposed = true;
    clearInterval(timer);
    offAgent();
    stopSelectAll();
    window.removeEventListener("workbench:processes-focus", onFocus);
  };
}
