const ICONS = {
  search:
    '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8.6" cy="8.6" r="4.8"/><path d="m12.2 12.2 3.3 3.3"/></svg>',
};

const STYLE = `
[data-pw-ui="session-switcher"] { width:600px; display:flex; flex-direction:column; max-height:472px; }
[data-pw-ui="session-switcher"] .ss-input-row { display:flex; align-items:center; gap:9px; padding:1px 4px 11px; border-bottom:1px solid var(--color-border); }
[data-pw-ui="session-switcher"] .ss-input-row:focus-within { border-bottom-color:var(--color-accent); }
[data-pw-ui="session-switcher"] .ss-input-row svg { color:var(--color-text-dim); flex:none; }
[data-pw-ui="session-switcher"] input { flex:1; min-width:0; border:0; outline:none; background:transparent; color:var(--color-text); font:14px var(--font-ui); padding:5px 0; }
[data-pw-ui="session-switcher"] input::placeholder { color:var(--color-text-dim); }
[data-pw-ui="session-switcher"] .ss-kbd { flex:none; font:10px var(--font-mono); color:var(--color-text-dim); border:1px solid var(--color-border); border-radius:4px; padding:2px 5px; }
[data-pw-ui="session-switcher"] .ss-list { overflow:auto; padding:6px 0; max-height:368px; }
[data-pw-ui="session-switcher"] .ss-group { padding:9px 10px 3px; font:var(--sidebar-weight-group) var(--sidebar-text-group) var(--font-ui); color:var(--color-text); }
[data-pw-ui="session-switcher"] .ss-row { width:100%; display:grid; grid-template-columns:8px minmax(0,1fr) auto; gap:10px; align-items:center;
  padding:7px 10px; border:1px solid transparent; border-radius:7px; background:transparent; text-align:left; cursor:pointer; font:inherit; }
[data-pw-ui="session-switcher"] .ss-row:hover { background:var(--color-selection); }
[data-pw-ui="session-switcher"] .ss-row.selected { background:var(--color-panel-raised); border-color:var(--color-border-strong); }
[data-pw-ui="session-switcher"] .ss-dot { width:6px; height:6px; border-radius:50%; background:transparent; }
[data-pw-ui="session-switcher"] .ss-dot.running { background:var(--color-accent); animation:ss-pulse 1.4s ease-in-out infinite; }
[data-pw-ui="session-switcher"] .ss-dot.done { background:var(--color-success); }
[data-pw-ui="session-switcher"] .ss-dot.error { background:var(--color-danger); }
@keyframes ss-pulse { 0%,100% { opacity:.35 } 50% { opacity:1 } }
[data-pw-ui="session-switcher"] .ss-copy { min-width:0; display:flex; flex-direction:column; gap:2px; }
[data-pw-ui="session-switcher"] .ss-name { font:var(--sidebar-weight-body) var(--sidebar-text-body) var(--font-ui); color:var(--color-text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
[data-pw-ui="session-switcher"] .ss-sub { font:var(--sidebar-weight-meta) var(--sidebar-text-meta) var(--font-mono); color:var(--color-text-dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
[data-pw-ui="session-switcher"] .ss-meta { display:flex; align-items:center; gap:7px; font:var(--sidebar-weight-meta) var(--sidebar-text-meta) var(--font-mono); color:var(--color-text-dim); white-space:nowrap; }
[data-pw-ui="session-switcher"] .ss-current { padding:1px 6px; border:1px solid var(--color-border); border-radius:999px; font:var(--sidebar-weight-meta) var(--sidebar-text-meta) var(--font-ui); color:var(--color-text-muted); }
[data-pw-ui="session-switcher"] .ss-project { max-width:150px; overflow:hidden; text-overflow:ellipsis; }
[data-pw-ui="session-switcher"] .ss-empty { padding:34px 16px; text-align:center; color:var(--color-text-dim); font-size:var(--sidebar-text-body); }
[data-pw-ui="session-switcher"] .ss-foot { display:flex; align-items:center; gap:12px; padding:9px 6px 1px; border-top:1px solid var(--color-border); font:var(--sidebar-weight-meta) var(--sidebar-text-meta) var(--font-mono); color:var(--color-text-dim); }
`;

/** Direct hits win; otherwise require the query characters in order. */
function score(haystack, query) {
  if (!query) return 1;
  const direct = haystack.lastIndexOf(query);
  if (direct >= 0) return 1000 + query.length * 4 - direct;
  let cursor = 0;
  let hits = 0;
  for (const char of haystack) {
    if (char === query[cursor]) {
      cursor += 1;
      hits += 1;
      if (cursor === query.length) break;
    }
  }
  return cursor === query.length ? hits : 0;
}

