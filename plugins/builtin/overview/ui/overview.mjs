import { EN, ZH_CN } from "./locales.mjs";
const ICONS = {
  chevron:
    '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m8 6 4 4-4 4"/></svg>',
  session:
    '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 4h12v9H8l-4 3z"/></svg>',
  changes:
    // Split diff: added lines on the left, removed on the right. A plain file
    // glyph reads as "document", which is not what this section lists.
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="3.5" y="4.5" width="13" height="11" rx="1.6"/><path d="M10 4.5v11"/><path d="M5.9 8h2.2M7 6.9v2.2"/><path d="M11.9 8h2.2"/></svg>',
  repo:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="15" r="2"/><circle cx="14" cy="8" r="2"/><path d="M6 7v6M8 6.6c3 0 6 .4 6 1.4"/></svg>',
  artifacts:
    // Lucide square-sparkles: a sheet with generated content, which reads as
    // "artifact" better than a plain file or package box at 16px.
    '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 15H7"/><path d="M15.41 2.49a.6.6 0 0 1 1.18 0l.63 3.334a1.2 1.2 0 0 0 .956.955l3.334.631a.6.6 0 0 1 0 1.18l-3.334.63a1.2 1.2 0 0 0-.955.956l-.631 3.334a.6.6 0 0 1-1.18 0l-.63-3.334a1.2 1.2 0 0 0-.956-.955L10.49 8.59a.6.6 0 0 1 0-1.18l3.334-.63a1.2 1.2 0 0 0 .955-.956z"/><path d="M21 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h6"/><path d="M9 13v4"/></svg>',
  terminal:
    '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3.5" y="4.5" width="13" height="11" rx="1.5"/><path d="m7 9 2 1.7-2 1.8M11 12.5h2.4"/></svg>',
  usage:
    '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3.6 14.4a6.6 6.6 0 1 1 12.8 0"/><path d="m10 10.6 3.6-3.2"/></svg>',
  reveal:
    '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M11 4h5v5M16 4l-6 6"/><path d="M14 12v4H4V6h4"/></svg>',
};

const THINKING_LEVELS = new Set(["off", "minimal", "low", "medium", "high", "xhigh"]);

function thinkingLabel(level, t) {
  if (!level) return "—";
  return THINKING_LEVELS.has(level) ? t(`composer.level.${level}`) : level;
}

