import { fileIcon, mountFileIconSprite } from "../../shared/file-icons.mjs";
import { EN, ZH_CN } from "./locales.mjs";

const SEARCH =
  '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8.6" cy="8.6" r="4.8"/><path d="m12.2 12.2 3.3 3.3"/></svg>';

const STYLE = `
[data-pw-ui="quick-open"] { width:560px; display:flex; flex-direction:column; max-height:520px; }
[data-pw-ui="quick-open"] .q-input-row { display:flex; align-items:center; gap:9px; padding:2px 4px 11px; border-bottom:1px solid var(--color-border); }
[data-pw-ui="quick-open"] .q-input-row svg { color:var(--color-text-dim); flex:none; }
[data-pw-ui="quick-open"] .q-input-row:focus-within { border-bottom-color:var(--color-accent); }
[data-pw-ui="quick-open"] input { flex:1; border:0; outline:none; background:transparent; color:var(--color-text); font:14px var(--font-ui); padding:5px 0; }
[data-pw-ui="quick-open"] input::placeholder { color:var(--color-text-dim); }
[data-pw-ui="quick-open"] .q-kbd { font:10px var(--font-mono); color:var(--color-text-dim); border:1px solid var(--color-border); border-radius:4px; padding:2px 5px; }
[data-pw-ui="quick-open"] .q-list { overflow:auto; padding:7px 0; max-height:368px; }
[data-pw-ui="quick-open"] .q-row { display:flex; align-items:center; gap:9px; padding:7px 10px; border-radius:6px; cursor:pointer; border:1px solid transparent; }
[data-pw-ui="quick-open"] .q-row svg { color:var(--color-text-dim); flex:none; }
[data-pw-ui="quick-open"] .q-row.selected svg { color:var(--color-text-muted); }
[data-pw-ui="quick-open"] .q-row:hover { background:var(--color-selection); }
[data-pw-ui="quick-open"] .q-row.selected { background:var(--color-panel-raised); border-color:var(--color-border-strong); }
[data-pw-ui="quick-open"] .q-group { padding:9px 10px 3px; font:600 10.5px var(--font-ui); letter-spacing:.13em; text-transform:uppercase; color:var(--color-text-dim); }
[data-pw-ui="quick-open"] .q-name { font:12.5px var(--font-ui); color:var(--color-text); flex:none; }
[data-pw-ui="quick-open"] .q-dir { flex:1; min-width:0; font:10.5px var(--font-mono); color:var(--color-text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:right; }
[data-pw-ui="quick-open"] .q-empty { padding:34px 16px; text-align:center; color:var(--color-text-dim); font-size:12px; }
[data-pw-ui="quick-open"] .q-foot { display:flex; align-items:center; gap:12px; padding:9px 6px 1px; border-top:1px solid var(--color-border); font:10px var(--font-mono); color:var(--color-text-dim); }
`;

function score(path, query) {
  if (!query) return 1;
  const haystack = path.toLowerCase();
  const needle = query.toLowerCase();
  const direct = haystack.lastIndexOf(needle);
  if (direct >= 0) return 1000 + needle.length * 4 - direct - (path.length - needle.length);
  let cursor = 0;
  let hits = 0;
  for (const char of haystack) {
    if (char === needle[cursor]) {
      cursor += 1;
      hits += 1;
      if (cursor === needle.length) break;
    }
  }
  return cursor === needle.length ? hits : 0;
}