export function mount(root, api) {
  const t = api.i18n.t;
  let entries = [];
  let filtered = [];
  let selected = 0;
  let loading = true;

  root.dataset.pwUi = "session-switcher";
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="ss-input-row">${ICONS.search}<input data-role="query" placeholder="${t(
      "sessions.switcher.placeholder",
    )}" spellcheck="false" autocomplete="off" /><span class="ss-kbd">esc</span></div>
    <div class="ss-list" data-role="list" role="listbox"></div>
    <div class="ss-foot"><span>${t("sessions.switcher.navigate")}</span><span>${t(
      "sessions.switcher.open",
    )}</span><span>${t("sessions.switcher.close")}</span></div>
  `;

  const input = root.querySelector('[data-role="query"]');
  const list = root.querySelector('[data-role="list"]');

  const projectOf = (entry) => entry.projectName || entry.projectPath;
  const rank = (entry) =>
    entry.running ? 0 : entry.attention ? 1 : entry.pinned ? 2 : 3;
  const byRecency = (left, right) =>
    new Date(right.modified).getTime() - new Date(left.modified).getTime();

  const open = (entry) => {
    if (!entry) return;
    api.ui.closeOverlay();
    void api.services.workspace
      .openSession(entry.projectPath, entry.id)
      .catch((error) => api.ui.toast(String(error?.message ?? error), "error"));
  };

  const render = () => {
    const query = input.value.trim().toLowerCase();
    const scored = query
      ? entries
          .map((entry) => ({
            entry,
            weight: Math.max(
              score(`${entry.name ?? ""} ${entry.firstMessage}`.toLowerCase(), query),
              score(projectOf(entry).toLowerCase(), query) * 0.5,
            ),
          }))
          .filter((hit) => hit.weight > 0)
          .sort(
            (left, right) =>
              right.weight - left.weight ||
              rank(left.entry) - rank(right.entry) ||
              byRecency(left.entry, right.entry),
          )
          .map((hit) => hit.entry)
      : [...entries].sort((left, right) => rank(left) - rank(right) || byRecency(left, right));
    filtered = scored.slice(0, 80);
    selected = Math.max(0, Math.min(selected, filtered.length - 1));
    list.replaceChildren();

    if (loading) {
      const state = document.createElement("div");
      state.className = "ss-empty";
      state.textContent = t("sessions.switcher.loading");
      list.append(state);
      return;
    }
    if (filtered.length === 0) {
      const state = document.createElement("div");
      state.className = "ss-empty";
      state.textContent = query
        ? t("sessions.switcher.noMatch", { query: input.value.trim() })
        : t("sessions.switcher.empty");
      list.append(state);
      return;
    }

    let group = "";
    filtered.forEach((entry, index) => {
      const nextGroup = query
        ? ""
        : entry.running
          ? t("sessions.switcher.groupRunning")
          : t("sessions.switcher.groupRecent");
      if (nextGroup && nextGroup !== group) {
        group = nextGroup;
        const label = document.createElement("div");
        label.className = "ss-group";
        label.textContent = nextGroup;
        list.append(label);
      }
      const row = document.createElement("button");
      row.type = "button";
      row.className = `ss-row${index === selected ? " selected" : ""}`;
      row.dataset.sessionId = entry.id;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(index === selected));

      const dot = document.createElement("span");
      if (entry.running) dot.className = "ss-dot running";
      else if (entry.attention) dot.className = `ss-dot ${entry.attention}`;
      else dot.className = "ss-dot";
      if (entry.attention) {
        dot.title =
          entry.attention === "error"
            ? t("sessions.attentionError")
            : t("sessions.attentionDone");
      }

      const copy = document.createElement("span");
      copy.className = "ss-copy";
      const name = document.createElement("span");
      name.className = "ss-name";
      name.textContent =
        entry.name?.trim() ||
        entry.firstMessage?.trim().replace(/\s+/g, " ") ||
        t("sessions.untitled");
      copy.append(name);
      const firstMessage = entry.firstMessage?.trim().replace(/\s+/g, " ") ?? "";
      const title = name.textContent?.trim() ?? "";
      if (
        entry.name &&
        firstMessage &&
        !firstMessage.startsWith(title) &&
        !title.startsWith(firstMessage)
      ) {
        const sub = document.createElement("span");
        sub.className = "ss-sub";
        sub.textContent = firstMessage;
        copy.append(sub);
      }

      const meta = document.createElement("span");
      meta.className = "ss-meta";
      if (entry.active) {
        const current = document.createElement("span");
        current.className = "ss-current";
        current.textContent = t("sessions.switcher.current");
        meta.append(current);
      }
      const project = document.createElement("span");
      project.className = "ss-project";
      project.textContent = projectOf(entry);
      const age = document.createElement("span");
      age.textContent = api.i18n.formatCompactAge(entry.modified);
      meta.append(project, age);

      row.append(dot, copy, meta);
      row.addEventListener("mouseenter", () => {
        selected = index;
        list.querySelectorAll(".ss-row").forEach((node, cursor) => {
          node.classList.toggle("selected", cursor === index);
          node.setAttribute("aria-selected", String(cursor === index));
        });
      });
      row.addEventListener("click", () => open(entry));
      list.append(row);
    });

    list.querySelector(".ss-row.selected")?.scrollIntoView({ block: "nearest" });
  };

  input.addEventListener("input", () => {
    selected = 0;
    render();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      selected = Math.min(selected + 1, filtered.length - 1);
      render();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      selected = Math.max(selected - 1, 0);
      render();
    } else if (event.key === "Enter") {
      event.preventDefault();
      open(filtered[selected]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      api.ui.closeOverlay();
    }
  });

  input.focus();
  render();

  void (async () => {
    try {
      const projects = await api.services.workspace.projects();
      const rows = await Promise.all(
        projects.slice(0, 16).map(async (project) => {
          const sessions = await api.services.workspace.sessions(project.path).catch(() => []);
          return sessions
            .filter((session) => !session.archived)
            .map((session) => ({
              ...session,
              projectName: project.name,
              projectPath: project.path,
            }));
        }),
      );
      entries = rows.flat();
    } catch (error) {
      api.ui.toast(String(error?.message ?? error), "error");
    } finally {
      loading = false;
      render();
    }
  })();

  const offLocale = api.i18n.onChange(() => {
    input.placeholder = t("sessions.switcher.placeholder");
    const hints = root.querySelectorAll(".ss-foot span");
    const keys = ["sessions.switcher.navigate", "sessions.switcher.open", "sessions.switcher.close"];
    hints.forEach((span, index) => {
      if (keys[index]) span.textContent = t(keys[index]);
    });
    render();
  });

  return () => offLocale();
}
