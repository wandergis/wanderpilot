const ICONS = {
  caret:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m7.5 4.5 5 5.5-5 5.5"/></svg>',
  refresh:
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
  play: '<svg viewBox="0 0 20 20" width="11" height="11" fill="currentColor"><path d="M6.5 4.2v11.6l9-5.8z"/></svg>',
  wrench:
    '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0 5 5l-9.4 9.4a2.12 2.12 0 0 1-3-3z"/><path d="M14.7 6.3 12 3.6"/></svg>',
};

const STYLE = `
[data-pw-ui="scripts"] { width:min(880px,100%); margin:0 auto 6px; border:1px solid var(--color-border);
  border-radius:12px; background:color-mix(in srgb, var(--color-panel) 94%, transparent); overflow:hidden; }
[data-pw-ui="scripts"] [hidden] { display:none !important; }
[data-pw-ui="scripts"] .sc-head { display:flex; align-items:center; gap:6px; padding:6px 10px 6px 13px; }
[data-pw-ui="scripts"] .sc-toggle { display:flex; align-items:center; gap:7px; flex:1; min-width:0; padding:0;
  border:0; outline:none; background:transparent; color:var(--color-text-muted); font:11.5px var(--font-ui); text-align:left; cursor:pointer; }
[data-pw-ui="scripts"] .sc-toggle:hover { color:var(--color-text); }
[data-pw-ui="scripts"] .sc-caret { display:flex; color:var(--color-text-dim); transition:transform .15s ease; }
[data-pw-ui="scripts"].open .sc-caret { transform:rotate(90deg); }
[data-pw-ui="scripts"] .sc-title { font-weight:600; color:var(--color-text); white-space:nowrap; }
[data-pw-ui="scripts"] .sc-summary { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
  font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="scripts"] .sc-icon-btn { display:grid; place-items:center; width:var(--panel-control-size); height:var(--panel-control-size); border:1px solid transparent;
  border-radius:5px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
[data-pw-ui="scripts"] .sc-icon-btn:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="scripts"] .sc-body { border-top:1px solid var(--color-border); max-height:214px; overflow:auto; padding:2px 0 4px; }
[data-pw-ui="scripts"] .sc-group + .sc-group { border-top:1px solid var(--color-border); }
[data-pw-ui="scripts"] .sc-group-head { display:flex; align-items:center; gap:6px; padding:6px 12px 4px; min-width:0; }
[data-pw-ui="scripts"] .sc-group-icon { display:flex; flex:none; color:var(--color-text-dim); }
[data-pw-ui="scripts"] .sc-group-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
  font:600 10.5px var(--font-mono); color:var(--color-text-muted); }
[data-pw-ui="scripts"] .sc-group-count { flex:none; font:9px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="scripts"] .sc-row { display:grid; grid-template-columns:22px minmax(0,1fr) auto; align-items:center; gap:8px;
  padding:3px 12px 3px 13px; }
[data-pw-ui="scripts"] .sc-row:hover { background:var(--color-selection); }
[data-pw-ui="scripts"] .sc-run { display:grid; place-items:center; width:19px; height:19px; padding:0; border:1px solid transparent;
  border-radius:4px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
[data-pw-ui="scripts"] .sc-row:hover .sc-run, [data-pw-ui="scripts"] .sc-run:focus-visible { border-color:var(--color-border);
  color:var(--color-accent); }
[data-pw-ui="scripts"] .sc-run[disabled] { color:var(--color-text-dim); border-color:transparent; cursor:default; }
[data-pw-ui="scripts"] .sc-text { min-width:0; }
[data-pw-ui="scripts"] .sc-name { display:block; font:11px var(--font-ui); color:var(--color-text);
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="scripts"] .sc-cmd { display:block; font:10.5px/1.5 var(--font-mono); color:var(--color-text-dim);
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="scripts"] .sc-state { font:9px var(--font-mono); letter-spacing:.04em; text-transform:uppercase;
  color:var(--color-success); }
[data-pw-ui="scripts"] .sc-empty { padding:10px 13px; font-size:11px; line-height:1.6; color:var(--color-text-dim); }
`;

const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const LIVE = new Set(["running", "terminating", "terminate_timeout"]);

