import { iconSvg } from "@wanderpilot/plugin-api/icons";
import {
  Bot,
  Check,
  ChevronRight,
  Circle,
  ListChecks,
  MessageCircleQuestion,
  Search,
  Share2,
  Terminal as TerminalIcon,
  TriangleAlert,
} from "lucide";
export const ICONS = {
  caret: iconSvg(ChevronRight, { size: 12 }),
  check: iconSvg(Check, { size: 12 }),
  // A hollow ring, not a glyph: it marks state, so it keeps its own 12px box.
  dot: iconSvg(Circle, { size: 12 }),
  alert: iconSvg(TriangleAlert, { size: 12 }),
  todo: iconSvg(ListChecks, { size: 13 }),
  ask: iconSvg(MessageCircleQuestion, { size: 13 }),
  agent: iconSvg(Bot, { size: 13 }),
  process: iconSvg(TerminalIcon, { size: 13 }),
  search: iconSvg(Search, { size: 13 }),
  mcp: iconSvg(Share2, { size: 13 }),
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
