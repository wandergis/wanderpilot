import { PAGE_CSS, pageHeader } from "../../shared/page.mjs";
import LOCALES from "./locales.mjs";

/**
 * The usage page.
 *
 * Laid out as one long sheet rather than a dialog: five headline numbers, a
 * chart with switchable metrics, a per-model speed table, a year of daily
 * activity, and the request log. A dialog made every one of those scroll
 * separately and hid the numbers that matter at a glance.
 */

const CURRENCY = "$";

/**
 * Money, at a precision that matches its size.
 *
 * Sub-cent amounts keep four decimals: on a cheap model every row would
 * otherwise read the same and the table would stop ranking anything.
 */
export function formatCost(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return `${CURRENCY}0`;
  if (n < 0.01) return `${CURRENCY}${n < 0.0001 ? n.toExponential(1) : n.toFixed(4)}`;
  if (n < 10) return `${CURRENCY}${n.toFixed(2)}`;
  if (n < 1000) return `${CURRENCY}${n.toFixed(n < 100 ? 2 : 0)}`;
  return `${CURRENCY}${(n / 1000).toFixed(1)}k`;
}

/** Tokens read better as 132M than as 132,456,789. */
export function formatTokens(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `${m >= 100 ? Math.round(m) : m >= 10 ? m.toFixed(1) : m.toFixed(2)}M`;
  }
  if (n >= 1000) {
    const k = n / 1000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(k < 10 ? 1 : 0)}k`;
  }
  return String(Math.round(n));
}

/** Seconds, with one decimal below ten (a 3.6s turn is meaningfully not 4s). */
export function formatSeconds(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return "—";
  const seconds = n / 1000;
  if (seconds < 10) return `${seconds.toFixed(1)}s`;
  if (seconds < 60) return `${Math.round(seconds)}s`;
  return `${Math.round(seconds / 60)}m`;
}

const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

// --- pieces ---------------------------------------------------------------

/** One headline number. `tone` colours the value, matching the reference. */
function metric({ label, value, tone, detail }) {
  return `<div class="u-metric">
    <div class="u-metric-label">${escapeHtml(label)}</div>
    <div class="u-metric-value${tone ? ` ${tone}` : ""}">${escapeHtml(value)}</div>
    <div class="u-metric-detail">${detail}</div>
  </div>`;
}

/**
 * The chart.
 *
 * Bars, not a line: most hours are empty, and a line would imply continuity
 * between them that the data does not have. Each bar carries its own tooltip so
 * the exact figure is reachable without a legend.
 */
function chart(buckets, metricKey, t, axis = "hour") {
  const values = buckets.map((bucket) => bucket[metricKey]);
  const peak = Math.max(...values, 0);
  const bars = buckets
    .map((bucket, index) => {
      const value = values[index];
      const height = peak > 0 && value > 0 ? Math.max(2, (value / peak) * 100) : 0;
      const label =
        metricKey === "cost"
          ? formatCost(bucket.cost)
          : metricKey === "calls"
            ? t("usage.callsN", { count: bucket.calls })
            : formatTokens(bucket.tokens);
      const at = axis === "hour" ? `${String(bucket.hour).padStart(2, "0")}:00` : bucket.day;
      return `<span class="u-bar" style="height:${height}%" title="${escapeHtml(`${at} · ${label}`)}"></span>`;
    })
    .join("");
  return `<div class="u-chart-body"><div class="u-chart-y">
      <span>${escapeHtml(formatTokens(peak))}</span><span>0</span>
    </div><div class="u-bars">${bars}</div></div>
    <div class="u-chart-x">${
      axis === "hour"
        ? buckets
            .filter((_, index) => index % 4 === 0)
            .map((bucket) => `<span>${String(bucket.hour).padStart(2, "0")}:00</span>`)
            .join("")
        : `<span>${escapeHtml(buckets[0]?.day ?? "")}</span><span>${escapeHtml(buckets.at(-1)?.day ?? "")}</span>`
    }</div>`;
}

/** Breakdown table. The cache column disappears when nobody reports cache reads. */
function table({ title, rows, t, label, note }) {
  if (!rows.length) return "";
  const showCache = rows.some((row) => row.cacheHitRate > 0);
  return `<section class="u-section">
    <div class="u-section-head">
      <h3>${escapeHtml(title)}</h3>
      ${note ? `<span class="u-section-note">${escapeHtml(note)}</span>` : ""}
    </div>
    <table class="u-table">
      <thead><tr>
        <th>${escapeHtml(t("usage.col.name"))}</th>
        <th class="num">${escapeHtml(t("usage.col.calls"))}</th>
        <th class="num">${escapeHtml(t("usage.col.tokens"))}</th>
        ${showCache ? `<th class="num">${escapeHtml(t("usage.col.cache"))}</th>` : ""}
        <th class="num">${escapeHtml(t("usage.col.speed"))}</th>
        <th class="num">${escapeHtml(t("usage.col.cost"))}</th>
      </tr></thead>
      <tbody>${rows
        .map(
          (row) => `<tr>
        <td><span class="u-name">${escapeHtml(label ? label(row) : row.key)}</span>${
          row.sub ? `<span class="u-sub">${escapeHtml(row.sub)}</span>` : ""
        }</td>
        <td class="num">${row.calls}</td>
        <td class="num">${formatTokens(row.tokens)}</td>
        ${
          showCache
            ? `<td class="num ${row.cacheHitRate >= 50 ? "good" : row.cacheHitRate > 0 ? "meh" : ""}">${
                row.cacheHitRate > 0 ? `${row.cacheHitRate}%` : "—"
              }</td>`
            : ""
        }
        <td class="num">${row.outputPerSecond > 0 ? `${row.outputPerSecond} tok/s` : "—"}</td>
        <td class="num">${formatCost(row.cost)}</td>
      </tr>`,
        )
        .join("")}</tbody>
    </table>
  </section>`;
}

/**
 * The 12-week heatmap.
 *
 * Level 0..4 rather than a continuous ramp: the eye reads five buckets, and the
 * question it answers ("which days did I work hard") does not need finer
 * resolution.
 */
function heatmapGrid(cells, t) {
  const peak = Math.max(...cells.map((cell) => cell.tokens), 0);
  const level = (tokens) => {
    if (!tokens || !peak) return 0;
    const ratio = tokens / peak;
    if (ratio > 0.6) return 4;
    if (ratio > 0.3) return 3;
    if (ratio > 0.12) return 2;
    return 1;
  };
  const columns = Math.max(...cells.map((cell) => cell.column), 0) + 1;
  return `<div class="u-heat" style="grid-template-columns:repeat(${columns}, 1fr)">
    ${cells
      .map(
        (cell) =>
          `<span class="u-cell l${level(cell.tokens)}" style="grid-column:${cell.column + 1};grid-row:${cell.row + 1}" title="${escapeHtml(
            `${cell.day} · ${formatTokens(cell.tokens)} ${t("usage.tokens")} · ${formatCost(cell.cost)}`,
          )}"></span>`,
      )
      .join("")}
  </div>`;
}

// --- styles ---------------------------------------------------------------

export const USAGE_CSS = `
${PAGE_CSS}
[data-pw-ui="usage"] .u-body {
  flex:1; min-height:0; overflow:auto;
  padding:16px 26px 48px;
  display:flex; flex-direction:column; gap:16px;
}
/* A column flex container shrinks its children to fit; these blocks have a
   natural height and must not be squashed to a couple of pixels. */