const STYLE = `
/* No horizontal padding here: .panel-pane already supplies a 6px gutter, and the
   other panels (files, git, terminal) rely on it alone. Adding 9px of our own put
   overview's content 3px further in than every neighbouring tab, which read as a
   different layout rather than a different panel. */
[data-pw-ui="overview"] { height:100%; overflow:auto; padding:0 0 22px; }
[data-pw-ui="overview"] .ov-sec { border-bottom:1px solid var(--color-border); break-inside:avoid; }
[data-pw-ui="overview"] .ov-sec:last-child { border-bottom:0; }
[data-pw-ui="overview"] .ov-head { display:flex; align-items:center; gap:7px; width:100%; padding:4px 2px; border:0; background:transparent; cursor:pointer; color:var(--color-text-muted); text-align:left; }
[data-pw-ui="overview"] .ov-head:hover { color:var(--color-text); }
[data-pw-ui="overview"] .ov-head svg { flex:none; color:var(--color-text-dim); }
/* Fixed slots keep the chevron and section glyph on the same optical centre as
   the label; without them the 11px/13px boxes land on half pixels. */
[data-pw-ui="overview"] .ov-chevron { display:grid; place-items:center; width:14px; height:14px; }
[data-pw-ui="overview"] .ov-chevron svg { display:block; width:14px; height:14px; }
[data-pw-ui="overview"] .ov-icon { display:grid; place-items:center; width:var(--panel-icon-size); height:var(--panel-icon-size); color:var(--color-text-dim); }
[data-pw-ui="overview"] .ov-icon svg { display:block; width:var(--panel-icon-size); height:var(--panel-icon-size); }
[data-pw-ui="overview"] .ov-chevron { transition:transform .15s ease; }
[data-pw-ui="overview"] .ov-sec.open .ov-chevron { transform:rotate(90deg); }
[data-pw-ui="overview"] .ov-title { font:600 10.5px/16px var(--font-ui); letter-spacing:.07em; text-transform:uppercase; color:inherit; }
[data-pw-ui="overview"] .ov-meta { margin-left:auto; font:10px var(--font-mono); color:var(--color-text-dim); white-space:nowrap; }
[data-pw-ui="overview"] .ov-body { display:none; padding:0 2px 10px; }
[data-pw-ui="overview"] .ov-sec.open .ov-body { display:block; }
[data-pw-ui="overview"] .ov-row { display:flex; align-items:center; gap:7px; width:100%; padding:4px 5px; border:0; border-radius:5px; background:transparent; cursor:pointer; text-align:left; }
[data-pw-ui="overview"] .ov-row:hover { background:var(--color-selection); }
[data-pw-ui="overview"] .ov-name { min-width:0; flex:0 1 auto; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:11.5px var(--font-ui); color:var(--color-text); }
[data-pw-ui="overview"] .ov-sub { flex:0 1 auto; min-width:0; max-width:50%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:10px var(--font-mono); color:var(--color-text-dim); }
[data-pw-ui="overview"] .ov-sub:last-child { margin-left:auto; }
[data-pw-ui="overview"] .ov-stat { flex:none; margin-left:auto; font:600 10px var(--font-mono); }
[data-pw-ui="overview"] .ov-stat .add { color:var(--color-success); }
[data-pw-ui="overview"] .ov-stat .del { color:var(--color-danger); margin-left:5px; }
[data-pw-ui="overview"] .ov-badge { width:15px; height:15px; flex:none; display:grid; place-items:center; border-radius:3px; font:700 9px var(--font-mono); background:var(--color-panel-raised); color:var(--color-text-muted); }
[data-pw-ui="overview"] .ov-kv { display:flex; align-items:baseline; justify-content:space-between; gap:10px; padding:2.5px 2px; font:11px var(--font-ui); color:var(--color-text-muted); }
[data-pw-ui="overview"] .ov-kv b { max-width:62%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:11px var(--font-mono); font-weight:500; color:var(--color-text); text-align:right; }
[data-pw-ui="overview"] .ov-empty { padding:2px 2px 4px; font:11px var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="overview"] .ov-metrics { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; margin:7px 2px 2px; }
[data-pw-ui="overview"] .ov-metric { min-width:0; padding:7px 8px 6px; border:1px solid var(--color-border); border-radius:7px; background:color-mix(in srgb, var(--color-panel-raised) 55%, transparent); }
[data-pw-ui="overview"] .ov-metric b { display:block; font:600 14px/1.2 var(--font-ui); color:var(--color-text); }
[data-pw-ui="overview"] .ov-metric span { display:block; margin-top:2px; font:10.5px var(--font-ui); letter-spacing:.02em; color:var(--color-text-dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
[data-pw-ui="overview"] .ov-bar { height:3px; margin:7px 2px 3px; border-radius:2px; overflow:hidden; background:var(--color-border); }
[data-pw-ui="overview"] .ov-bar span { display:block; height:100%; background:var(--color-accent); }
[data-pw-ui="overview"] .ov-use { display:flex; flex-direction:column; gap:7px; padding:1px 2px 2px; }
[data-pw-ui="overview"] .ov-use-top { display:flex; align-items:flex-end; justify-content:space-between; gap:8px; }
[data-pw-ui="overview"] .ov-use-big { display:flex; align-items:baseline; gap:5px; min-width:0; }
[data-pw-ui="overview"] .ov-use-big b { font:600 21px/1.1 var(--font-ui); letter-spacing:-.02em; color:var(--color-text); }
[data-pw-ui="overview"] .ov-use-big span { font:10px var(--font-mono); color:var(--color-text-dim); white-space:nowrap; }
[data-pw-ui="overview"] .ov-health { flex:none; display:inline-flex; align-items:center; height:17px; padding:0 7px; border-radius:9px; font:10px var(--font-ui); letter-spacing:.02em; }
[data-pw-ui="overview"] .ov-health.ok { background:color-mix(in srgb, var(--color-success) 12%, transparent); color:var(--color-success); }
[data-pw-ui="overview"] .ov-health.warn { background:color-mix(in srgb, var(--color-warning) 14%, transparent); color:var(--color-warning); }
[data-pw-ui="overview"] .ov-health.bad { background:color-mix(in srgb, var(--color-danger) 13%, transparent); color:var(--color-danger); }
[data-pw-ui="overview"] .ov-cache { display:flex; flex-direction:column; gap:4px; margin-top:2px; }
[data-pw-ui="overview"] .ov-cache-h { display:flex; align-items:baseline; gap:5px; font:600 10.5px var(--font-ui); letter-spacing:.06em; text-transform:uppercase; color:var(--color-text-muted); }
[data-pw-ui="overview"] .ov-cache-h b { margin-left:auto; font:600 12px var(--font-mono); letter-spacing:0; color:var(--color-text); }
[data-pw-ui="overview"] .ov-cache-h em { font:10px var(--font-ui); font-style:normal; letter-spacing:0; text-transform:none; color:var(--color-text-dim); }
[data-pw-ui="overview"] .ov-cache-bar { height:3px; border-radius:2px; overflow:hidden; background:var(--color-border); }
[data-pw-ui="overview"] .ov-cache-bar i { display:block; height:100%; border-radius:2px; background:var(--color-success); transition:width .3s ease; }
[data-pw-ui="overview"] .ov-stack { display:flex; height:7px; margin-top:3px; border-radius:4px; overflow:hidden; background:color-mix(in srgb, var(--color-text) 7%, transparent); }
[data-pw-ui="overview"] .ov-stack i { display:block; height:100%; background:var(--k); transition:width .35s ease; }
[data-pw-ui="overview"] .ov-legend { display:flex; flex-wrap:wrap; gap:4px 10px; margin-top:1px; }
[data-pw-ui="overview"] .ov-leg { display:inline-flex; align-items:center; gap:4px; min-width:0; font:10px var(--font-ui); color:var(--color-text-muted); white-space:nowrap; }
[data-pw-ui="overview"] .ov-leg i { flex:none; width:6px; height:6px; border-radius:2px; background:var(--k); }
[data-pw-ui="overview"] .ov-leg b { font:600 10.5px var(--font-mono); color:var(--color-text); }
[data-pw-ui="overview"] .ov-leg.free { opacity:.78; }
[data-pw-ui="overview"] .ov-leg.free i { background:transparent; box-shadow:inset 0 0 0 1px var(--color-border-strong); }
[data-pw-ui="overview"] .p-system { --k:var(--color-text-dim); }
[data-pw-ui="overview"] .p-tools { --k:var(--color-accent); }
[data-pw-ui="overview"] .p-skills { --k:color-mix(in srgb, var(--color-accent) 68%, var(--color-text)); }
[data-pw-ui="overview"] .p-memory { --k:color-mix(in srgb, var(--color-warning) 78%, var(--color-text)); }
[data-pw-ui="overview"] .p-files { --k:var(--color-success); }
[data-pw-ui="overview"] .p-results { --k:color-mix(in srgb, var(--color-warning) 62%, var(--color-text-dim)); }
[data-pw-ui="overview"] .p-chat { --k:color-mix(in srgb, var(--color-success) 55%, var(--color-text-dim)); }
[data-pw-ui="overview"] .p-free { --k:var(--color-border); }
[data-pw-ui="overview"] .ov-actions { display:flex; gap:6px; margin-top:8px; }
[data-pw-ui="overview"] .ov-btn { display:inline-flex; align-items:center; gap:5px; padding:3px 8px; border:1px solid var(--color-border); border-radius:5px; background:transparent; color:var(--color-text-muted); font:10.5px var(--font-ui); cursor:pointer; }
[data-pw-ui="overview"] .ov-btn:hover { border-color:var(--color-border-strong); color:var(--color-text); background:var(--color-panel-raised); }
[data-pw-ui="overview"] .ov-live { display:inline-flex; align-items:center; gap:5px; font:10px var(--font-mono); color:var(--color-accent); }
[data-pw-ui="overview"] .ov-live i { width:5px; height:5px; border-radius:50%; background:var(--color-accent); animation:ov-pulse 1.4s ease-in-out infinite; }
@keyframes ov-pulse { 0%,100% { opacity:.35 } 50% { opacity:1 } }
`;

