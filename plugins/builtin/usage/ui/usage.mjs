import { PAGE_CSS, pageHeader } from "../../shared/page.mjs";
import LOCALES from "./locales.mjs";

/**
 * The usage page.
 *
 * One dense sheet, not a dialog: a range strip, five headline numbers, a chart
 * whose bucket width follows the range, breakdown tables, a year of activity,
 * and the most expensive sessions. Everything above the tables is sized so a
 * 13" window shows the numbers and the chart without scrolling.
 */

const CURRENCY = "$";

/** Money at a precision that matches its size. */
export function formatCost(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return `${CURRENCY}0`;
  // Sub-cent amounts keep four decimals: on a cheap model every row would
  // otherwise read the same and the table would stop ranking anything.
  if (n < 0.01) return `${CURRENCY}${n < 0.0001 ? n.toExponential(1) : n.toFixed(4)}`;
  if (n < 10) return `${CURRENCY}${n.toFixed(2)}`;
  if (n < 1000) return `${CURRENCY}${n.toFixed(n < 100 ? 2 : 0)}`;
  return `${CURRENCY}${(n / 1000).toFixed(1)}k`;
}

/** Tokens read better as 162M than as 162,456,789. */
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

/** Seconds, one decimal below ten so a 3.6s turn is not rounded to 4s. */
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

// --- headline strip -------------------------------------------------------

function metric({ label, value, tone, detail }) {
  return `<div class="u-metric">
    <div class="u-metric-label">${escapeHtml(label)}</div>
    <div class="u-metric-value${tone ? ` ${tone}` : ""}">${escapeHtml(value)}</div>
    <div class="u-metric-detail">${detail}</div>
  </div>`;
}

// --- chart ----------------------------------------------------------------

/**
 * Bars for the selected range.
 *
 * Every bucket in the window is present even when empty: a chart that only
 * draws hours with traffic puts 09:00 next to 16:00 and reads as continuous
 * activity. The x labels are thinned to fit rather than rotated.
 */
function chart(buckets, metricKey, t, bucket) {
  const values = buckets.map((item) => item[metricKey] ?? 0);
  const peak = Math.max(...values, 0);
  const bars = buckets
    .map((item, index) => {
      const value = values[index];
      const height = peak > 0 && value > 0 ? Math.max(2, (value / peak) * 100) : 0;
      const detail =
        metricKey === "cost"
          ? formatCost(item.cost)
          : metricKey === "calls"
            ? t("usage.callsN", { count: item.calls })
            : `${formatTokens(item.tokens)} ${t("usage.tokens")}`;
      return `<span class="u-bar${value > 0 ? " has" : ""}" style="height:${height}%" title="${escapeHtml(
        `${item.day ?? item.label} · ${detail}`,
      )}"></span>`;
    })
    .join("");

  // Show at most eight x labels: enough to orient, few enough to stay readable
  // in a 700px chart.
  const every = Math.max(1, Math.ceil(buckets.length / 8));
  const axis = buckets
    .filter((_, index) => index % every === 0)
    .map((item) => `<span>${escapeHtml(item.label ?? item.day ?? "")}</span>`)
    .join("");

  return `<div class="u-chart-body">
      <div class="u-chart-y"><span>${escapeHtml(formatTokens(peak))}</span><span>0</span></div>
      <div class="u-bars">${bars}</div>
    </div>
    <div class="u-chart-x" data-bucket="${escapeHtml(bucket)}">${axis}</div>`;
}

// --- tables ---------------------------------------------------------------

/**
 * A breakdown table.
 *
 * The cache column disappears when nobody reports cache reads: a column of
 * zeroes reads as "caching is broken" rather than "not offered here".
 */
/**
 * How long the conversation ran, from its first request to its last.
 *
 * Deliberately wall-clock, not the sum of response times: "this session kept me
 * busy for two hours" is a different (and more useful) fact than "the model spent
 * 40 seconds generating".
 */
function formatSpan(ms, t) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return t("usage.span.underMinute");
  if (minutes < 60) return t("usage.span.minutes", { count: minutes });
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0
    ? t("usage.span.hours", { count: hours })
    : t("usage.span.hoursMinutes", { hours, minutes: rest });
}

