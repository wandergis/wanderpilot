import { PAGE_CSS, pageHeader } from "../../shared/page.mjs";
import LOCALES from "./locales.mjs";

const CURRENCY_SYMBOL = "$";

/**
 * Money is shown to the cent below $10 and to the dollar above it.
 *
 * A usage page that prints `$0.0023` for every row is unreadable at a glance,
 * and the fourth decimal never changes a decision; but a `$0` for a real charge
 * is worse, so anything under a cent gets `<1¢` rather than rounding away.
 */
export function formatCost(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return `${CURRENCY_SYMBOL}0`;
  // Below a cent every row would otherwise collapse to the same "<1¢", which
  // hides the ranking the table exists to show. Four decimals keeps the
  // ordering visible for cheap models.
  if (n < 0.01) {
    return `${CURRENCY_SYMBOL}${n < 0.0001 ? n.toExponential(1) : n.toFixed(4)}`;
  }
  if (n < 10) return `${CURRENCY_SYMBOL}${n.toFixed(2)}`;
  if (n < 1000) return `${CURRENCY_SYMBOL}${n.toFixed(n < 100 ? 2 : 0)}`;
  return `${CURRENCY_SYMBOL}${(n / 1000).toFixed(1)}k`;
}

/** Token counts read better as 1.2M than 1,234,567. */
export function formatTokens(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `${m >= 10 ? Math.round(m) : m.toFixed(1)}M`;
  }
  if (n >= 1000) {
    const k = n / 1000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(k < 10 ? 1 : 0)}k`;
  }
  return String(Math.round(n));
}

const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/**
 * A sparkline for the daily series.
 *
 * Drawn as bars rather than a line: most days are zero, and a line would imply
 * a continuity between them that the data does not have.
 */
function renderBars(series, metric) {
  if (!series.length) return "";
  const values = series.map((day) => (metric === "cost" ? day.cost : day.tokens));
  const peak = Math.max(...values, 0);
  const width = 100 / series.length;
  return `<div class="us-bars" role="img">${series
    .map((day, index) => {
      const value = values[index];
      // A non-zero day always shows at least 6% so a $0.0004 day is visible.
      const height = peak > 0 && value > 0 ? Math.max(6, (value / peak) * 100) : 0;
      const label =
        metric === "cost"
          ? `${day.day} · ${formatCost(day.cost)}`
          : `${day.day} · ${formatTokens(day.tokens)} tokens`;
      return `<span class="us-bar" style="left:${index * width}%;width:${width}%" title="${escapeHtml(label)}"><i style="height:${height}%"></i></span>`;
    })
    .join("")}</div>`;
}

function renderStat(label, value, hint) {
  return `<div class="us-stat">
    <div class="us-stat-label">${escapeHtml(label)}</div>
    <div class="us-stat-value">${escapeHtml(value)}</div>
    ${hint ? `<div class="us-stat-hint">${escapeHtml(hint)}</div>` : ""}
  </div>`;
}

/**
 * One breakdown table.
 *
 * The cache column only appears when at least one row has a hit rate to show:
 * on a provider that does not report cache reads, a column of zeroes reads as
 * "caching is broken" rather than "caching is not offered here".
 */
function renderTable(title, rows, t, options = {}) {
  if (!rows.length) return "";
  const showCache = rows.some((row) => row.cacheHitRate > 0);
  return `<section class="us-section">
    <div class="us-section-title">${escapeHtml(title)}</div>
    <table class="us-table">
      <thead>
        <tr>
          <th>${escapeHtml(t("usage.col.name"))}</th>
          <th class="num">${escapeHtml(t("usage.col.calls"))}</th>
          <th class="num">${escapeHtml(t("usage.col.tokens"))}</th>
          ${showCache ? `<th class="num">${escapeHtml(t("usage.col.cache"))}</th>` : ""}
          <th class="num">${escapeHtml(t("usage.col.cost"))}</th>
        </tr>
      </thead>
      <tbody>${rows
        .map(
          (row) => `<tr>
        <td>
          <span class="us-row-name">${escapeHtml(options.label ? options.label(row) : row.key)}</span>
          ${row.sub ? `<span class="us-row-sub">${escapeHtml(row.sub)}</span>` : ""}
        </td>
        <td class="num">${row.calls}</td>
        <td class="num">${formatTokens(row.tokens)}</td>
        ${showCache ? `<td class="num ${row.cacheHitRate >= 50 ? "good" : row.cacheHitRate > 0 ? "meh" : ""}">${row.cacheHitRate}%</td>` : ""}
        <td class="num">${formatCost(row.cost)}</td>
      </tr>`,
        )
        .join("")}</tbody>
    </table>
  </section>`;
}

export const USAGE_CSS = `
${PAGE_CSS}
.us-body { flex:1; min-height:0; overflow:auto; padding:18px 26px 40px; }
.us-stats { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:12px; margin-bottom:20px; }
@media (max-width: 720px) { .us-stats { grid-template-columns:repeat(2, minmax(0, 1fr)); } }
.us-stat { padding:12px 14px; border:1px solid var(--color-border); border-radius:9px; background:var(--color-panel); }
.us-stat-label { font:600 9.5px var(--font-ui); letter-spacing:.12em; text-transform:uppercase; color:var(--color-text-dim); }
.us-stat-value { margin-top:6px; font:600 22px/1.15 var(--font-ui); letter-spacing:-.02em; color:var(--color-text); font-variant-numeric:tabular-nums; }
.us-stat-hint { margin-top:4px; font:400 11px var(--font-ui); color:var(--color-text-muted); }
.us-chart { margin-bottom:22px; }
.us-chart-head { display:flex; align-items:baseline; justify-content:space-between; gap:12px; margin-bottom:8px; }
.us-chart-title { font:600 12.5px var(--font-ui); color:var(--color-text); }
.us-chart-peak { font:400 11px var(--font-ui); color:var(--color-text-muted); font-variant-numeric:tabular-nums; }
.us-bars { position:relative; height:80px; border-bottom:1px solid var(--color-border); }
.us-bar { position:absolute; bottom:0; height:100%; display:flex; align-items:flex-end; padding:0 1px; box-sizing:border-box; }
.us-bar i { display:block; width:100%; border-radius:2px 2px 0 0; background:var(--color-accent); opacity:.55; }
.us-bar:hover i { opacity:1; }
.us-axis { display:flex; justify-content:space-between; margin-top:5px; font:400 10px var(--font-ui); color:var(--color-text-dim); }
.us-section { margin-bottom:24px; }
.us-section-title { margin-bottom:9px; font:600 12.5px var(--font-ui); color:var(--color-text); }
.us-table { width:100%; border-collapse:collapse; font:400 11.5px var(--font-ui); }
.us-table th { padding:0 10px 7px 0; text-align:left; font:600 9.5px var(--font-ui); letter-spacing:.1em; text-transform:uppercase; color:var(--color-text-dim); border-bottom:1px solid var(--color-border); }
.us-table td { padding:8px 10px 8px 0; border-bottom:1px solid color-mix(in srgb, var(--color-border) 55%, transparent); color:var(--color-text); vertical-align:top; }
.us-table .num { text-align:right; padding-right:0; font-variant-numeric:tabular-nums; white-space:nowrap; }
.us-table td.num.good { color:var(--color-success, #1a7f37); }
.us-table td.num.meh { color:var(--color-warning, #9a6700); }
.us-row-name { font-weight:500; overflow-wrap:anywhere; }
.us-row-sub { display:block; margin-top:2px; font-size:10px; color:var(--color-text-muted); }
.us-empty { padding:30px 0; text-align:center; font:400 12px var(--font-ui); color:var(--color-text-muted); }
.us-note { margin-top:-12px; font:400 10.5px/1.6 var(--font-ui); color:var(--color-text-dim); }
`;

/** Fills the page with the stats payload from the host. */
function renderBody(stats, t) {
  if (!stats) return `<div class="us-empty">${escapeHtml(t("usage.loading"))}</div>`;
  const { windows, daily, byModel, byProject, byProvider, topSessions, sessionLabels } = stats;
  if (!windows.all.calls) {
    return `<div class="us-empty">${escapeHtml(t("usage.empty"))}</div>`;
  }
  const unpriced = !windows.all.priced;
  const peakCost = Math.max(...daily.map((day) => day.cost), 0);

  return `
    ${unpriced ? `<div class="us-warn">${escapeHtml(t("usage.unpriced"))}</div>` : ""}
    <div class="us-stats">
      ${renderStat(t("usage.today"), formatCost(windows.today.cost), `${formatTokens(windows.today.tokens)} ${escapeHtml(t("usage.tokens"))}`)}
      ${renderStat(t("usage.week"), formatCost(windows.week.cost), `${formatTokens(windows.week.tokens)} ${escapeHtml(t("usage.tokens"))}`)}
      ${renderStat(t("usage.month"), formatCost(windows.month.cost), `${formatTokens(windows.month.tokens)} ${escapeHtml(t("usage.tokens"))}`)}
      ${renderStat(t("usage.allTime"), formatCost(windows.all.cost), t("usage.calls", { count: windows.all.calls }))}
    </div>
    <section class="us-chart">
      <div class="us-chart-head">
        <span class="us-chart-title">${escapeHtml(t("usage.daily"))}</span>
        <span class="us-chart-peak">${escapeHtml(t("usage.peak", { value: formatCost(peakCost) }))}</span>
      </div>
      ${renderBars(daily, "cost")}
      <div class="us-axis"><span>${escapeHtml(daily[0]?.day ?? "")}</span><span>${escapeHtml(daily.at(-1)?.day ?? "")}</span></div>
    </section>
    ${renderTable(t("usage.byModel"), byModel, t)}
    ${renderTable(t("usage.byProvider"), byProvider, t)}
    ${renderTable(t("usage.byProject"), byProject, t)}
    ${renderTable(t("usage.topSessions"), topSessions, t, {
      label: (row) => sessionLabels?.[row.key] ?? String(row.key).split(/[\\/]/).pop(),
    })}
    <p class="us-note">${escapeHtml(t("usage.note"))}</p>
  `;
}

export async function mount(root, api) {
  const t = api.i18n.scope(LOCALES);
  root.dataset.pwUi = "usage";
  root.innerHTML = `
    <style>${USAGE_CSS}</style>
    <div class="pw-page">
      ${pageHeader({
        title: t("usage.title"),
        subtitle: t("usage.subtitle"),
        closeLabel: t("usage.close"),
        actions: `<button class="pw-btn" type="button" data-action="refresh">${escapeHtml(t("usage.refresh"))}</button>`,
      })}
      <div class="us-body" data-role="body"><div class="us-empty">${escapeHtml(t("usage.loading"))}</div></div>
    </div>
  `;
  const body = root.querySelector('[data-role="body"]');
  let disposed = false;

  const load = async (force = false) => {
    try {
      const stats = await api.services.agent.usage({ days: 14, force });
      if (!disposed && body) {
        // The warning block is styled by the page CSS, so it is safe to inject
        // the full fragment at once.
        body.innerHTML = renderBody(stats, t) + `<style>.us-warn{ margin:0 0 14px; padding:8px 11px; border:1px solid var(--color-border-strong); border-radius:7px; font:400 11.5px/1.5 var(--font-ui); color:var(--color-text-muted); background:var(--color-panel); }</style>`;
      }
    } catch (error) {
      if (!disposed && body) {
        body.innerHTML = `<div class="us-empty">${escapeHtml(
          error instanceof Error ? error.message : String(error),
        )}</div>`;
      }
    }
  };

  root.querySelector('[data-action="close"]')?.addEventListener("click", () => api.ui.closeOverlay());

  // The numbers change as turns complete, so the page offers a refresh.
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