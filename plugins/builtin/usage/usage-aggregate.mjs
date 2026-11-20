/**
 * Aggregates token usage and cost out of Pi's session files.
 *
 * Every completed assistant message in a `.jsonl` carries its own usage block,
 * so the whole billing history is already on disk — no instrumentation needed.
 * This module only reads and adds up; the JSONL parsing stays in the caller so
 * this file can be tested without touching a filesystem.
 *
 * Kept free of Electron and Pi imports.
 */

/**
 * One usage record, as it appears on a session entry.
 *
 * @typedef {object} UsageSample
 * @property {number} at            Milliseconds since epoch.
 * @property {string} [provider]
 * @property {string} [model]
 * @property {string} [cwd]         Working directory the session belonged to.
 * @property {string} [session]     Session file this sample came from.
 * @property {number} input
 * @property {number} output
 * @property {number} cacheRead
 * @property {number} cacheWrite
 * @property {number} cost          Charged for this sample, when priced.
 * @property {boolean} priced       Whether the record carried a price at all.
 */

const ZERO = {
  calls: 0,
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  tokens: 0,
  cost: 0,
  cacheHitRate: 0,
  priced: false,
};

/**
 * Adds one sample into a running total. `cacheHitRate` is recomputed at the end
 * rather than accumulated, because it is a ratio of two sums.
 */
function accumulate(totals, sample) {
  return {
    calls: totals.calls + 1,
    input: totals.input + sample.input,
    output: totals.output + sample.output,
    cacheRead: totals.cacheRead + sample.cacheRead,
    cacheWrite: totals.cacheWrite + sample.cacheWrite,
    tokens: totals.tokens + sample.input + sample.output + sample.cacheRead + sample.cacheWrite,
    cost: totals.cost + sample.cost,
    cacheHitRate: 0,
    priced: totals.priced || sample.priced,
  };
}

/** Fills in the ratios that cannot be accumulated. */
function finish(totals) {
  const promptTokens = totals.input + totals.cacheRead;
  return {
    ...totals,
    // Rounded to a tenth of a percent: the raw ratio jitters on every turn and
    // the extra digits are noise at this sample size.
    cacheHitRate:
      promptTokens > 0 ? Math.round((totals.cacheRead / promptTokens) * 1000) / 10 : 0,
  };
}

export function summarize(samples) {
  return finish(samples.reduce(accumulate, ZERO));
}

/** Groups samples by a key, returning the largest cost first then the largest token count. */
export function groupBy(
  samples,
  key,
  sub,
) {
  const buckets = new Map();
  for (const sample of samples) {
    const id = key(sample);
    if (!id) continue;
    const existing = buckets.get(id);
    if (existing) {
      existing.totals = accumulate(existing.totals, sample);
    } else {
      buckets.set(id, { totals: accumulate(ZERO, sample), sub: sub?.(sample) });
    }
  }
  return [...buckets.entries()]
    .map(([id, bucket]) => ({
      key: id,
      ...finish(bucket.totals),
      ...(bucket.sub ? { sub: bucket.sub } : {}),
    }))
    .sort((a, b) => b.cost - a.cost || b.tokens - a.tokens || a.key.localeCompare(b.key));
}

/**
 * Local calendar day key (`2026-11-21`).
 *
 * Days are bucketed in local time on purpose: "how much did I spend today" is a
 * question about the user's day, and a UTC boundary would move the answer by
 * hours for anyone not on UTC.
 */
export function dayKey(at) {
  const date = new Date(at);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Start of the local day, `daysAgo` days back. */
export function startOfLocalDay(now, daysAgo = 0) {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - daysAgo);
  return date.getTime();
}

/**
 * Start of the week (Monday) and of the month, both local.
 *
 * Monday matches how the rest of the app labels weeks and what a Chinese user
 * expects by default; a Sunday start would disagree with every calendar they
 * have open.
 */
export function startOfLocalWeek(now) {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  const weekday = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - weekday);
  return date.getTime();
}

export function startOfLocalMonth(now) {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  date.setDate(1);
  return date.getTime();
}

/** Splits samples into the windows the page shows. */
export function windowTotals(
  samples,
  now = Date.now(),
) {
  const dayStart = startOfLocalDay(now);
  const weekStart = startOfLocalWeek(now);
  const monthStart = startOfLocalMonth(now);
  const inWindow = (from) => samples.filter((sample) => sample.at >= from);
  return {
    today: summarize(inWindow(dayStart)),
    week: summarize(inWindow(weekStart)),
    month: summarize(inWindow(monthStart)),
    all: summarize(samples),
  };
}

/**
 * Daily cost/token series for the last `days` days, oldest first.
 *
 * Empty days are included: a gap in a bar chart reads as missing data, and the
 * point of the chart is that some days are expensive and most are not.
 */
export function dailySeries(
  samples,
  days = 14,
  now = Date.now(),
) {
  const byDay = new Map();
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = dayKey(startOfLocalDay(now, offset));
    byDay.set(day, { tokens: 0, cost: 0 });
  }
  for (const sample of samples) {
    const day = dayKey(sample.at);
    const slot = byDay.get(day);
    if (!slot) continue;
    slot.tokens += sample.input + sample.output + sample.cacheRead + sample.cacheWrite;
    slot.cost += sample.cost;
  }
  return [...byDay.entries()].map(([day, value]) => ({ day, ...value }));
}

/**
 * Turns a raw `usage` object from a session entry into a sample.
 *
 * Older session files and fixtures may lack fields; anything unparseable is
 * dropped rather than counted as zero so a malformed row cannot inflate the
 * number of calls.
 */
export function toSample(usage, meta) {
  if (!usage || typeof usage !== "object") return undefined;
  const raw = usage;
  const num = (value) => {
    const n = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""));
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  const input = num(raw.input);
  const output = num(raw.output);
  const cacheRead = num(raw.cacheRead);
  const cacheWrite = num(raw.cacheWrite);
  if (input === 0 && output === 0 && cacheRead === 0 && cacheWrite === 0) return undefined;

  const costBlock = raw.cost;
  const priced = typeof costBlock === "object" && costBlock !== null;
  const cost = priced
    ? num(costBlock.total) ||
      // Pi sometimes reports the four components without a total.
      num(costBlock.input) +
        num(costBlock.output) +
        num(costBlock.cacheRead) +
        num(costBlock.cacheWrite)
    : 0;

  return {
    at: meta.at,
    ...(meta.provider ? { provider: meta.provider } : {}),
    ...(meta.model ? { model: meta.model } : {}),
    ...(meta.cwd ? { cwd: meta.cwd } : {}),
    ...(meta.session ? { session: meta.session } : {}),
    input,
    output,
    cacheRead,
    cacheWrite,
    cost,
    priced,
  };
}