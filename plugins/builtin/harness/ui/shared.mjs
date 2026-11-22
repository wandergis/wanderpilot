export const ICONS = {
  caret:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m7.5 4.5 5 5.5-5 5.5"/></svg>',
  check:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m4.5 10.5 3.5 3.5 7.5-8"/></svg>',
  dot:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="10" cy="10" r="3.6"/></svg>',
  alert:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 3.2 17 16H3z"/><path d="M10 8v3.2"/></svg>',
  todo:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3.5" y="4.5" width="13" height="11" rx="2"/><path d="m7 9 1.6 1.6L12 7.2M7 13h6"/></svg>',
  ask:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3.5 5.5h13v8h-7l-3.5 3v-3H3.5z"/><path d="M8 8.6a2 2 0 1 1 2.7 1.9c-.5.2-.7.5-.7 1"/><path d="M10 12.8h.01"/></svg>',
  agent:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="4" y="6.5" width="12" height="9" rx="2"/><path d="M10 3.4v3.1M7 10.5h.01M13 10.5h.01M7.5 13.2h5"/></svg>',
  process:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="4" width="14" height="12" rx="2"/><path d="m6.5 8 2 2-2 2M10.5 12h3.5"/></svg>',
  search:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="9" cy="9" r="4.6"/><path d="m12.6 12.6 4 4"/></svg>',
  mcp:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="10" cy="4.6" r="2.1"/><circle cx="5" cy="14.6" r="2.1"/><circle cx="15" cy="14.6" r="2.1"/><path d="M9 6.5 6.2 12.6M11 6.5l2.8 6.1M7 14.6h6"/></svg>',
};

export const STYLE = `
.hb-card { display:flex; flex-direction:column; margin:1px 0; }
.hb-head { display:flex; align-items:center; gap:7px; width:100%; padding:5px 8px; border:0; border-radius:6px;
  background:transparent; color:var(--color-text-muted); font:11.5px var(--font-ui); text-align:left; cursor:pointer; }
.hb-head:hover { background:var(--color-selection); color:var(--color-text); }
.hb-caret { flex:none; display:flex; color:var(--color-text-dim); transition:transform .15s ease; }
.hb-card.open .hb-caret { transform:rotate(90deg); }
.hb-icon { flex:none; display:flex; color:var(--color-text-dim); }
.hb-title { flex:none; font-weight:600; white-space:nowrap; color:var(--color-text); }
.hb-summary { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.hb-meta { flex:none; display:flex; align-items:center; gap:6px; font:10.5px var(--font-mono); color:var(--color-text-dim); }
.hb-meta .ok { color:var(--color-success); }
.hb-meta .error { color:var(--color-danger); }
.hb-meta .run { color:var(--color-accent); animation:hb-pulse 1.4s ease-in-out infinite; }
@keyframes hb-pulse { 50% { opacity:.35; } }
.hb-body { display:flex; flex-direction:column; gap:2px; padding:2px 8px 6px 26px; }
.hb-body[hidden] { display:none; }
.hb-note { font:11.5px/1.6 var(--font-ui); color:var(--color-text-muted); overflow-wrap:anywhere; }
.hb-note.error { color:var(--color-danger); }
.hb-row { display:flex; align-items:baseline; gap:7px; min-width:0; font:11.5px/1.6 var(--font-ui); color:var(--color-text-muted); }
.hb-row svg { flex:none; transform:translateY(2px); color:var(--color-text-dim); }
.hb-row.ok svg { color:var(--color-success); }
.hb-row.run svg { color:var(--color-accent); }
.hb-row.error svg { color:var(--color-danger); }
.hb-row.done .hb-row-text { text-decoration:line-through; text-decoration-color:var(--color-text-dim); }
.hb-row-text { min-width:0; flex:1; overflow-wrap:anywhere; color:var(--color-text); }
.hb-row-tag { flex:none; font:10.5px var(--font-mono); color:var(--color-text-dim); }
.hb-pre { margin:2px 0 1px; padding:7px 9px; border-left:2px solid var(--color-border-strong);
  font:11px/1.6 var(--font-mono); color:var(--color-text-muted); white-space:pre-wrap; overflow-wrap:anywhere;
  max-height:220px; overflow:auto; }
.hb-kv { display:grid; grid-template-columns:auto minmax(0,1fr); gap:2px 10px; font:10.5px/1.6 var(--font-mono); }
.hb-kv dt { color:var(--color-text-dim); }
.hb-kv dd { margin:0; color:var(--color-text-muted); overflow-wrap:anywhere; }
.hb-chips { display:flex; flex-wrap:wrap; gap:5px; margin-top:3px; }
.hb-chip { padding:1px 6px; border-radius:4px; background:var(--color-selection);
  font:10px var(--font-mono); color:var(--color-text-muted); }
.hb-link { align-self:flex-start; margin-top:3px; padding:2px 0; border:0; background:transparent;
  color:var(--color-accent); font:11px var(--font-ui); cursor:pointer; }
.hb-link:hover { text-decoration:underline; }
.hb-qa { display:flex; flex-direction:column; gap:5px; }
.hb-q { font:600 11.5px/1.55 var(--font-ui); color:var(--color-text); }
.hb-a { padding-left:9px; border-left:2px solid var(--color-accent-soft);
  font:11.5px/1.55 var(--font-ui); color:var(--color-text-muted); white-space:pre-wrap; overflow-wrap:anywhere; }
`;