export function mount(root, api) {
  const t = api.i18n.t;
  let packages = [];
  let processes = [];
  let open = false;
  let busy = false;
  let disposed = false;

  root.dataset.pwUi = "scripts";
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="sc-head">
      <button class="sc-toggle" type="button" data-action="toggle" aria-expanded="false">
        <span class="sc-caret">${ICONS.caret}</span>
        <span class="sc-title">${t("scripts.title")}</span>
        <span class="sc-summary" data-role="summary"></span>
      </button>
      <button class="sc-icon-btn" type="button" data-action="refresh" title="${t("scripts.refresh")}" aria-label="${t("scripts.refresh")}">${ICONS.refresh}</button>
    </div>
    <div class="sc-body" data-role="body" hidden></div>
  `;

  const toggleEl = root.querySelector('[data-action="toggle"]');
  const titleEl = root.querySelector(".sc-title");
  const summaryEl = root.querySelector('[data-role="summary"]');
  const bodyEl = root.querySelector('[data-role="body"]');

  const commandFor = (pkg, script) => `${pkg.manager} run ${script.name}`;
  const isRunning = (pkg, script) => {
    const command = commandFor(pkg, script);
    return processes.some(
      (entry) => LIVE.has(entry.status) && entry.command === command && entry.cwd === pkg.dir,
    );
  };

  const paint = () => {
    const total = packages.reduce((sum, pkg) => sum + pkg.scripts.length, 0);
    root.hidden = packages.length === 0;
    if (!root.hidden) {
      titleEl.textContent = `${t("scripts.title")} (${total})`;
      summaryEl.textContent = t(
        packages.length === 1 ? "scripts.packages.one" : "scripts.packages.other",
        { count: packages.length },
      );
    }
    toggleEl.setAttribute("aria-expanded", String(open));
    root.classList.toggle("open", open);
    bodyEl.hidden = !open;
    if (!open) return;
    bodyEl.innerHTML = packages
      .map(
        (pkg) => `<section class="sc-group" data-dir="${escapeHtml(pkg.dir)}">
          <div class="sc-group-head">
            <span class="sc-group-icon" title="${escapeHtml(pkg.name)}">${ICONS.wrench}</span>
            <span class="sc-group-name" title="${escapeHtml(pkg.dir)}">${escapeHtml(pkg.relativeDir || "package.json")}</span>
            <span class="sc-group-count">${pkg.scripts.length}</span>
          </div>
          ${pkg.scripts
            .map((script) => {
              const running = isRunning(pkg, script);
              return `<div class="sc-row" data-dir="${escapeHtml(pkg.dir)}" data-script="${escapeHtml(script.name)}">
                <button class="sc-run" type="button" data-run ${running ? "disabled" : ""}
                  title="${escapeHtml(t("scripts.run", { name: script.name }))}"
                  aria-label="${escapeHtml(t("scripts.run", { name: script.name }))}">${ICONS.play}</button>
                <span class="sc-text">
                  <span class="sc-name">${escapeHtml(script.name)}</span>
                  <span class="sc-cmd" title="${escapeHtml(script.command)}">${escapeHtml(commandFor(pkg, script))}</span>
                </span>
                <span class="sc-state"${running ? "" : " hidden"}>${t("scripts.running")}</span>
              </div>`;
            })
            .join("")}
        </section>`,
      )
      .join("");
  };

  const load = async () => {
    if (disposed) return;
    const [nextPackages, nextProcesses] = await Promise.all([
      api.services.scripts.list().catch(() => []),
      api.services.processes.list().catch(() => []),
    ]);
    if (disposed) return;
    packages = Array.isArray(nextPackages) ? nextPackages : [];
    processes = Array.isArray(nextProcesses) ? nextProcesses : [];
    paint();
  };

  const run = async (dir, name) => {
    if (busy) return;
    const pkg = packages.find((entry) => entry.dir === dir);
    const script = pkg?.scripts.find((entry) => entry.name === name);
    if (!pkg || !script) return;
    busy = true;
    try {
      const label = pkg.relativeDir
        ? `${pkg.relativeDir.split("/").pop()}:${script.name}`
        : script.name;
      const result = await api.services.processes.start(label, commandFor(pkg, script), pkg.dir);
      if (!result.ok) throw new Error(result.error ?? t("scripts.startFailed", { name }));
      window.dispatchEvent(new CustomEvent("workbench:processes-focus"));
      await load();
    } catch (cause) {
      api.ui.toast(cause instanceof Error ? cause.message : String(cause), "error");
    } finally {
      busy = false;
    }
  };

  toggleEl.addEventListener("click", () => {
    open = !open;
    paint();
    if (open) void load();
  });
  root.querySelector('[data-action="refresh"]').addEventListener("click", () => void load());
  bodyEl.addEventListener("click", (event) => {
    const button = event.target.closest("[data-run]");
    if (!button || button.disabled) return;
    const row = button.closest("[data-script]");
    if (!row) return;
    void run(row.dataset.dir, row.dataset.script);
  });

  const focus = async () => {
    open = true;
    await load();
  };
  const onFocus = () => void focus();
  window.addEventListener("workbench:scripts-focus", onFocus);
  const offWorkspace = api.events.on("workspace", () => void load());
  const offAgent = api.events.on("agent", () => {
    if (open) void load();
  });

  paint();
  void load();
  const timer = setInterval(() => {
    if (disposed || !root.isConnected || !open) return;
    if (document.visibilityState !== "visible") return;
    void load();
  }, 4000);

  return () => {
    disposed = true;
    clearInterval(timer);
    offWorkspace();
    offAgent();
    window.removeEventListener("workbench:scripts-focus", onFocus);
  };
}