/** The exact window, for the tooltip. */
function spanTitle(row) {
  if (!row.firstAt) return "";
  const fmt = (at) => new Date(at).toLocaleString();
  return `${fmt(row.firstAt)} → ${fmt(row.lastAt)}`;
}

function table({ title, rows, t, label, labelHtml, note, showSpeed = true, showSpan = false }) {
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
        ${showSpeed ? `<th class="num">${escapeHtml(t("usage.col.speed"))}</th>` : ""}
        ${showSpan ? `<th class="num">${escapeHtml(t("usage.col.span"))}</th>` : ""}
        <th class="num">${escapeHtml(t("usage.col.cost"))}</th>
      </tr></thead>
      <tbody>${rows
        .map(
          (row) => `<tr>
        <td><span class="u-name">${escapeHtml(label ? label(row) : row.key)}</span>${
          labelHtml ? labelHtml(row) : ""
        }${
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
        ${showSpeed ? `<td class="num">${row.outputPerSecond > 0 ? `${row.outputPerSecond}` : "—"}</td>` : ""}
        ${
          showSpan
            ? `<td class="num" title="${escapeHtml(spanTitle(row))}">${
                row.spanMs > 0 ? formatSpan(row.spanMs, t) : "—"
              }</td>`
            : ""
        }
        <td class="num">${formatCost(row.cost)}</td>
      </tr>`,
        )
        .join("")}</tbody>
    </table>
  </section>`;
}

/**
 * Rows for the one breakdown table.
 *
 * A share bar per row because four numeric columns do not show proportions: the
 * whole point of a breakdown is which slice dominates, and that has to be
 * visible before the numbers are read.
 */
function breakdownRows(rows, t, dimension) {
  if (!rows.length) return `<div class="u-empty">${escapeHtml(t("usage.emptyRange"))}</div>`;
  const totalCost = rows.reduce((sum, row) => sum + row.cost, 0);
  const totalTokens = rows.reduce((sum, row) => sum + row.tokens, 0);
  const showCache = rows.some((row) => row.cacheHitRate > 0);
  return `<table class="u-table u-breakdown">
    <thead><tr>
      <th>${escapeHtml(t("usage.col.name"))}</th>
      <th class="share">${escapeHtml(t("usage.col.share"))}</th>
      <th class="num">${escapeHtml(t("usage.col.calls"))}</th>
      <th class="num">${escapeHtml(t("usage.col.tokens"))}</th>
      ${showCache ? `<th class="num">${escapeHtml(t("usage.col.cache"))}</th>` : ""}
      <th class="num">${escapeHtml(t("usage.col.cost"))}</th>
    </tr></thead>
    <tbody>${rows
      .map((row) => {
        const share = totalCost > 0 ? (row.cost / totalCost) * 100 : (totalTokens > 0 ? (row.tokens / totalTokens) * 100 : 0);
        const label = dimension === "project" ? String(row.key) : row.key;
        return `<tr>
        <td><span class="u-name">${escapeHtml(label)}</span>${
          row.sub ? `<span class="u-sub">${escapeHtml(row.sub)}</span>` : ""
        }</td>
        <td class="share"><span class="u-share"><i style="width:${Math.max(1, Math.round(share))}%"></i></span><span class="u-share-pct">${Math.round(share)}%</span></td>
        <td class="num">${row.calls}</td>
        <td class="num">${formatTokens(row.tokens)}</td>
        ${
          showCache
            ? `<td class="num ${row.cacheHitRate >= 50 ? "good" : row.cacheHitRate > 0 ? "meh" : ""}">${
                row.cacheHitRate > 0 ? `${row.cacheHitRate}%` : "—"
              }</td>`
            : ""
        }
        <td class="num">${formatCost(row.cost)}</td>
      </tr>`;
      })
      .join("")}</tbody>
  </table>`;
}

/**
 * The models behind the chart, beside it.
 *
 * A short bar series leaves most of the card empty; this fills that space with
 * the answer the chart raises ("which model is all this"). Capped at five rows
 * plus an "others" line, so a long tail cannot push the chart's own height.
 */
function modelRail(rows, t) {
  if (!rows.length) return "";
  const total = rows.reduce((sum, row) => sum + row.cost, 0);
  const top = rows.slice(0, 5);
  const rest = rows.length - top.length;
  const swatches = ["v1", "v2", "v3", "v4", "v5"];
  return `<aside class="u-rail">
    <div class="u-rail-head">${escapeHtml(t("usage.railTitle"))}</div>
    ${top
      .map((row, index) => {
        const share = total > 0 ? Math.round((row.cost / total) * 100) : 0;
        return `<div class="u-rail-row">
        <span class="u-swatch ${swatches[index]}"></span>
        <span class="u-rail-name" title="${escapeHtml(row.key)}">${escapeHtml(row.key)}</span>
        <span class="u-rail-val">${escapeHtml(formatCost(row.cost))}</span>
        <span class="u-rail-sub">${share}% · ${row.outputPerSecond > 0 ? `${row.outputPerSecond} tok/s` : formatTokens(row.tokens)}</span>
      </div>`;
      })
      .join("")}
    ${rest > 0 ? `<div class="u-rail-more">${escapeHtml(t("usage.railMore", { count: rest }))}</div>` : ""}
  </aside>`;
}

/**
 * Model speed, sorted by throughput.
 *
 * Worth its own table rather than a column in the breakdown: speed is the
 * thing you shop a cheap model on, and sorting the money table by speed would
 * hide which one actually costs more.
 */
function speedTable(rows, t) {
  const usable = rows.filter((row) => row.outputPerSecond > 0);
  if (!usable.length) return "";
  const sorted = [...usable].sort((a, b) => b.outputPerSecond - a.outputPerSecond);
  return `<section class="u-section">
    <div class="u-section-head">
      <h3>${escapeHtml(t("usage.speedTitle"))}</h3>
      <span class="u-section-note">${escapeHtml(t("usage.speedNote"))}</span>
    </div>
    <table class="u-table">
      <thead><tr>
        <th>${escapeHtml(t("usage.col.name"))}</th>
        <th class="num">${escapeHtml(t("usage.col.speed"))} <span class="u-unit">tok/s</span></th>
        <th class="num">${escapeHtml(t("usage.col.latency"))}</th>
        <th class="num">${escapeHtml(t("usage.col.calls"))}</th>
        <th class="num">${escapeHtml(t("usage.col.cost"))}</th>
      </tr></thead>
      <tbody>${sorted
        .map(
          (row) => `<tr>
        <td><span class="u-name">${escapeHtml(row.key)}</span>${
          row.sub ? `<span class="u-sub">${escapeHtml(row.sub)}</span>` : ""
        }</td>
        <td class="num good">${row.outputPerSecond}</td>
        <td class="num">${formatSeconds(row.averageMs)}</td>
        <td class="num">${row.calls}</td>
        <td class="num">${formatCost(row.cost)}</td>
      </tr>`,
        )
        .join("")}</tbody>
    </table>
  </section>`;
}

// --- heatmap --------------------------------------------------------------

/**
 * A year of daily activity, GitHub-style: seven rows (Mon..Sun) and one column
 * per week.
 *
 * Cells are square by construction — the grid's row height is also its column
 * width — because a stretched heatmap stops reading as a calendar. Month
 * labels sit above the columns they start, and the scale legend explains the
 * five levels.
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

  // Month labels: the first column whose Monday falls in a new month.
  const monthDays = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const labels = [];
  let lastMonth = -1;
  for (let column = 0; column < columns; column += 1) {
    const cell = cells.find((item) => item.column === column && item.row === 0);
    if (!cell) continue;
    const month = new Date(`${cell.day}T12:00:00`).getMonth();
    if (month !== lastMonth) {
      labels.push({ column, month });
      lastMonth = month;
    }
  }

  return `<div class="u-heat-wrap">
    <div class="u-heat-months" style="margin-left:28px; grid-template-columns:repeat(${columns}, var(--cell))">
      ${labels
        .map(
          (label) =>
            `<span style="grid-column:${label.column + 1}">${escapeHtml(
              t(`usage.month.${monthDays[label.month]}`),
            )}</span>`,
        )
        .join("")}
    </div>
    <div class="u-heat-body" data-columns="${columns}">
      <div class="u-heat-days">
        <span>${escapeHtml(t("usage.day.mon"))}</span><span></span>
        <span>${escapeHtml(t("usage.day.wed"))}</span><span></span>
        <span>${escapeHtml(t("usage.day.fri"))}</span><span></span>
        <span>${escapeHtml(t("usage.day.sun"))}</span>
      </div>
      <div class="u-heat" style="grid-template-columns:repeat(${columns}, var(--cell))">
        ${cells
          .map(
            (cell) =>
              `<span class="u-cell l${level(cell.tokens)}" style="grid-column:${cell.column + 1};grid-row:${cell.row + 1}" title="${escapeHtml(
                `${cell.day} · ${formatTokens(cell.tokens)} ${t("usage.tokens")} · ${formatCost(cell.cost)}`,
              )}"></span>`,
          )
          .join("")}
      </div>
    </div>
    <div class="u-heat-legend"><span>${escapeHtml(t("usage.less"))}</span>
      <i class="u-cell l0"></i><i class="u-cell l1"></i><i class="u-cell l2"></i><i class="u-cell l3"></i><i class="u-cell l4"></i>
      <span>${escapeHtml(t("usage.more"))}</span></div>
  </div>`;
}

// --- styles ---------------------------------------------------------------

export const USAGE_CSS = `
${PAGE_CSS}
[data-pw-ui="usage"] .u-body {
  flex:1; min-height:0; overflow:auto;
  padding:12px 20px 32px;
  display:flex; flex-direction:column; gap:10px;
}
/* A column flex container shrinks its children to fit; these blocks have a
   natural height and must not be squashed to a couple of pixels. */
[data-pw-ui="usage"] .u-body > * { flex:none; }

/* Range strip. */
.u-ranges { display:flex; align-items:center; gap:2px; padding:2px; border:1px solid var(--color-border); border-radius:8px; background:var(--color-panel); align-self:flex-start; }
.u-range { padding:4px 11px; border:0; border-radius:6px; background:transparent; color:var(--color-text-muted); font:500 11.5px var(--font-ui); cursor:pointer; white-space:nowrap; }
.u-range:hover { color:var(--color-text); }
.u-range.on { background:var(--color-accent); color:var(--color-accent-contrast); font-weight:600; }

/* Headline numbers: five, one row, hairline dividers. */
.u-metrics { display:grid; grid-template-columns:repeat(5, minmax(0,1fr)); border:1px solid var(--color-border); border-radius:9px; background:var(--color-panel); overflow:hidden; }
@media (max-width: 900px) { .u-metrics { grid-template-columns:repeat(3, minmax(0,1fr)); } }
.u-metric { padding:9px 13px; border-right:1px solid var(--color-border); min-width:0; }
.u-metric:last-child { border-right:0; }
.u-metric-label { font:600 9px var(--font-ui); letter-spacing:.12em; text-transform:uppercase; color:var(--color-text-dim); }
.u-metric-value { margin-top:3px; font:600 21px/1.1 var(--font-ui); letter-spacing:-.025em; color:var(--color-text); font-variant-numeric:tabular-nums; }
.u-metric-value.good { color:var(--color-success, #1a7f37); }
.u-metric-value.warn { color:var(--color-warning, #9a6700); }
.u-metric-detail { margin-top:3px; font:400 10px/1.45 var(--font-ui); color:var(--color-text-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.u-meter { display:block; height:3px; border-radius:2px; background:color-mix(in srgb, var(--color-border) 60%, transparent); overflow:hidden; }
.u-meter i { display:block; height:100%; border-radius:2px; background:var(--color-success, #1a7f37); }

/* Cards + chart. */
.u-card { border:1px solid var(--color-border); border-radius:9px; background:var(--color-panel); padding:10px 13px 8px; }
.u-card-head { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:8px; }
.u-tabs { display:inline-flex; gap:2px; padding:2px; border-radius:6px; background:var(--color-code-bg); }
.u-tab { padding:3px 9px; border:0; border-radius:4px; background:transparent; color:var(--color-text-muted); font:500 10.5px var(--font-ui); cursor:pointer; }
.u-tab:hover { color:var(--color-text); }
.u-tab.on { background:var(--color-panel-raised); color:var(--color-text); box-shadow:0 1px 2px var(--color-shadow); }
.u-chart-card { display:flex; gap:16px; align-items:stretch; }
.u-chart-main { flex:1; min-width:0; }
.u-chart-body { display:flex; gap:8px; height:148px; padding-top:10px; box-sizing:border-box; }

/* Right rail: which models the chart is made of. */
.u-rail { width:250px; flex:none; border-left:1px solid var(--color-border); padding-left:14px; display:flex; flex-direction:column; gap:9px; }
@media (max-width: 1000px) { .u-rail { display:none; } }
.u-rail-head { font:600 9px var(--font-ui); letter-spacing:.12em; text-transform:uppercase; color:var(--color-text-dim); margin-bottom:2px; }
.u-rail-row { display:grid; grid-template-columns:8px 1fr auto; grid-template-areas:"dot name val" ". sub sub"; gap:2px 6px; min-width:0; }
.u-rail-row .u-swatch { grid-area:dot; width:8px; height:8px; border-radius:2px; margin-top:3px; background:var(--color-accent); }
.u-swatch.v1 { opacity:1; }
.u-swatch.v2 { opacity:.72; }
.u-swatch.v3 { opacity:.54; }
.u-swatch.v4 { opacity:.38; }
.u-swatch.v5 { opacity:.26; }
.u-rail-name { grid-area:name; font:500 11px var(--font-ui); color:var(--color-text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.u-rail-val { grid-area:val; font:600 11px var(--font-ui); color:var(--color-text); font-variant-numeric:tabular-nums; }
.u-rail-sub { grid-area:sub; font:400 10.5px var(--font-ui); color:var(--color-text-muted); font-variant-numeric:tabular-nums; }
.u-rail-more { font:400 10.5px var(--font-ui); color:var(--color-text-dim); }
.u-chart-y { display:flex; flex-direction:column; justify-content:space-between; font:400 9px var(--font-ui); color:var(--color-text-dim); text-align:right; min-width:30px; }
.u-bars { flex:1; display:flex; align-items:flex-end; justify-content:space-around; gap:2px; border-bottom:1px solid var(--color-border); }
.u-bar { flex:1; max-width:34px; min-height:1px; border-radius:3px 3px 0 0; background:color-mix(in srgb, var(--color-border) 70%, transparent); transition:opacity .12s ease; }
.u-bar.has { background:var(--color-accent); opacity:.62; }
.u-bar:hover { opacity:1; }
.u-chart-x { display:flex; justify-content:space-between; margin:4px 0 0 38px; font:400 9px var(--font-ui); color:var(--color-text-dim); }

/* Tables. */
.u-section { border:1px solid var(--color-border); border-radius:9px; background:var(--color-panel); padding:10px 13px 4px; }
.u-section-head { display:flex; align-items:baseline; justify-content:space-between; gap:10px; margin-bottom:6px; }
.u-section-head h3 { margin:0; font:600 11.5px var(--font-ui); color:var(--color-text); }
.u-section-note { font:400 10px var(--font-ui); color:var(--color-text-dim); }
.u-unit { font-weight:400; letter-spacing:0; text-transform:none; opacity:.7; }
.u-table { width:100%; border-collapse:collapse; font:400 11px var(--font-ui); }
.u-table th { padding:0 9px 5px 0; text-align:left; font:600 9px var(--font-ui); letter-spacing:.1em; text-transform:uppercase; color:var(--color-text-dim); border-bottom:1px solid var(--color-border); }
.u-table td { padding:5px 9px 5px 0; border-bottom:1px solid color-mix(in srgb, var(--color-border) 45%, transparent); color:var(--color-text); }
.u-table tr:last-child td { border-bottom:0; }
.u-table .num { text-align:right; padding-right:0; font-variant-numeric:tabular-nums; white-space:nowrap; }
.u-table td.num.good { color:var(--color-success, #1a7f37); }
.u-table td.num.meh { color:var(--color-warning, #9a6700); }
.u-breakdown .share { width:120px; padding-right:10px; }
.u-share { display:inline-block; width:72px; height:5px; border-radius:3px; background:color-mix(in srgb, var(--color-border) 60%, transparent); overflow:hidden; vertical-align:middle; }
.u-share i { display:block; height:100%; border-radius:3px; background:var(--color-accent); opacity:.75; }
.u-share-pct { margin-left:6px; font:400 10.5px var(--font-ui); color:var(--color-text-muted); font-variant-numeric:tabular-nums; }
.u-name { font-weight:500; overflow-wrap:anywhere; }
.u-sub { display:block; margin-top:1px; font-size:10.5px; color:var(--color-text-muted); }
/* The session's short id: present on every row, quiet on every row. It exists so
   two conversations with the same name can be told apart, not to be read first. */
/* The id is a key, not a word: it needs a gap wide enough that it does not read as
   the tail of the name, and a separator so the eye can skip it. */
.u-key { display:inline-block; margin-left:8px; padding-left:8px; border-left:1px solid var(--color-border);
  font:400 10px var(--font-mono); color:var(--color-text-dim); letter-spacing:.02em; }

/* Heatmap: --cell drives both row height and column width, so cells stay square. */
.u-heat-wrap { --cell:11px; display:flex; flex-direction:column; gap:4px; }
.u-heat-months { display:grid; gap:2px; font:400 9px var(--font-ui); color:var(--color-text-dim); }
.u-heat-months span { grid-row:1; }
.u-heat-body { display:flex; gap:6px; align-items:flex-start; }
.u-heat-body > .u-heat { align-self:stretch; }
.u-heat-days { display:flex; flex-direction:column; gap:2px; font:400 8.5px/var(--cell) var(--font-ui); color:var(--color-text-dim); text-align:right; min-width:22px; }
.u-heat { flex:1; display:grid; grid-template-rows:repeat(7, var(--cell)); grid-auto-columns:var(--cell); gap:3px; min-width:0; justify-content:space-between; }
.u-cell { width:100%; height:var(--cell); border-radius:2px; background:color-mix(in srgb, var(--color-border) 30%, transparent); }
.u-cell.l1 { background:color-mix(in srgb, var(--color-accent) 30%, transparent); }
.u-cell.l2 { background:color-mix(in srgb, var(--color-accent) 52%, transparent); }
.u-cell.l3 { background:color-mix(in srgb, var(--color-accent) 76%, transparent); }
.u-cell.l4 { background:var(--color-accent); }
.u-heat-legend { display:flex; align-items:center; gap:3px; justify-content:flex-end; font:400 10.5px var(--font-ui); color:var(--color-text-dim); }
.u-heat-legend .u-cell { width:10px; height:10px; }

.u-empty { padding:40px 0; text-align:center; font:400 12px var(--font-ui); color:var(--color-text-muted); }
`;

// --- page -----------------------------------------------------------------

function renderBody(stats, t, view, dimension) {
  if (!stats) return `<div class="u-empty">${escapeHtml(t("usage.loading"))}</div>`;
  const { windows, chart: buckets, heat, perf, byModel, byProvider, byProject, byThinking, topSessions, bucket } =
    stats;
  if (!windows.all.calls) return `<div class="u-empty">${escapeHtml(t("usage.empty"))}</div>`;

  const metricName = view.split(":")[1] ?? "tokens";
  const total = windows.all;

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

    <section class="u-card u-chart-card">
      <div class="u-chart-main">
        <div class="u-card-head">
          <div class="u-tabs" role="tablist">
            ${["tokens", "cost", "calls"]
              .map(
                (key) =>
                  `<button class="u-tab${metricName === key ? " on" : ""}" type="button" role="tab" aria-selected="${metricName === key}" data-metric="${key}">${escapeHtml(t(`usage.view.${key}`))}</button>`,
              )
              .join("")}
          </div>
          <span class="u-section-note">${escapeHtml(t(`usage.bucket.${bucket}`))}</span>
        </div>
        ${chart(buckets, metricName, t, bucket)}
      </div>
      ${modelRail(byModel, t)}
    </section>

    ${speedTable(byModel, t)}
    <section class="u-section">
      <div class="u-section-head">
        <div class="u-tabs" role="tablist">
          ${[
            ["model", byModel, t("usage.dim.model")],
            ["provider", byProvider, t("usage.dim.provider")],
            ["project", byProject, t("usage.dim.project")],
            ["thinking", byThinking, t("usage.dim.thinking")],
          ]
            .map(
              ([id, , label]) =>
                `<button class="u-tab${dimension === id ? " on" : ""}" type="button" role="tab" aria-selected="${dimension === id}" data-dimension="${id}">${escapeHtml(label)}</button>`,
            )
            .join("")}
        </div>
        <span class="u-section-note">${escapeHtml(t("usage.dimNote"))}</span>
      </div>
      ${breakdownRows(dimension === "model" ? byModel : dimension === "provider" ? byProvider : dimension === "project" ? byProject : byThinking, t, dimension)}
    </section>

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
      // The id is what separates two rows that share a name; without it the table
      // shows what looks like the same conversation six times. It sits after the
      // name, muted, the way a git short hash sits after a commit subject.
      labelHtml: (row) => {
        const key = stats.sessionKeys?.[row.key];
        return key ? `<span class="u-key">${escapeHtml(key)}</span>` : "";
      },
      showSpeed: false,
      showSpan: true,
    })}

    <p class="u-section-note">${escapeHtml(t("usage.note"))}${
      stats.costFromProvider ? "" : ` ${escapeHtml(t("usage.unpriced"))}`
    }</p>
  `;
}

export async function mount(root, api) {
  const t = api.i18n.scope(LOCALES);
  root.dataset.pwUi = "usage";
  let view = "day:tokens";
  let range = "7d";
  let dimension = "model";
  let cached;

  root.innerHTML = `
    <style>${USAGE_CSS}</style>
    <div class="pw-page">
      ${pageHeader({
        title: t("usage.title"),
        subtitle: t("usage.subtitleShort"),
        closeLabel: t("usage.close"),
        actions: `<button class="pw-btn" type="button" data-action="refresh">${escapeHtml(t("usage.refresh"))}</button>`,
      })}
      <div class="u-body" data-role="body"></div>
    </div>`;

  const body = root.querySelector('[data-role="body"]');

  /**
   * Sizes the heatmap cells so they are square *and* fill the card.
   *
   * CSS alone cannot do both: `1fr` columns stretch to the width but the row
   * height stays fixed (cells become rectangles), and a fixed cell size keeps
   * them square but leaves the calendar hugging the left edge. Measuring the
   * grid is the only way to get (width - gaps) / columns.
   */
  const sizeHeatmap = () => {
    const wrap = body?.querySelector(".u-heat-wrap");
    const grid = body?.querySelector(".u-heat");
    const row = body?.querySelector(".u-heat-body");
    if (!wrap || !grid || !row) return;
    const columns = Number(row.dataset.columns) || 0;
    if (columns <= 0) return;
    const gap = 3;
    // The weekday gutter is a fixed 22px plus the 6px gap.
    const available = grid.clientWidth;
    if (available <= 0) return;
    const cell = Math.floor((available - gap * (columns - 1)) / columns);
    if (cell > 0) wrap.style.setProperty("--cell", `${cell}px`);
  };

  const rangesBar = () => `<div class="u-ranges" role="tablist">
    ${["today", "24h", "7d", "30d", "all"]
      .map(
        (id) =>
          `<button class="u-range${range === id ? " on" : ""}" type="button" role="tab" aria-selected="${range === id}" data-range="${id}">${escapeHtml(t(`usage.range.${id}`))}</button>`,
      )
      .join("")}
  </div>`;

  let disposed = false;

  const paint = () => {
    if (disposed || !body) return;
    body.innerHTML = rangesBar() + renderBody(cached, t, view, dimension);

    for (const tab of body.querySelectorAll("[data-range]")) {
      tab.addEventListener("click", () => {
        if (range === tab.dataset.range) return;
        range = tab.dataset.range;
        // The bucket width changes with the range, so the chart metric resets
        // to a form both axes agree on.
        view = `${cached?.bucket ?? "day"}:${view.split(":")[1] ?? "tokens"}`;
        void load();
      });
    }
    // Layout is done; measure before the first frame the user sees.
    requestAnimationFrame(sizeHeatmap);
    for (const tab of body.querySelectorAll("[data-dimension]")) {
      tab.addEventListener("click", () => {
        dimension = tab.dataset.dimension;
        paint();
      });
    }
    for (const tab of body.querySelectorAll("[data-metric]")) {
      tab.addEventListener("click", () => {
        view = `${view.split(":")[0]}:${tab.dataset.metric}`;
        paint();
      });
    }
  };

  const load = async (force = false) => {
    try {
      cached = await api.services.agent.usage({ range, force });
      view = `${cached?.bucket ?? "day"}:${view.split(":")[1] ?? "tokens"}`;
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