const rel = (cwd, path) => (cwd && path.startsWith(`${cwd}/`) ? path.slice(cwd.length + 1) : path);
const name = (path) => path.split("/").filter(Boolean).pop() ?? path;
/** Directory context for a file row: "scripts" or "…/components", never the full path. */
const parentPath = (cwd, path) => {
  const parts = rel(cwd, path).split("/").filter(Boolean);
  if (parts.length <= 1) return "";
  const dir = parts.slice(0, -1);
  return dir.length <= 2 ? dir.join("/") : `…/${dir.at(-1)}`;
};
/** Keep a workspace path recognizable without spending the row on /Users/... */
const compactPath = (path) => {
  const parts = String(path).split("/").filter(Boolean);
  return parts.length <= 3 ? path : `…/${parts.slice(-2).join("/")}`;
};
/** Only values long enough to ellipsize in the narrow rail earn a native tip. */
const longValue = (value) => (String(value).length > 24 ? String(value) : undefined);
/** 180K / 1M, matching how the rest of the workbench abbreviates tokens. */
const fmtTokens = (value) => {
  const number = Math.max(0, Math.round(Number(value) || 0));
  const short = (scaled, digits) => scaled.toFixed(digits).replace(/\.0+$/, "");
  if (number >= 1e6) return `${short(number / 1e6, number >= 1e7 ? 1 : 2)}M`;
  if (number >= 1e3) return `${short(number / 1e3, number >= 1e5 ? 0 : 1)}K`;
  return String(number);
};
/** A non-zero share below one percent should not read as "0%". */
const fmtPercent = (value) => (value > 0 && value < 1 ? "<1" : String(Math.round(value)));