[data-pw-ui="usage"] .u-body > * { flex:none; }

/* Headline strip: five numbers, one row, divided by rules. */
.u-metrics { display:grid; grid-template-columns:repeat(5, minmax(0,1fr)); border:1px solid var(--color-border); border-radius:10px; background:var(--color-panel); overflow:hidden; }
@media (max-width: 980px) { .u-metrics { grid-template-columns:repeat(3, minmax(0,1fr)); } }
.u-metric { padding:13px 16px; border-right:1px solid var(--color-border); min-width:0; }
.u-metric:last-child { border-right:0; }
.u-metric-label { font:600 9.5px var(--font-ui); letter-spacing:.12em; text-transform:uppercase; color:var(--color-text-dim); }
.u-metric-value { margin-top:5px; font:600 24px/1.1 var(--font-ui); letter-spacing:-.025em; color:var(--color-text); font-variant-numeric:tabular-nums; }
.u-metric-value.good { color:var(--color-success, #1a7f37); }
.u-metric-value.warn { color:var(--color-warning, #9a6700); }
.u-metric-detail { margin-top:5px; font:400 10.5px/1.5 var(--font-ui); color:var(--color-text-muted); }
.u-metric-detail b { font-weight:600; color:var(--color-text); }

/* Chart card. */
.u-card { border:1px solid var(--color-border); border-radius:10px; background:var(--color-panel); padding:14px 16px 10px; }
.u-card-head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:12px; }
.u-tabs { display:inline-flex; gap:2px; padding:2px; border-radius:7px; background:var(--color-code-bg); }
.u-tab { padding:4px 10px; border:0; border-radius:5px; background:transparent; color:var(--color-text-muted); font:500 11px var(--font-ui); cursor:pointer; }
.u-tab:hover { color:var(--color-text); }
.u-tab.on { background:var(--color-panel-raised); color:var(--color-text); box-shadow:0 1px 2px var(--color-shadow); }
.u-chart-body { display:flex; gap:10px; height:180px; }
.u-chart-y { display:flex; flex-direction:column; justify-content:space-between; font:400 9.5px var(--font-ui); color:var(--color-text-dim); text-align:right; min-width:32px; }
.u-bars { flex:1; display:flex; align-items:flex-end; gap:2px; border-bottom:1px solid var(--color-border); }
.u-bar { flex:1; min-height:1px; border-radius:2px 2px 0 0; background:var(--color-accent); opacity:.5; transition:opacity .12s ease; }
.u-bar:hover { opacity:1; }
.u-chart-x { display:flex; justify-content:space-between; margin:5px 0 0 42px; font:400 9.5px var(--font-ui); color:var(--color-text-dim); }

/* Tables. */
.u-section { border:1px solid var(--color-border); border-radius:10px; background:var(--color-panel); padding:13px 16px 6px; }
.u-section-head { display:flex; align-items:baseline; justify-content:space-between; gap:12px; margin-bottom:9px; }
.u-section-head h3 { margin:0; font:600 12.5px var(--font-ui); color:var(--color-text); }
.u-section-note { font:400 10.5px var(--font-ui); color:var(--color-text-dim); }
.u-table { width:100%; border-collapse:collapse; font:400 11.5px var(--font-ui); }
.u-table th { padding:0 10px 7px 0; text-align:left; font:600 9.5px var(--font-ui); letter-spacing:.1em; text-transform:uppercase; color:var(--color-text-dim); border-bottom:1px solid var(--color-border); }
.u-table td { padding:7px 10px 7px 0; border-bottom:1px solid color-mix(in srgb, var(--color-border) 50%, transparent); color:var(--color-text); }
.u-table tr:last-child td { border-bottom:0; }
.u-table .num { text-align:right; padding-right:0; font-variant-numeric:tabular-nums; white-space:nowrap; }
.u-table td.num.good { color:var(--color-success, #1a7f37); }
.u-table td.num.meh { color:var(--color-warning, #9a6700); }
.u-name { font-weight:500; overflow-wrap:anywhere; }
.u-sub { display:block; margin-top:1px; font-size:10px; color:var(--color-text-muted); }

/* Heatmap. */
.u-heat { display:grid; grid-template-rows:repeat(7, 11px); gap:2px; }
.u-cell { border-radius:2px; background:color-mix(in srgb, var(--color-border) 55%, transparent); }
.u-cell.l1 { background:color-mix(in srgb, var(--color-accent) 22%, transparent); }
.u-cell.l2 { background:color-mix(in srgb, var(--color-accent) 42%, transparent); }
.u-cell.l3 { background:color-mix(in srgb, var(--color-accent) 66%, transparent); }
.u-cell.l4 { background:var(--color-accent); }

.u-empty { padding:40px 0; text-align:center; font:400 12px var(--font-ui); color:var(--color-text-muted); }
.u-warn { padding:9px 12px; border:1px solid var(--color-border-strong); border-radius:8px; font:400 11.5px/1.5 var(--font-ui); color:var(--color-text-muted); background:var(--color-panel); }
`;

// --- page -----------------------------------------------------------------

function renderBody(stats, t, view) {
  if (!stats) return `<div class="u-empty">${escapeHtml(t("usage.loading"))}</div>`;
  const { windows, daily, hours, heat, perf, byModel, byProvider, byProject, byThinking, topSessions } = stats;
  if (!windows.all.calls) return `<div class="u-empty">${escapeHtml(t("usage.empty"))}</div>`;

  const total = windows.all;
  const detail = (value) => `<b>${escapeHtml(formatTokens(value))}</b> ${escapeHtml(t("usage.tokens"))}`;
  // `view` is "<axis>:<metric>", so the chart can be asked for days or hours
  // without a second control. Days are the default: a 14-day page with one
  // day of history still shows a readable axis, where 24 hours shows a single
  // bar and looks broken.
  const [axis, metricName] = view.includes(":") ? view.split(":") : ["day", "tokens"];
  const metricKey = metricName === "calls" ? "calls" : metricName === "cost" ? "cost" : "tokens";
  const chartBuckets = axis === "hour" ? hours : daily.map((day) => ({ day: day.day, tokens: day.tokens, cost: day.cost, calls: day.calls ?? 0 }));

  return `
    <div class="u-metrics">
      ${metric({
        label: t("usage.totalTokens"),
        value: formatTokens(total.tokens),
        detail: `${escapeHtml(t("usage.in"))} ${formatTokens(total.input)} · ${escapeHtml(t("usage.out"))} ${formatTokens(total.output)} · ${escapeHtml(t("usage.cached"))} ${formatTokens(total.cacheRead)}`,
      })}
      ${metric({
        label: t("usage.requests"),
        value: String(total.calls),
        detail: `${escapeHtml(t("usage.priced"))} ${total.priced ? escapeHtml(t("usage.estimated")) : "—"}`,
      })}
      ${metric({
        label: t("usage.cost"),
        value: formatCost(total.cost),
        tone: "good",
        detail: escapeHtml(t("usage.effectivePrice")),
      })}
      ${metric({
        label: t("usage.cacheHit"),
        value: `${total.cacheHitRate}%`,
        tone: total.cacheHitRate >= 50 ? "good" : total.cacheHitRate > 0 ? "warn" : "",
        detail: `<span class="u-meter"><i style="width:${Math.min(100, total.cacheHitRate)}%"></i></span>`,
      })}
      ${metric({
        label: t("usage.speed"),
        value: perf.outputPerSecond > 0 ? `${perf.outputPerSecond} tok/s` : "—",
        detail: `${escapeHtml(t("usage.averageTurn"))} ${formatSeconds(perf.averageMs)} · ${perf.samples} ${escapeHtml(t("usage.timed"))}`,
      })}
    </div>

    <section class="u-card">
      <div class="u-card-head">
        <div class="u-tabs" role="tablist">
          ${["tokens", "cost", "calls"]
            .map(
              (key) =>
                `<button class="u-tab${metricName === key ? " on" : ""}" type="button" role="tab" aria-selected="${metricName === key}" data-metric="${key}">${escapeHtml(t(`usage.view.${key}`))}</button>`,
            )
            .join("")}
        </div>
        <div class="u-tabs" role="tablist">
          ${["day", "hour"]
            .map(
              (key) =>
                `<button class="u-tab${axis === key ? " on" : ""}" type="button" role="tab" aria-selected="${axis === key}" data-axis="${key}">${escapeHtml(t(`usage.axis.${key}`))}</button>`,
            )
            .join("")}
        </div>
      </div>
      ${chart(chartBuckets, metricKey, t, axis)}
    </section>

    ${table({ title: t("usage.byModel"), rows: byModel, t })}
    ${table({ title: t("usage.byProvider"), rows: byProvider, t })}
    ${table({
      title: t("usage.byProject"),
      rows: byProject,
      t,
      note: t("usage.projectNote"),
    })}
    ${table({ title: t("usage.byThinking"), rows: byThinking, t })}

    <section class="u-card">
      <div class="u-card-head">
        <h3 class="u-section-head" style="margin:0;border:0;padding:0">${escapeHtml(t("usage.heatmap"))}</h3>
        <span class="u-section-note">${escapeHtml(t("usage.heatmapNote"))}</span>
      </div>
      ${heatmapGrid(heat, t)}
    </section>

    ${table({
      title: t("usage.topSessions"),
      rows: topSessions,
      t,
      label: (row) => stats.sessionLabels?.[row.key] ?? String(row.key).split(/[\\/]/).pop(),
    })}

    <p class="u-section-note">
      ${escapeHtml(t("usage.note"))}
      ${stats.costFromProvider ? "" : ` ${escapeHtml(t("usage.unpriced"))}`}
    </p>
  `;
}

export async function mount(root, api) {
  const t = api.i18n.scope(LOCALES);
  root.dataset.pwUi = "usage";
  let view = "day:tokens";
  let cached;

  root.innerHTML = `
    <style>${USAGE_CSS}</style>
    <div class="pw-page">
      ${pageHeader({
        title: t("usage.title"),
        // Two short lines beat one that wraps on its own: the header measure is
        // 74ch and this sentence is longer than that.
        subtitle: t("usage.subtitleShort"),
        closeLabel: t("usage.close"),
        actions: `<button class="pw-btn" type="button" data-action="refresh">${escapeHtml(t("usage.refresh"))}</button>`,
      })}
      <div class="u-body" data-role="body"><div class="u-empty">${escapeHtml(t("usage.loading"))}</div></div>
    </div>`;

  const body = root.querySelector('[data-role="body"]');
  let disposed = false;

  const paint = () => {
    if (!disposed && body) body.innerHTML = renderBody(cached, t, view);
    for (const tab of body?.querySelectorAll("[data-metric]") ?? []) {
      tab.addEventListener("click", () => {
        const [, current] = view.includes(":") ? view.split(":") : ["day", "tokens"];
        view = `${view.split(":")[0] ?? "day"}:${tab.dataset.metric}`;
        void current;
        // Only the chart depends on the view, but repainting the whole sheet
        // keeps one code path and costs nothing at this size.
        paint();
      });
    }
    for (const tab of body?.querySelectorAll("[data-axis]") ?? []) {
      tab.addEventListener("click", () => {
        const metricNow = view.includes(":") ? view.split(":")[1] : "tokens";
        view = `${tab.dataset.axis}:${metricNow}`;
        paint();
      });
    }
  };

  const load = async (force = false) => {
    try {
      cached = await api.services.agent.usage({ days: 14, force });
      paint();
    } catch (error) {
      if (!disposed && body) {
        body.innerHTML = `<div class="u-empty">${escapeHtml(
          error instanceof Error ? error.message : String(error),
        )}</div>`;
      }
    }
  };

  root.querySelector('[data-action="close"]')?.addEventListener("click", () => api.ui.closeOverlay());
  const refresh = root.querySelector('[data-action="refresh"]');
  refresh?.addEventListener("click", () => {
    refresh.disabled = true;
    void load(true).finally(() => {
      refresh.disabled = false;
    });
  });

  await load();
  return () => {
    disposed = true;
  };
}