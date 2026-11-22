import { providerTile } from "./editor.mjs";

const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const CLOSE =
  '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m5 5 10 10M15 5 5 15"/></svg>';

export const IMPORT_CSS = `
.pv-import { margin-bottom:16px; border:1px solid var(--color-border); border-radius:9px; background:var(--color-code-bg); }
.pv-import-head { display:flex; align-items:flex-start; gap:10px; padding:11px 12px 0; }
.pv-import-heading { flex:1; min-width:0; }
.pv-import-title { font:600 12.5px var(--font-ui); color:var(--color-text); }
.pv-import-sub { margin-top:2px; font:10.5px/1.55 var(--font-ui); color:var(--color-text-dim); }
.pv-import-sources { display:flex; flex-wrap:wrap; gap:5px; padding:9px 12px 0; }
.pv-import-src { display:inline-flex; align-items:center; gap:6px; padding:4px 8px; border:1px solid var(--color-border); border-radius:6px; background:var(--color-panel); color:var(--color-text-dim); font:11px var(--font-ui); cursor:pointer; }
.pv-import-src:hover:not(:disabled) { border-color:var(--color-border-strong); color:var(--color-text); }
.pv-import-src.on { border-color:var(--color-accent); background:var(--color-accent-soft); color:var(--color-text); }
.pv-import-src:disabled { opacity:.45; cursor:default; }
.pv-import-src i { width:6px; height:6px; border-radius:50%; background:var(--color-border-strong); }
.pv-import-src.on i { background:var(--color-accent); }
.pv-import-src small { font:9px var(--font-mono); color:var(--color-text-dim); }
.pv-import-files { display:flex; flex-wrap:wrap; gap:4px; padding:8px 12px 0; }
.pv-import-file { max-width:100%; padding:1px 5px; border:1px solid var(--color-border); border-radius:4px; font:9px var(--font-mono); color:var(--color-text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.pv-import-list { display:flex; flex-direction:column; gap:10px; max-height:300px; overflow:auto; padding:9px 12px 0; }
.pv-import-group { display:flex; flex-direction:column; gap:6px; }
.pv-import-group-head { display:flex; align-items:baseline; gap:7px; padding:0 2px; font:600 10.5px var(--font-ui); letter-spacing:.12em; text-transform:uppercase; color:var(--color-text-dim); }
.pv-import-group-head small { font:9px var(--font-mono); letter-spacing:0; }
.pv-import-row { display:grid; grid-template-columns:auto 30px minmax(0,1fr) auto; gap:9px; align-items:center; padding:7px 8px; border:1px solid var(--color-border); border-radius:7px; background:var(--color-panel); cursor:pointer; }
.pv-import-row:hover { border-color:var(--color-border-strong); }
.pv-import-row.dup { opacity:.5; cursor:default; }
.pv-import-row input { margin:0; accent-color:var(--color-accent); }
.pv-import .pv-tile { display:grid; place-items:center; width:30px; height:30px; flex:none; border:1px solid var(--color-border-strong); border-radius:8px; background:var(--color-panel-raised); color:var(--color-text-muted); }
.pv-import .pv-tag { padding:1px 5px; border:1px solid var(--color-border); border-radius:4px; font:9px var(--font-mono); color:var(--color-text-dim); text-transform:uppercase; letter-spacing:.04em; }
.pv-import-info { min-width:0; }
.pv-import-name { display:flex; align-items:center; gap:6px; flex-wrap:wrap; font:600 11.5px var(--font-ui); color:var(--color-text); }
.pv-import-url { margin-top:2px; font:10.5px var(--font-mono); color:var(--color-text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.pv-import-meta { flex:none; font:10.5px var(--font-mono); color:var(--color-text-dim); text-align:right; }
.pv-import-foot { display:flex; align-items:center; gap:7px; padding:9px 12px 11px; }
.pv-import-foot .spacer { flex:1; }
.pv-import-note { font:10px var(--font-ui); color:var(--color-text-dim); }
.pv-import-note.err { color:var(--color-warning); }
.pv-import-errors-wrap { margin:0 12px 12px; }
.pv-import-errors-sum { font:10.5px var(--font-ui); color:var(--color-text-dim); cursor:pointer; }
.pv-import-errors { max-height:92px; overflow:auto; margin:6px 0 0; padding:7px 9px; border:1px solid var(--color-border); border-radius:6px; font:10.5px/1.6 var(--font-mono); color:var(--color-text-dim); white-space:pre-wrap; }
`;

const sourceLabel = (t, id) =>
  id === "opencode"
    ? t("providers.importSource.opencode")
    : id === "pi"
      ? t("providers.importSource.pi")
      : String(id).toUpperCase();

