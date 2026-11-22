import { EN, ZH_CN } from "./locales.mjs";

const SEARCH = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8.6" cy="8.6" r="4.8"/><path d="m12.2 12.2 3.3 3.3"/></svg>';
const ENTER = '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 5v6h10M11 8l3 3-3 3"/></svg>';

const STYLE = `
[data-pw-ui="palette"] { width:560px; display:flex; flex-direction:column; max-height:520px; }
[data-pw-ui="palette"] .p-input-row { display:flex; align-items:center; gap:9px; padding:2px 4px 11px; border-bottom:1px solid var(--color-border); }
[data-pw-ui="palette"] .p-input-row:focus-within { border-bottom-color:var(--color-accent); }
[data-pw-ui="palette"] .p-input-row svg { color:var(--color-text-dim); flex:none; }
[data-pw-ui="palette"] input { flex:1; border:0; outline:none; background:transparent; color:var(--color-text); font:14px var(--font-ui); padding:5px 0; }
[data-pw-ui="palette"] input::placeholder { color:var(--color-text-dim); }
[data-pw-ui="palette"] .p-kbd { font:10px var(--font-mono); color:var(--color-text-dim); border:1px solid var(--color-border); border-radius:4px; padding:2px 5px; }
[data-pw-ui="palette"] .p-list { overflow:auto; padding:7px 0; max-height:368px; }
[data-pw-ui="palette"] .p-group { font:600 10.5px var(--font-ui); letter-spacing:.1em; text-transform:uppercase; color:var(--color-text-dim); padding:8px 10px 5px; }
[data-pw-ui="palette"] .p-row { display:flex; align-items:center; gap:11px; padding:9px 10px; border-radius:7px; cursor:pointer; border:1px solid transparent; }
[data-pw-ui="palette"] .p-row:hover { background:var(--color-selection); }
[data-pw-ui="palette"] .p-row.selected { background:var(--color-panel-raised); border-color:var(--color-border-strong); }
[data-pw-ui="palette"] .p-main { flex:1; min-width:0; }
[data-pw-ui="palette"] .p-title { font:600 12.5px var(--font-ui); color:var(--color-text); }
[data-pw-ui="palette"] .p-desc { font:11px/1.4 var(--font-ui); color:var(--color-text-muted); margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="palette"] .p-meta { display:flex; align-items:center; gap:7px; flex:none; }
[data-pw-ui="palette"] .p-plugin { font:10.5px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="palette"] .p-enter { opacity:0; color:var(--color-accent); }
[data-pw-ui="palette"] .p-row.selected .p-enter { opacity:1; }
[data-pw-ui="palette"] .p-empty { padding:34px 16px; text-align:center; color:var(--color-text-dim); font-size:12px; }
[data-pw-ui="palette"] .p-foot { display:flex; align-items:center; gap:12px; padding:9px 6px 1px; border-top:1px solid var(--color-border); font:10px var(--font-mono); color:var(--color-text-dim); }
`;

export function mount(root, api) {
  root.dataset.pwUi = "palette";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="p-input-row">${SEARCH}<input data-role="q" placeholder="${t("palette.placeholder")}" spellcheck="false" autocomplete="off" /><span class="p-kbd">esc</span></div>
    <div class="p-list" data-role="list"></div>
    <div class="p-foot"><span>${t("palette.navigate")}</span><span>${t("palette.run")}</span><span>${t("palette.close")}</span></div>
  `;
  const input = root.querySelector('[data-role="q"]');
  const list = root.querySelector('[data-role="list"]');
  let commands = [];
  let filtered = [];
  let selected = 0;

  const render = () => {
    const query = input.value.trim().toLowerCase();
    filtered = commands.filter((command) => {
      if (!command.palette) return false;
      if (!query) return true;
      return `${command.title} ${command.description ?? ""} ${command.id}`.toLowerCase().includes(query);
    });
    selected = Math.max(0, Math.min(selected, filtered.length - 1));
    list.innerHTML = "";
    if (filtered.length === 0) {
      list.innerHTML = `<div class="p-empty">${t("palette.noMatch", { query: escapeHtml(input.value) })}</div>`;
      return;
    }
    filtered.forEach((command, index) => {
      const row = document.createElement("div");
      row.className = `p-row${index === selected ? " selected" : ""}`;
      row.innerHTML = `
        <div class="p-main"><div class="p-title">${escapeHtml(command.title)}</div>${command.description ? `<div class="p-desc">${escapeHtml(command.description)}</div>` : ""}</div>
        <div class="p-meta">${command.keybinding ? `<span class="p-kbd">${escapeHtml(command.keybinding)}</span>` : ""}<span class="p-plugin">${escapeHtml(command.pluginId)}</span><span class="p-enter">${ENTER}</span></div>
      `;
      row.addEventListener("mouseenter", () => {
        selected = index;
        list.querySelectorAll(".p-row").forEach((el, i) => el.classList.toggle("selected", i === index));
      });
      row.addEventListener("click", () => run(command));
      list.appendChild(row);
    });
  };

  const run = async (command) => {
    api.ui.closeOverlay();
    try {
      await api.services.commands.invoke(command.id);
    } catch (error) {
      api.ui.toast(String(error.message ?? error), "error");
    }
  };

  input.addEventListener("input", () => {
    selected = 0;
    render();
  });
  input.addEventListener("keydown", async (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      selected = Math.min(selected + 1, filtered.length - 1);
      render();
      list.querySelector(".p-row.selected")?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      selected = Math.max(selected - 1, 0);
      render();
      list.querySelector(".p-row.selected")?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (filtered[selected]) await run(filtered[selected]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      api.ui.closeOverlay();
    }
  });

  (async () => {
    commands = await api.services.commands.list();
    render();
    setTimeout(() => input.focus(), 0);
  })();

  const offLocale = api.i18n.onChange(() => {
    input.placeholder = t("palette.placeholder");
    const hints = root.querySelectorAll(".p-foot span");
    const keys = ["palette.navigate", "palette.run", "palette.close"];
    hints.forEach((span, index) => {
      if (keys[index]) span.textContent = t(keys[index]);
    });
    render();
  });
  return () => offLocale();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
