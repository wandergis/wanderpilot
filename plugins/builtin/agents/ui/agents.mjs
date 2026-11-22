const ICONS = {
  caret:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m7.5 4.5 5 5.5-5 5.5"/></svg>',
  agent:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="4" y="6.5" width="12" height="9" rx="2"/><path d="M10 3.4v3.1M7 10.5h.01M13 10.5h.01M7.5 13.2h5"/></svg>',
  open:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M7.5 5 12.5 10l-5 5"/></svg>',
};

const STYLE = `
[data-pw-ui="agents"] { width:min(880px,100%); margin:0 auto 6px; border:1px solid var(--color-border);
  border-radius:10px; background:color-mix(in srgb, var(--color-panel) 96%, transparent); overflow:hidden; }
[data-pw-ui="agents"][hidden] { display:none !important; }
[data-pw-ui="agents"] [hidden] { display:none !important; }
[data-pw-ui="agents"] .ag-head { display:flex; align-items:center; gap:6px; padding:5px 8px 5px 10px; }
[data-pw-ui="agents"] .ag-toggle { display:flex; align-items:center; gap:7px; flex:1; min-width:0; padding:0;
  border:0; background:transparent; color:var(--color-text-muted); font:11.5px var(--font-ui); text-align:left; cursor:pointer; }
[data-pw-ui="agents"] .ag-toggle:hover { color:var(--color-text); }
[data-pw-ui="agents"] .ag-caret { display:flex; color:var(--color-text-dim); transition:transform .15s ease; }
[data-pw-ui="agents"].open .ag-caret { transform:rotate(90deg); }
[data-pw-ui="agents"] .ag-icon { display:flex; color:var(--color-text-dim); }
[data-pw-ui="agents"] .ag-title { font-weight:600; color:var(--color-text); white-space:nowrap; }
[data-pw-ui="agents"] .ag-live { width:5px; height:5px; border-radius:50%; background:var(--color-success);
  box-shadow:0 0 0 3px color-mix(in srgb, var(--color-success) 16%, transparent); }
[data-pw-ui="agents"] .ag-summary { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
  font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="agents"] .ag-body { border-top:1px solid var(--color-border); max-height:220px; overflow:auto; }
[data-pw-ui="agents"] .ag-row { width:100%; display:grid; grid-template-columns:8px minmax(0,1fr) auto 14px;
  gap:9px; align-items:center; padding:6px 10px; border:0; background:transparent; text-align:left; cursor:pointer; }
[data-pw-ui="agents"] .ag-row + .ag-row { border-top:1px solid color-mix(in srgb, var(--color-border) 58%, transparent); }
[data-pw-ui="agents"] .ag-row:hover { background:var(--color-selection); }
[data-pw-ui="agents"] .ag-dot { width:6px; height:6px; border-radius:50%; background:var(--color-text-dim); }
[data-pw-ui="agents"] .ag-dot.running { background:var(--color-accent); animation:ag-pulse 1.4s ease-in-out infinite; }
[data-pw-ui="agents"] .ag-dot.completed { background:var(--color-success); }
[data-pw-ui="agents"] .ag-dot.failed, [data-pw-ui="agents"] .ag-dot.stopped { background:var(--color-danger); }
@keyframes ag-pulse { 50% { opacity:.35; } }
[data-pw-ui="agents"] .ag-copy { display:block; min-width:0; }
[data-pw-ui="agents"] .ag-name { display:block; font:600 11px var(--font-ui); color:var(--color-text);
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="agents"] .ag-sub { display:block; font:10.5px/1.5 var(--font-mono); color:var(--color-text-dim);
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="agents"] .ag-meta { display:flex; align-items:center; gap:7px; font:10.5px var(--font-mono);
  color:var(--color-text-dim); white-space:nowrap; }
[data-pw-ui="agents"] .ag-open { display:flex; color:var(--color-text-dim); opacity:0; transition:opacity .12s ease; }
[data-pw-ui="agents"] .ag-row:hover .ag-open { opacity:1; }
`;

const TERMINAL = new Set(["completed", "failed", "stopped"]);

const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const compactTokens = (tokens) => {
  if (!Number.isFinite(tokens) || tokens <= 0) return "";
  if (tokens < 1000) return `${tokens} tok`;
  if (tokens < 1_000_000) return `${(tokens / 1000).toFixed(1)}k tok`;
  return `${(tokens / 1_000_000).toFixed(1)}m tok`;
};

function elapsed(run, now) {
  const ms = run.durationMs ?? (run.status === "running" ? now - run.startedAt : 0);
  if (!Number.isFinite(ms) || ms <= 0) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  return `${minutes}m ${Math.round((ms % 60_000) / 1000)}s`;
}

const statusRank = (run) => (run.status === "running" ? 0 : 1);

