import { fileIcon, mountFileIconSprite } from "../../shared/file-icons.mjs";
import { EN, ZH_CN } from "./locales.mjs";

const ICONS = {
  search:
    '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8.6" cy="8.6" r="4.8"/><path d="m12.2 12.2 3.3 3.3"/></svg>',
  session:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M4 5.5h12v8H8.5L5 16.4V5.5Z"/></svg>',
  enter:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 5v6h10M11 8l3 3-3 3"/></svg>',
};

const STYLE = `
[data-pw-ui="search"] { width:640px; display:flex; flex-direction:column; max-height:560px; }
[data-pw-ui="search"] .s-input-row { display:flex; align-items:center; gap:9px; padding:2px 4px 11px; border-bottom:1px solid var(--color-border); }
[data-pw-ui="search"] .s-input-row:focus-within { border-bottom-color:var(--color-accent); }
[data-pw-ui="search"] .s-input-row svg { color:var(--color-text-dim); flex:none; }
[data-pw-ui="search"] input { flex:1; border:0; outline:none; background:transparent; color:var(--color-text); font:14px var(--font-ui); padding:5px 0; }
[data-pw-ui="search"] input::placeholder { color:var(--color-text-dim); }
[data-pw-ui="search"] .s-kbd { font:10px var(--font-mono); color:var(--color-text-dim); border:1px solid var(--color-border); border-radius:4px; padding:2px 5px; }
[data-pw-ui="search"] .s-list { overflow:auto; padding:5px 0; max-height:420px; min-height:120px; }
[data-pw-ui="search"] .s-group { font:600 10.5px var(--font-ui); letter-spacing:.1em; text-transform:uppercase; color:var(--color-text-dim); padding:9px 10px 4px; display:flex; align-items:center; gap:7px; }
[data-pw-ui="search"] .s-count { font:10px var(--font-mono); opacity:.65; letter-spacing:0; text-transform:none; }
[data-pw-ui="search"] .s-row { display:flex; align-items:flex-start; gap:10px; padding:8px 10px; border-radius:7px; cursor:pointer; border:1px solid transparent; }
[data-pw-ui="search"] .s-row:hover { background:var(--color-selection); }
[data-pw-ui="search"] .s-row.selected { background:var(--color-panel-raised); border-color:var(--color-border-strong); }
[data-pw-ui="search"] .s-kind { margin-top:1px; color:var(--color-text-dim); flex:none; }
[data-pw-ui="search"] .s-row.selected .s-kind { color:var(--color-accent); }
[data-pw-ui="search"] .s-main { flex:1; min-width:0; }
[data-pw-ui="search"] .s-title { font:600 12px var(--font-mono); color:var(--color-text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="search"] .s-detail { font:11px/1.5 var(--font-ui); color:var(--color-text-muted); margin-top:3px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="search"] .s-detail mark { background:color-mix(in srgb, var(--color-accent) 24%, transparent); color:var(--color-text); border-radius:2px; padding:0 1px; }
[data-pw-ui="search"] .s-meta { flex:none; display:flex; align-items:center; gap:6px; font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="search"] .s-where { max-width:130px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--color-text-muted); }
[data-pw-ui="search"] .s-enter { opacity:0; color:var(--color-accent); }
[data-pw-ui="search"] .s-row.selected .s-enter { opacity:1; }
[data-pw-ui="search"] .s-empty { padding:34px 16px; text-align:center; color:var(--color-text-dim); font-size:12px; line-height:1.8; }
[data-pw-ui="search"] .s-empty strong { display:block; color:var(--color-text-muted); font:600 12px var(--font-ui); margin-bottom:2px; }
[data-pw-ui="search"] .s-foot { display:flex; align-items:center; gap:12px; padding:9px 6px 1px; border-top:1px solid var(--color-border); font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="search"] .s-status { margin-left:auto; }
`;

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function baseName(path) {
  const parts = String(path ?? "").split("/").filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : String(path ?? "");
}

function highlight(text, query) {
  if (!query) return escapeHtml(text);
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) return escapeHtml(text);
  return `${escapeHtml(text.slice(0, index))}<mark>${escapeHtml(
    text.slice(index, index + query.length),
  )}</mark>${escapeHtml(text.slice(index + query.length))}`;
}