export function renderImportPanel({
  t,
  status,
  scan,
  error,
  selected,
  enabledSources,
  existing,
  modelLabel,
}) {
  const taken = existing instanceof Set ? existing : new Set(existing ?? []);
  const candidates = scan?.candidates ?? [];
  const allSources = scan?.sources ?? [];
  const enabled =
    enabledSources instanceof Set
      ? enabledSources
      : new Set(allSources.map((source) => source.id));
  const sourceButtons = allSources
    .map((source) => {
      const on = enabled.has(source.id);
      return `<button class="pv-import-src${on ? " on" : ""}" type="button" data-import-source="${escapeHtml(
        source.id,
      )}" aria-pressed="${on}"${source.found ? "" : " disabled"} title="${escapeHtml(
        source.found ? source.files.join("\n") : t("providers.importSourceMissing"),
      )}"><i></i>${escapeHtml(sourceLabel(t, source.id))}<small>${source.candidates}</small></button>`;
    })
    .join("");
  const rowsFor = (source) => {
    const list = candidates.filter(
      (candidate) => candidate.source === source.id && enabled.has(source.id),
    );
    if (list.length === 0) return "";
    return `<div class="pv-import-group" data-import-group="${escapeHtml(source.id)}">
      <div class="pv-import-group-head">${escapeHtml(sourceLabel(t, source.id))}<small>${list.length}</small></div>
      ${list
        .map((candidate) => {
          const dup = taken.has(candidate.id);
          const checked = !dup && selected.has(candidate.id);
          return `<label class="pv-import-row${dup ? " dup" : ""}" data-import-row="${escapeHtml(candidate.id)}">
            <input type="checkbox" data-import-pick="${escapeHtml(candidate.id)}"${checked ? " checked" : ""}${dup ? " disabled" : ""} />
            <span class="pv-tile">${providerTile(candidate)}</span>
            <span class="pv-import-info">
              <span class="pv-import-name">${escapeHtml(candidate.name)}${dup ? `<span class="pv-tag">${escapeHtml(t("providers.importExists"))}</span>` : ""}${candidate.apiKey ? "" : `<span class="pv-tag">${escapeHtml(t("providers.importNoKey"))}</span>`}</span>
              <span class="pv-import-url" title="${escapeHtml(candidate.baseUrl)}">${escapeHtml(candidate.baseUrl)}</span>
            </span>
            <span class="pv-import-meta">${escapeHtml(modelLabel(candidate.models.length))}</span>
          </label>`;
        })
        .join("")}
    </div>`;
  };
  const rows = allSources.filter((source) => enabled.has(source.id)).map(rowsFor).join("");
  const selectable = candidates.filter(
    (candidate) => enabled.has(candidate.source) && !taken.has(candidate.id),
  );
  const selectedCount = selectable.filter((candidate) => selected.has(candidate.id)).length;
  const note =
    status === "scanning"
      ? t("providers.importScanning")
      : status === "error"
        ? error
        : enabled.size === 0
          ? t("providers.importNoSources")
          : selectable.length === 0
            ? t("providers.importEmpty")
            : "";
  return `<section class="pv-import" data-role="importer">
    <div class="pv-import-head">
      <div class="pv-import-heading">
        <div class="pv-import-title">${escapeHtml(t("providers.importTitle"))}</div>
        <div class="pv-import-sub">${escapeHtml(t("providers.importHint"))}</div>
      </div>
      <button class="pe-icon-btn" type="button" data-import-close title="${escapeHtml(
        t("providers.cancel"),
      )}" aria-label="${escapeHtml(t("providers.cancel"))}">${CLOSE}</button>
    </div>
    ${sourceButtons ? `<div class="pv-import-sources">${sourceButtons}</div>` : ""}
    ${
      scan && scan.files.length > 0
        ? `<div class="pv-import-files">${scan.files
            .map(
              (file) =>
                `<span class="pv-import-file" title="${escapeHtml(file)}">${escapeHtml(file)}</span>`,
            )
            .join("")}</div>`
        : ""
    }
    ${rows ? `<div class="pv-import-list">${rows}</div>` : ""}
    <div class="pv-import-foot">
      <span class="pv-import-note${status === "error" ? " err" : ""}">${escapeHtml(note)}</span>
      <span class="spacer"></span>
      ${
        selectable.length > 0 && status === "ready"
          ? `<button class="set-inline-btn" type="button" data-import-all>${escapeHtml(
              t("providers.importAll", { count: selectable.length }),
            )}</button>
          <button class="pw-btn primary" type="button" data-import-selected${selectedCount === 0 ? " disabled" : ""}>${escapeHtml(
            t("providers.importSelected", { count: selectedCount }),
          )}</button>`
          : ""
      }
    </div>
    ${
      scan && scan.errors.length > 0
        ? `<details class="pv-import-errors-wrap"><summary class="pv-import-errors-sum">${escapeHtml(
            t("providers.importSkipped", { count: scan.errors.length }),
          )}</summary><div class="pv-import-errors">${scan.errors
            .map((entry) => escapeHtml(entry))
            .join("\n")}</div></details>`
        : ""
    }
  </section>`;
}

export function bindImportPanel(panel, handlers) {
  if (!panel) return;
  panel.querySelector("[data-import-close]")?.addEventListener("click", handlers.onClose);
  panel.querySelectorAll("[data-import-source]").forEach((button) =>
    button.addEventListener("click", () =>
      handlers.onToggleSource(
        button.dataset.importSource,
        button.getAttribute("aria-pressed") !== "true",
      ),
    ),
  );
  panel.querySelector("[data-import-all]")?.addEventListener("click", handlers.onSelectAll);
  panel
    .querySelector("[data-import-selected]")
    ?.addEventListener("click", handlers.onImport);
  panel
    .querySelectorAll("[data-import-pick]")
    .forEach((input) =>
      input.addEventListener("change", () =>
        handlers.onToggle(input.dataset.importPick, input.checked),
      ),
    );
}