export function mount(root, api) {
  root.dataset.pwUi = "quick-open";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="q-input-row">${SEARCH}<input data-role="q" placeholder="${t("files.quickOpen")}" spellcheck="false" autocomplete="off" /><span class="q-kbd">esc</span></div>
    <div class="q-list" data-role="list"></div>
    <div class="q-foot"><span>${t("files.quickOpen.navigate")}</span><span>${t("files.quickOpen.open")}</span><span>${t("files.quickOpen.close")}</span></div>
  `;
  mountFileIconSprite(root);
  const input = root.querySelector('[data-role="q"]');
  const list = root.querySelector('[data-role="list"]');
  let files = [];
  let recents = [];
  let cwd = "";
  let filtered = [];
  let selected = 0;

  const open = (path) => {
    api.ui.closeOverlay();
    void api.ui.openFile(path).catch((error) => api.ui.toast(String(error), "error"));
  };

  const render = () => {
    const query = input.value.trim();
    const recentSet = new Set(recents);
    const source = query
      ? files.map((path) => ({ path, group: "" }))
      : [
          ...recents.map((path) => ({ path, group: t("files.quickOpen.recent") })),
          ...files
            .filter((path) => !recentSet.has(path))
            .map((path) => ({ path, group: t("files.quickOpen.all") })),
        ];
    const scored = source
      .map((entry) => ({ ...entry, weight: score(entry.path, query) }))
      .filter((entry) => entry.weight > 0)
      .slice(0, 60);
    filtered = query
      ? scored.sort((a, b) => b.weight - a.weight || a.path.length - b.path.length)
      : scored;
    selected = Math.max(0, Math.min(selected, filtered.length - 1));
    list.replaceChildren();
    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "q-empty";
      empty.textContent = query
        ? t("files.quickOpen.noMatch", { query })
        : t("files.quickOpen.empty");
      list.append(empty);
      return;
    }
    let group = "";
    filtered.forEach((entry, index) => {
      const path = entry.path;
      if (entry.group && entry.group !== group) {
        group = entry.group;
        const label = document.createElement("div");
        label.className = `q-group q-group-${group === t("files.quickOpen.recent") ? "recent" : "all"}`;
        label.textContent = group;
        list.append(label);
      }
      const slash = path.lastIndexOf("/");
      const name = slash >= 0 ? path.slice(slash + 1) : path;
      const rawDir = slash >= 0 ? path.slice(0, slash) : ".";
      const dir =
        rawDir === "." ? "" : rawDir.length > 46 ? `…${rawDir.slice(-45)}` : rawDir;
      const row = document.createElement("div");
      row.className = `q-row${index === selected ? " selected" : ""}`;
      row.innerHTML = `${fileIcon(path, 14)}<span class="q-name"></span><span class="q-dir"></span>`;
      row.querySelector(".q-name").textContent = name;
      row.querySelector(".q-dir").textContent = dir;
      row.addEventListener("mouseenter", () => {
        selected = index;
        list.querySelectorAll(".q-row").forEach((node, cursor) => {
          node.classList.toggle("selected", cursor === index);
        });
      });
      row.addEventListener("click", () => open(path));
      list.append(row);
    });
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
      const entry = filtered[selected];
      if (entry) open(entry.path);
    } else if (event.key === "Escape") {
      event.preventDefault();
      api.ui.closeOverlay();
    }
  });

  input.focus();
  const offLocale = api.i18n.onChange(() => {
    input.placeholder = t("files.quickOpen");
    const foot = root.querySelectorAll(".q-foot span");
    const keys = ["files.quickOpen.navigate", "files.quickOpen.open", "files.quickOpen.close"];
    foot.forEach((span, index) => {
      if (keys[index]) span.textContent = t(keys[index]);
    });
    render();
  });

  void Promise.all([
    api.services.files.tree(),
    api.services.files.recent().catch(() => []),
    api.services.workspace.state().catch(() => undefined),
  ])
    .then(([paths, recentPaths, workspace]) => {
      // Directories carry a trailing slash; quick open only jumps to leaves.
      files = paths.filter((path) => !path.endsWith("/"));
      cwd = workspace?.cwd ?? "";
      const known = new Set(paths);
      recents = recentPaths
        .map((path) => (cwd && path.startsWith(`${cwd}/`) ? path.slice(cwd.length + 1) : path))
        .filter((path) => known.has(path));
      render();
    })
    .catch((error) => api.ui.toast(String(error), "error"));

  return () => offLocale();
}