export function mount(root, api) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.dataset.pwUi = "overview";
  root.innerHTML = `<style>${STYLE}</style><div class="ov-grid" data-role="body"></div>`;
  const host = root.querySelector('[data-role="body"]');
  let open = {
    session: true,
    changes: true,
    repository: false,
    artifacts: true,
    terminal: false,
    usage: true,
  };
  let disposed = false;
  let timer;
  let data;
  let running = false;
  let transcript = [];
  let chatKey = "";

  const persist = () => {
    void api.store.set({ open }).catch(() => {});
  };

  const section = (id, title, icon, meta) => {
    const wrap = document.createElement("section");
    wrap.className = `ov-sec${open[id] ? " open" : ""}`;
    wrap.dataset.section = id;
    const head = document.createElement("button");
    head.type = "button";
    head.className = "ov-head";
    head.setAttribute("aria-expanded", String(Boolean(open[id])));
    head.innerHTML = `<span class="ov-chevron">${ICONS.chevron}</span><span class="ov-icon">${icon}</span><span class="ov-title">${title}</span><span class="ov-meta"></span>`;
    head.querySelector(".ov-meta").textContent = meta ?? "";
    head.addEventListener("click", () => {
      open = { ...open, [id]: !open[id] };
      wrap.classList.toggle("open", Boolean(open[id]));
      head.setAttribute("aria-expanded", String(Boolean(open[id])));
      persist();
    });
    const body = document.createElement("div");
    body.className = "ov-body";
    wrap.append(head, body);
    host.append(wrap);
    return { head, body };
  };

  const row = (label, sub, onClick, extra, title) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ov-row";
    button.title = title ?? label;
    const nameEl = document.createElement("span");
    nameEl.className = "ov-name";
    nameEl.textContent = label;
    button.append(nameEl);
    if (extra) button.append(extra);
    if (sub && sub !== label) {
      const subEl = document.createElement("span");
      subEl.className = "ov-sub";
      subEl.textContent = sub;
      button.append(subEl);
    }
    if (onClick) button.addEventListener("click", onClick);
    return button;
  };

  const kv = (label, value, title) => {
    const rowEl = document.createElement("div");
    rowEl.className = "ov-kv";
    const key = document.createElement("span");
    key.textContent = label;
    const val = document.createElement("b");
    val.textContent = value;
    const hint = title ?? longValue(value);
    if (hint) val.title = hint;
    rowEl.append(key, val);
    return rowEl;
  };

  const action = (label, onClick, icon) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ov-btn";
    button.innerHTML = `${icon ?? ""}<span></span>`;
    button.querySelector("span").textContent = label;
    button.addEventListener("click", onClick);
    return button;
  };

  const render = () => {
    if (disposed || !data) return;
    host.replaceChildren();
    const { cwd, session, changes, git, recent, terminal, context, models } = data;
    const activeModel = models.find((model) => model.active);

    const sessionSec = section(
      "session",
      t("overview.session"),
      ICONS.session,
      data.running ? t("overview.running") : t("overview.idle"),
    );
    if (data.running) {
      const live = document.createElement("div");
      live.className = "ov-live";
      live.innerHTML = `<i></i><span>${t("overview.working")}</span>`;
      sessionSec.body.append(live);
    }
    sessionSec.body.append(
      kv(t("overview.conversation"), session ? session.name || session.firstMessage : t("overview.newSession")),
      kv(t("overview.messages"), session ? String(session.messageCount) : "0"),
      kv(t("overview.model"), activeModel?.name ?? t("overview.notSelected")),
      kv(t("overview.workspace"), cwd ? compactPath(cwd) : "—", cwd ?? undefined),
      kv(t("overview.thinking"), thinkingLabel(context?.thinkingLevel, t)),
    );
    const turns = transcript.filter((item) => item.kind === "user" && !item.pending).length;
    const toolCalls = transcript.filter((item) => item.kind === "tool").length;
    const billed = transcript
      .filter((item) => item.kind === "assistant")
      .reduce((sum, item) => sum + (item.usage?.totalTokens ?? 0), 0);
    const cost = transcript
      .filter((item) => item.kind === "assistant")
      .reduce((sum, item) => sum + (item.usage?.cost ?? 0), 0);
    if (turns > 0) {
      const metrics = document.createElement("div");
      metrics.className = "ov-metrics";
      const tile = (value, label) => {
        const box = document.createElement("div");
        box.className = "ov-metric";
        const number = document.createElement("b");
        number.textContent = value;
        const caption = document.createElement("span");
        caption.textContent = label;
        box.append(number, caption);
        return box;
      };
      metrics.append(
        tile(String(turns), t("overview.metricTurns")),
        tile(String(toolCalls), t("overview.metricTools")),
        tile(fmtTokens(billed), t("overview.metricTokens")),
        tile(
          cost <= 0 ? "$0.00" : cost < 0.01 ? "<$0.01" : `$${cost.toFixed(2)}`,
          t("overview.metricCost"),
        ),
      );
      sessionSec.body.append(metrics);
    }

    const totals = changes.reduce(
      (acc, change) => ({
        additions: acc.additions + change.additions,
        deletions: acc.deletions + change.deletions,
      }),
      { additions: 0, deletions: 0 },
    );
    const changesSec = section(
      "changes",
      t("overview.changes"),
      ICONS.changes,
      changes.length === 0
        ? t("overview.none")
        : `${changes.length} · +${totals.additions} −${totals.deletions}`,
    );
    if (changes.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ov-empty";
      empty.textContent = t("overview.noEdits");
      changesSec.body.append(empty);
    } else {
      for (const change of changes.slice(0, 4)) {
        const badge = document.createElement("span");
        badge.className = "ov-badge";
        badge.textContent = change.status === "created" ? "A" : change.status === "deleted" ? "D" : "M";
        const stat = document.createElement("span");
        stat.className = "ov-stat";
        stat.innerHTML = `<span class="add">+${change.additions}</span><span class="del">−${change.deletions}</span>`;
        changesSec.body.append(
          row(
            name(change.relativePath),
            parentPath(cwd, change.relativePath),
            () => void api.ui.openFile(change.relativePath).catch(() => {}),
            badge,
            change.relativePath,
          ),
        );
        changesSec.body.lastElementChild.append(stat);
      }
      const actions = document.createElement("div");
      actions.className = "ov-actions";
      actions.append(
        action(t("overview.reviewChanges"), () => {
          void api.services.commands.invoke("changes.review").catch(() => {});
        }),
        action(t("overview.openGit"), () => focusPanel("git.panel")),
      );
      changesSec.body.append(actions);
    }

    const repoSec = section(
      "repository",
      t("overview.repository"),
      ICONS.repo,
      git?.repo ? (git.branch ?? t("overview.detached")) : t("overview.noRepoShort"),
    );
    if (!git?.repo) {
      const empty = document.createElement("div");
      empty.className = "ov-empty";
      empty.textContent = t("overview.noRepo");
      repoSec.body.append(empty);
    } else {
      repoSec.body.append(
        kv(t("overview.branch"), git.branch ?? t("overview.detached")),
        kv(t("overview.aheadBehind"), `${git.ahead} / ${git.behind}`),
        kv(
          t("overview.uncommitted"),
          t(git.files.length === 1 ? "overview.fileCount.one" : "overview.fileCount.other", {
            count: git.files.length,
          }),
        ),
      );
      const actions = document.createElement("div");
      actions.className = "ov-actions";
      actions.append(action(t("overview.reviewInGit"), () => focusPanel("git.panel")));
      repoSec.body.append(actions);
    }

    const artifactSec = section(
      "artifacts",
      t("overview.artifacts"),
      ICONS.artifacts,
      recent.length === 0 ? t("overview.none") : String(recent.length),
    );
    if (recent.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ov-empty";
      empty.textContent = t("overview.openedFiles");
      artifactSec.body.append(empty);
    } else {
      for (const path of recent.slice(0, 5)) {
        artifactSec.body.append(
          row(
            name(path),
            parentPath(cwd, path),
            () => void api.ui.openFile(path).catch(() => {}),
            undefined,
            rel(cwd, path),
          ),
        );
      }
    }
    const revealActions = document.createElement("div");
    revealActions.className = "ov-actions";
    revealActions.append(
      action(
        t("overview.revealWorkspace"),
        () => {
          if (cwd) void api.services.files.reveal(cwd).catch(() => {});
        },
        ICONS.reveal,
      ),
    );
    artifactSec.body.append(revealActions);

    const terminalSec = section(
      "terminal",
      t("overview.localServers"),
      ICONS.terminal,
      terminal?.running ? t("overview.shellRunning") : t("overview.stopped"),
    );
    terminalSec.body.append(
      kv(t("overview.shell"), terminal?.shell ? name(terminal.shell) : "—"),
      kv(t("overview.state"), terminal?.running ? t("overview.running") : t("overview.idle")),
      kv(t("overview.directory"), rel(cwd, terminal?.cwd ?? cwd ?? "")),
    );
    const terminalActions = document.createElement("div");
    terminalActions.className = "ov-actions";
    terminalActions.append(action(t("overview.openTerminal"), () => focusPanel("terminal.panel")));
    terminalSec.body.append(terminalActions);

    const window = Number(context?.contextWindow) || 0;
    const parts = (context?.parts ?? []).filter((part) => part && part.tokens > 0);
    const used = context?.tokens ?? parts.reduce((sum, part) => sum + part.tokens, 0);
    const remaining = Math.max(0, window - used);
    const percent =
      typeof context?.percent === "number"
        ? context.percent
        : window > 0
          ? (used / window) * 100
          : undefined;
    const usageSec = section(
      "usage",
      t("overview.usage"),
      ICONS.usage,
      window > 0 && remaining > 0
        ? t("overview.remainingMeta", { count: fmtTokens(remaining) })
        : "—",
    );
    if (parts.length > 0 && used > 0) {
      const wrap = document.createElement("div");
      wrap.className = "ov-use";
      const top = document.createElement("div");
      top.className = "ov-use-top";
      const big = document.createElement("div");
      big.className = "ov-use-big";
      const value = document.createElement("b");
      value.textContent = `${context?.estimated ? "~" : ""}${fmtTokens(used)}`;
      if (context?.estimated) value.title = t("overview.estimatedNote");
      const total = document.createElement("span");
      total.textContent = window > 0 ? `/ ${fmtTokens(window)} tokens` : "tokens";
      big.append(value, total);
      const health = document.createElement("span");
      const tone = percent == null ? "ok" : percent < 75 ? "ok" : percent < 90 ? "warn" : "bad";
      health.className = `ov-health ${tone}`;
      health.textContent = t(
        tone === "ok" ? "overview.healthy" : tone === "warn" ? "overview.filling" : "overview.nearFull",
      );
      top.append(big, health);
      wrap.append(top);
      // The bar spans the whole window, so its fill reads as the share of the
      // context in use; the free tail keeps the remaining room visible.
      const scale = Math.max(window, used);
      const stack = document.createElement("div");
      stack.className = "ov-stack";
      stack.title =
        typeof percent === "number"
          ? t("overview.capacityNote", {
              percent: fmtPercent(percent),
              count: fmtTokens(remaining),
            })
          : t("overview.remaining");
      for (const part of parts) {
        const seg = document.createElement("i");
        seg.className = `p-${part.kind}`;
        seg.style.width = `${Math.max(0.5, (part.tokens / scale) * 100)}%`;
        stack.append(seg);
      }
      if (window > used) {
        const free = document.createElement("i");
        free.className = "p-free";
        free.style.width = `${(remaining / scale) * 100}%`;
        stack.append(free);
      }
      wrap.append(stack);
      const legend = document.createElement("div");
      legend.className = "ov-legend";
      for (const part of parts) {
        const item = document.createElement("span");
        item.className = `ov-leg p-${part.kind}`;
        item.title = t(`overview.partNote.${part.kind}`);
        const dot = document.createElement("i");
        const name = document.createElement("span");
        name.textContent = t(`overview.part.${part.kind}`);
        const amount = document.createElement("b");
        amount.textContent = fmtTokens(part.tokens);
        item.append(dot, name, amount);
        legend.append(item);
      }
      if (window > used) {
        const free = document.createElement("span");
        free.className = "ov-leg free";
        const dot = document.createElement("i");
        const name = document.createElement("span");
        name.textContent = t("overview.remaining");
        const amount = document.createElement("b");
        amount.textContent = fmtTokens(window - used);
        free.append(dot, name, amount);
        legend.append(free);
      }
      wrap.append(legend);
      const cache = context?.cache;
      if (cache && cache.total > 0) {
        const box = document.createElement("div");
        box.className = "ov-cache";
        const head = document.createElement("div");
        head.className = "ov-cache-h";
        const label = document.createElement("span");
        label.textContent = t("overview.promptCache");
        head.title = t("overview.cacheNote");
        const hit = document.createElement("b");
        const rate = Math.max(0, Math.min(100, Math.round((cache.read / cache.total) * 100)));
        hit.textContent = `${rate}%`;
        const unit = document.createElement("em");
        unit.textContent = t("overview.hit");
        head.append(label, hit, unit);
        const track = document.createElement("div");
        track.className = "ov-cache-bar";
        const fill = document.createElement("i");
        fill.style.width = `${rate}%`;
        track.append(fill);
        box.append(head, track);
        wrap.append(box);
      }
      usageSec.body.append(wrap);
    } else {
      usageSec.body.append(
        kv(t("overview.context"), "—"),
        kv(t("overview.window"), window > 0 ? fmtTokens(window) : "—"),
      );
    }
    if (typeof percent === "number" && (parts.length === 0 || !used)) {
      const bar = document.createElement("div");
      bar.className = "ov-bar";
      const fill = document.createElement("span");
      fill.style.width = `${Math.min(100, Math.max(2, percent))}%`;
      bar.append(fill);
      usageSec.body.append(bar);
    }
  };

  const focusPanel = (panel) => {
    window.dispatchEvent(new CustomEvent("workbench:panel-focus", { detail: { panel } }));
  };

  const load = async () => {
    const [workspace, sessions, changes, git, recent, terminal, context, models] =
      await Promise.all([
        api.services.workspace.state().catch(() => undefined),
        api.services.sessions.list().catch(() => []),
        api.services.changes.list().catch(() => []),
        api.services.git.status().catch(() => undefined),
        api.services.files.recent().catch(() => []),
        api.services.terminal.sessionStatus().catch(() => undefined),
        api.services.agent.context().catch(() => undefined),
        api.services.agent.models().catch(() => []),
      ]);
    if (disposed) return;
    data = {
      cwd: workspace?.cwd,
      session: sessions.find((session) => session.active) ?? sessions[0],
      changes: Array.isArray(changes) ? changes : [],
      git,
      recent: Array.isArray(recent) ? recent : [],
      terminal,
      context,
      models: Array.isArray(models) ? models : [],
      running,
    };
    render();
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void load(), 320);
  };

  const offs = [
    api.events.on("changes", schedule),
    api.events.on("agent", schedule),
    api.events.on("session", schedule),
    api.events.on("workspace", schedule),
    api.events.on("file:opened", schedule),
    api.events.on("terminal", schedule),
    api.events.on("status", (state) => {
      if (state?.background) return;
      running = state?.status === "running";
      schedule();
    }),
    api.events.on("chat", ({ sessionId, items }) => {
      transcript = Array.isArray(items) ? items : [];
      // Streaming rewrites text on every chunk; only item boundaries and the
      // settled usage should repaint the overview.
      const last = transcript.at(-1);
      const key = `${sessionId}:${transcript.length}:${last?.id ?? ""}:${
        last?.kind === "assistant" ? (last.usage?.totalTokens ?? "") : ""
      }`;
      if (key === chatKey) return;
      chatKey = key;
      schedule();
    }),
  ];
  const offLocale = api.i18n.onChange(() => render());

  void api.store
    .get()
    .then((stored) => {
      if (stored && typeof stored === "object" && stored.open) {
        open = { ...open, ...stored.open };
      }
    })
    .catch(() => {})
    .finally(() => void load());

  return () => {
    disposed = true;
    clearTimeout(timer);
    for (const off of offs) off();
    offLocale();
  };
}