export function truncate(value, length = 120) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

/** Builds the shared collapsed header + body shell used by every harness card. */
export function createShell(root, { testId, icon, title, summary = "", open = false, state = "ok" }) {
  root.replaceChildren();
  const style = document.createElement("style");
  style.textContent = STYLE;
  root.append(style);

  const card = document.createElement("section");
  card.className = `hb-card${open ? " open" : ""}`;
  card.dataset.testid = testId;
  card.dataset.state = state;

  const head = document.createElement("button");
  head.type = "button";
  head.className = "hb-head";
  head.setAttribute("aria-expanded", String(open));
  head.innerHTML =
    `<span class="hb-caret">${ICONS.caret}</span>` +
    `<span class="hb-icon">${icon}</span>` +
    `<span class="hb-title"></span>` +
    `<span class="hb-summary"></span>` +
    `<span class="hb-meta"></span>`;
  head.querySelector(".hb-title").textContent = title;
  const summaryEl = head.querySelector(".hb-summary");
  summaryEl.textContent = summary;
  summaryEl.title = summary;

  const body = document.createElement("div");
  body.className = "hb-body";
  body.hidden = !open;

  const toggle = () => {
    const next = !card.classList.contains("open");
    card.classList.toggle("open", next);
    head.setAttribute("aria-expanded", String(next));
    body.hidden = !next;
  };
  head.addEventListener("click", toggle);
  card.append(head, body);
  root.append(card);

  const meta = head.querySelector(".hb-meta");
  return {
    card,
    head,
    body,
    meta,
    summaryEl,
    setSummary(value) {
      summaryEl.textContent = value;
      summaryEl.title = value;
    },
    setState(next, label) {
      card.dataset.state = next;
      const iconSvg =
        next === "running" ? ICONS.dot : next === "error" ? ICONS.alert : ICONS.check;
      meta.querySelector(".hb-state")?.remove();
      const span = document.createElement("span");
      span.className = `hb-state ${next === "running" ? "run" : next}`;
      span.innerHTML = `${label ? `${escapeText(label)} ` : ""}${iconSvg}`;
      meta.append(span);
    },
    finish() {
      if (body.childElementCount === 0) body.remove();
      return () => root.replaceChildren();
    },
  };
}

function escapeText(value) {
  const node = document.createElement("span");
  node.textContent = String(value);
  return node.innerHTML;
}

export function row(status) {
  const element = document.createElement("div");
  element.className = `hb-row${status ? ` ${status}` : ""}`;
  return element;
}

export function statusIcon(status) {
  if (status === "completed" || status === "ok" || status === "done") return ICONS.check;
  if (status === "in_progress" || status === "running") return ICONS.dot;
  if (status === "error" || status === "failed") return ICONS.alert;
  return ICONS.dot;
}

export function addKv(body, entries) {
  const list = document.createElement("dl");
  list.className = "hb-kv";
  for (const [key, value] of entries) {
    if (value === undefined || value === null || value === "") continue;
    const dt = document.createElement("dt");
    dt.textContent = key;
    const dd = document.createElement("dd");
    dd.textContent = String(value);
    list.append(dt, dd);
  }
  if (list.childElementCount > 0) body.append(list);
}

export function addPre(body, text, maxLines) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return;
  const pre = document.createElement("pre");
  pre.className = "hb-pre";
  const lines = trimmed.split("\n");
  pre.textContent =
    maxLines && lines.length > maxLines
      ? `${lines.slice(0, maxLines).join("\n")}\n… ${lines.length - maxLines} more lines`
      : trimmed;
  body.append(pre);
}