export function mount(root, api) {
  root.dataset.pwUi = "search";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="s-input-row">${ICONS.search}<input data-role="q" placeholder="${t("search.placeholder")}" spellcheck="false" autocomplete="off" /><span class="s-kbd">esc</span></div>
    <div class="s-list" data-role="list"></div>
    <div class="s-foot"><span>${t("search.navigate")}</span><span>${t("search.open")}</span><span class="s-status" data-role="status"></span></div>
  `;
  mountFileIconSprite(root);
  const input = root.querySelector('[data-role="q"]');
  const list = root.querySelector('[data-role="list"]');
  const status = root.querySelector('[data-role="status"]');
  let results = { sessions: [], files: [] };
  let rows = [];
  let selected = 0;
  let request = 0;
  let timer;

  const render = () => {
    const query = input.value.trim();
    rows = [
      ...results.sessions.map((hit) => ({ ...hit, group: t("search.group.sessions") })),
      ...results.files.map((hit) => ({ ...hit, group: t("search.group.files") })),
    ];
    selected = Math.max(0, Math.min(selected, rows.length - 1));
    list.innerHTML = "";
    if (!query) {
      status.textContent = "";
      list.innerHTML = `<div class="s-empty"><strong>${t("search.idleTitle")}</strong>${t("search.idleNote")}</div>`;
      return;
    }
    status.textContent = t(
      rows.length === 1 ? "search.results.one" : "search.results.other",
      { count: rows.length },
    );
    if (rows.length === 0) {
      list.innerHTML = `<div class="s-empty"><strong>${t("search.noMatchTitle")}</strong>${t("search.noMatchNote", { query: escapeHtml(query) })}</div>`;
      return;
    }
    let currentGroup = "";
    rows.forEach((hit, index) => {
      if (hit.group !== currentGroup) {
        currentGroup = hit.group;
        const head = document.createElement("div");
        head.className = "s-group";
        const count =
          currentGroup === t("search.group.sessions")
            ? results.sessions.length
            : results.files.length;
        head.innerHTML = `${escapeHtml(currentGroup)} <span class="s-count">${count}</span>`;
        list.appendChild(head);
      }
      const row = document.createElement("div");
      row.className = `s-row${index === selected ? " selected" : ""}`;
      row.innerHTML = `
        <span class="s-kind">${hit.kind === "session" ? ICONS.session : fileIcon(hit.path ?? hit.title, 13)}</span>
        <div class="s-main">
          <div class="s-title">${highlight(hit.title, query)}</div>
          ${hit.detail ? `<div class="s-detail">${highlight(hit.detail, query)}</div>` : ""}
        </div>
        <span class="s-meta">${hit.cwd ? `<span class="s-where">${escapeHtml(baseName(hit.cwd))}</span>` : ""}${hit.line ? `<span>L${hit.line}</span>` : ""}<span class="s-enter">${ICONS.enter}</span></span>
      `;
      row.addEventListener("mouseenter", () => {
        selected = index;
        list.querySelectorAll(".s-row").forEach((el, i) => el.classList.toggle("selected", i === index));
      });
      row.addEventListener("click", () => open(hit));
      list.appendChild(row);
    });
  };

  const open = async (hit) => {
    try {
      if (hit.kind === "session") {
        if (hit.cwd) await api.services.workspace.openSession(hit.cwd, hit.id);
        else await api.services.sessions.select(hit.id);
        api.ui.closeOverlay();
        api.ui.toast(
          hit.cwd
            ? t("search.openedIn", { title: hit.title, workspace: baseName(hit.cwd) })
            : t("search.opened", { title: hit.title }),
          "success",
        );
      } else if (hit.path) {
        await api.services.files.open(hit.path, hit.line);
        api.ui.closeOverlay();
      }
    } catch (error) {
      api.ui.toast(String(error?.message ?? error), "error");
    }
  };

  const runSearch = async () => {
    const query = input.value.trim();
    const id = ++request;
    if (query.length < 2) {
      results = { sessions: [], files: [] };
      render();
      return;
    }
    status.textContent = t("search.searching");
    try {
      const next = await api.services.search.query(query);
      if (id !== request) return;
      results = next ?? { sessions: [], files: [] };
      selected = 0;
      render();
    } catch (error) {
      if (id !== request) return;
      results = { sessions: [], files: [] };
      list.innerHTML = `<div class="s-empty"><strong>${t("search.failedTitle")}</strong>${escapeHtml(
        String(error?.message ?? error),
      )}</div>`;
      status.textContent = "";
    }
  };

  input.addEventListener("input", () => {
    window.clearTimeout(timer);
    request += 1;
    results = { sessions: [], files: [] };
    rows = [];
    status.textContent = t("search.searching");
    list.innerHTML = `<div class="s-empty">${t("search.searching")}</div>`;
    timer = window.setTimeout(runSearch, 140);
  });

  input.addEventListener("keydown", async (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      selected = Math.min(selected + 1, rows.length - 1);
      render();
      list.querySelector(".s-row.selected")?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      selected = Math.max(selected - 1, 0);
      render();
      list.querySelector(".s-row.selected")?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (rows[selected]) await open(rows[selected]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      api.ui.closeOverlay();
    }
  });

  render();
  setTimeout(() => input.focus(), 0);
  const offLocale = api.i18n.onChange(() => {
    input.placeholder = t("search.placeholder");
    const [navigate, open] = root.querySelectorAll(".s-foot > span");
    if (navigate) navigate.textContent = t("search.navigate");
    if (open) open.textContent = t("search.open");
    render();
  });
  return () => offLocale();
}