export function mount(root, api) {
  const t = api.i18n.t;
  const toolsLabel = (count) => t(count === 1 ? "agents.toolOne" : "agents.tools", { count });
  let runs = [];
  let open = false;
  let disposed = false;
  let timer;

  root.dataset.pwUi = "agents";
  root.hidden = true;
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="ag-head">
      <button class="ag-toggle" type="button" data-action="toggle" aria-expanded="false">
        <span class="ag-caret">${ICONS.caret}</span>
        <span class="ag-icon">${ICONS.agent}</span>
        <span class="ag-title">${escapeHtml(t("agents.title"))}</span>
        <span class="ag-live" hidden></span>
        <span class="ag-summary" data-role="summary"></span>
      </button>
    </div>
    <div class="ag-body" data-role="body" hidden></div>
  `;

  const shell = root;
  const body = root.querySelector('[data-role="body"]');
  const summary = root.querySelector('[data-role="summary"]');
  const live = root.querySelector(".ag-live");
  const toggle = root.querySelector('[data-action="toggle"]');

  const setOpen = (next) => {
    open = next;
    shell.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", String(open));
    body.hidden = !open;
  };
  toggle.addEventListener("click", () => setOpen(!open));

  /** Opens the child conversation in the host's read-only transcript drawer. */
  const inspect = async (run) => {
    try {
      const items = await api.services.agent.subagentChat(run.id);
      if (!items || items.length === 0) {
        api.ui.toast(t("agents.traceUnavailable"), "warning");
        return;
      }
      if (run.error) {
        items.push({
          kind: "notice",
          id: `subagent-error-${run.id}`,
          text: run.error,
          tone: "error",
          timestamp: Date.now(),
        });
      }
      const subtitle = [
        run.type,
        run.model,
        elapsed(run, Date.now()),
        compactTokens(run.tokens),
        run.toolUses ? toolsLabel(run.toolUses) : "",
      ]
        .filter(Boolean)
        .join(" · ");
      api.ui.openTranscript({
        title: run.description || run.type,
        subtitle,
        items,
        subagentId: run.id,
      });
    } catch (error) {
      console.error("[agents] transcript failed", error);
      api.ui.toast(t("agents.traceUnavailable"), "warning");
    }
  };

  const paint = () => {
    const now = Date.now();
    const ordered = [...runs].sort((a, b) => statusRank(a) - statusRank(b) || a.startedAt - b.startedAt);
    const running = ordered.filter((run) => run.status === "running").length;
    const finished = ordered.length - running;
    live.hidden = running === 0;
    summary.textContent = running
      ? t("agents.summary", { running, finished })
      : t("agents.doneCount", { count: finished });

    body.replaceChildren();
    for (const run of ordered) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "ag-row";
      row.dataset.id = run.id;
      row.setAttribute("title", run.description || run.type);
      row.innerHTML = `
        <span class="ag-dot ${escapeHtml(run.status)}"></span>
        <span class="ag-copy">
          <span class="ag-name"></span>
          <span class="ag-sub"></span>
        </span>
        <span class="ag-meta">
          <span class="ag-elapsed" data-id="${escapeHtml(run.id)}"></span>
          <span class="ag-tokens"></span>
          <span class="ag-tools"></span>
        </span>
        <span class="ag-open">${ICONS.open}</span>
      `;
      row.querySelector(".ag-name").textContent = run.description || run.type;
      const sub = [run.type];
      if (run.depth && run.depth > 1) sub.push(t("agents.depth", { depth: run.depth }));
      if (run.model) sub.push(run.model);
      row.querySelector(".ag-sub").textContent = sub.join(" · ");
      row.querySelector(".ag-elapsed").textContent = elapsed(run, now);
      row.querySelector(".ag-tokens").textContent = compactTokens(run.tokens);
      row.querySelector(".ag-tools").textContent = run.toolUses
        ? toolsLabel(run.toolUses)
        : "";
      row.addEventListener("click", () => void inspect(run));
      body.append(row);
    }
  };

  const setRuns = (next) => {
    if (!Array.isArray(next)) return;
    if (JSON.stringify(next) === JSON.stringify(runs)) return;
    runs = next;
    root.hidden = runs.length === 0;
    paint();
  };

  const tick = () => {
    if (disposed) return;
    const now = Date.now();
    for (const node of root.querySelectorAll(".ag-elapsed")) {
      const run = runs.find((entry) => entry.id === node.dataset.id);
      if (run) node.textContent = elapsed(run, now);
    }
  };

  const refresh = async () => {
    try {
      setRuns(await api.services.agent.subagents());
    } catch (error) {
      console.error("[agents] fleet refresh failed", error);
    }
  };

  const onStatus = (state) => {
    if (state && Array.isArray(state.subagents)) setRuns(state.subagents);
  };

  const onFocus = () => {
    setOpen(true);
    root.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  paint();
  void refresh();
  timer = setInterval(tick, 1000);
  const off = [
    api.events.on("status", onStatus),
    api.events.on("agent", () => void refresh()),
    api.i18n.onChange(() => {
      root.querySelector(".ag-title").textContent = t("agents.title");
      paint();
    }),
  ];
  window.addEventListener("workbench:agents-focus", onFocus);

  return () => {
    disposed = true;
    clearInterval(timer);
    for (const stop of off) stop();
    window.removeEventListener("workbench:agents-focus", onFocus);
    root.replaceChildren();
  };
}
