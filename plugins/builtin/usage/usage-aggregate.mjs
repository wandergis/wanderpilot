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
  durationMs: 0,
  timedCalls: 0,
  firstAt: 0,
  lastAt: 0,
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
    // Carried through so a grouped row can report its own throughput; a row
    // that only summed tokens could never show a speed.
    durationMs: totals.durationMs + (typeof sample.durationMs === "number" ? sample.durationMs : 0),
    timedCalls: totals.timedCalls + (typeof sample.durationMs === "number" ? 1 : 0),
    // When the first and last request in this group happened. A session row that
    // only summed tokens could not say how long the conversation took, which is
    // often the more interesting number when the tokens are all cached.
    firstAt: totals.firstAt === 0 ? sample.at : Math.min(totals.firstAt, sample.at),
    lastAt: Math.max(totals.lastAt, sample.at),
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
    /** Output tokens per second over the calls that were timed. */
    outputPerSecond:
      totals.durationMs > 0
        ? Math.round((totals.output / totals.durationMs) * 1000 * 10) / 10
        : 0,
    averageMs: totals.timedCalls > 0 ? Math.round(totals.durationMs / totals.timedCalls) : 0,
    /** Wall-clock span from the first request to the last, in ms. */
    spanMs: totals.firstAt > 0 ? Math.max(0, totals.lastAt - totals.firstAt) : 0,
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
    byDay.set(day, { tokens: 0, cost: 0, calls: 0 });
  }
  for (const sample of samples) {
    const day = dayKey(sample.at);
    const slot = byDay.get(day);
    if (!slot) continue;
    slot.tokens += sample.input + sample.output + sample.cacheRead + sample.cacheWrite;
    slot.cost += sample.cost;
    slot.calls += 1;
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
/**
 * Reads one assistant message into a sample.
 *
 * `meta` carries what the usage block itself does not: which model answered,
 * how long it took, and whether the money figure came from the provider or was
 * computed locally. `durationMs` is what makes throughput and latency possible
 * at all — it is the only timing the session files record.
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

  const reasoning = num(raw.reasoning);
  const duration = typeof meta.durationMs === "number" && meta.durationMs >= 0
    ? meta.durationMs
    : undefined;

  return {
    at: meta.at,
    ...(meta.provider ? { provider: meta.provider } : {}),
    ...(meta.model ? { model: meta.model } : {}),
    ...(meta.cwd ? { cwd: meta.cwd } : {}),
    ...(meta.session ? { session: meta.session } : {}),
    ...(meta.requestId ? { requestId: meta.requestId } : {}),
    ...(meta.thinking ? { thinking: meta.thinking } : {}),
    // Carried on every sample so the label survives the scan cache: the cache stores
    // samples, not file text, and the top-sessions table needs a name.
    ...(meta.userText ? { userText: meta.userText } : {}),
    ...(meta.sessionName ? { sessionName: meta.sessionName } : {}),
    input,
    output,
    cacheRead,
    cacheWrite,
    reasoning,
    ...(duration !== undefined ? { durationMs: duration } : {}),
    cost,
    priced,
    // Pi sets this when the provider itself reported the charge; otherwise the
    // number is our own estimate and the page says so.
    fromProvider: raw.cost && raw.cost.totalFromProvider === true,
  };
}
/**
 * Throughput and latency, which need `durationMs` and therefore only exist for
 * messages the engine timed.
 *
 * Tokens/sec is output tokens over the whole response, which is what the user
 * experiences; dividing by time-to-first-token instead would flatter the number.
 */
export function performance(samples) {
  const timed = samples.filter((sample) => typeof sample.durationMs === "number" && sample.durationMs > 0);
  if (!timed.length) {
    return { samples: 0, outputPerSecond: 0, averageMs: 0, totalSeconds: 0 };
  }
  let output = 0;
  let ms = 0;
  for (const sample of timed) {
    output += sample.output;
    ms += sample.durationMs;
  }
  return {
    samples: timed.length,
    outputPerSecond: ms > 0 ? Math.round((output / ms) * 1000 * 10) / 10 : 0,
    averageMs: Math.round(ms / timed.length),
    totalSeconds: Math.round(ms / 1000),
  };
}

/**
 * Adds the fields a row needs that are ratios rather than sums.
 *
 * Kept separate from `summarize` so the totals stay a plain addition of what is
 * on disk; these are derived and a caller may not want them.
 */
export function withRates(totals, samples) {
  const perf = performance(samples);
  const promptTokens = totals.input + totals.cacheRead;
  return {
    ...totals,
    promptTokens,
    outputPerSecond: perf.outputPerSecond,
    averageMs: perf.averageMs,
    timedSamples: perf.samples,
  };
}

/**
 * Groups samples into the hour-of-day histogram the chart shows.
 *
 * `hours` buckets from 00:00 local, each with its token count and cost, so the
 * chart answers "when do I actually work" rather than only "how much".
 */
export function hourBuckets(samples) {
  const buckets = Array.from({ length: 24 }, (_, hour) => ({ hour, tokens: 0, cost: 0, calls: 0 }));
  for (const sample of samples) {
    const hour = new Date(sample.at).getHours();
    const bucket = buckets[hour];
    if (!bucket) continue;
    bucket.tokens += sample.input + sample.output + sample.cacheRead + sample.cacheWrite;
    bucket.cost += sample.cost;
    bucket.calls += 1;
  }
  return buckets;
}

/**
 * A per-day heatmap of the last `weeks` weeks, laid out like GitHub's: rows are
 * weekdays (Monday first) and columns are weeks.
 */
export function heatmap(samples, weeks = 12, now = Date.now()) {
  const byDay = new Map();
  for (const sample of samples) {
    const day = dayKey(sample.at);
    const slot = byDay.get(day) ?? { tokens: 0, cost: 0, calls: 0 };
    slot.tokens += sample.input + sample.output + sample.cacheRead + sample.cacheWrite;
    slot.cost += sample.cost;
    slot.calls += 1;
    byDay.set(day, slot);
  }

  // Column 0 is the week containing the earliest day shown, so the grid is a
  // rectangle even when the first week is partial.
  const endOfWeek = startOfLocalWeek(now) + 6 * 24 * 60 * 60 * 1000;
  const start = endOfWeek - (weeks * 7 - 1) * 24 * 60 * 60 * 1000;
  const cells = [];
  for (let offset = 0; offset < weeks * 7; offset += 1) {
    const at = start + offset * 24 * 60 * 60 * 1000;
    const day = dayKey(at);
    const slot = byDay.get(day);
    cells.push({
      day,
      column: Math.floor(offset / 7),
      row: offset % 7,
      tokens: slot?.tokens ?? 0,
      cost: slot?.cost ?? 0,
      calls: slot?.calls ?? 0,
    });
  }
  return cells;
}

/**
 * The time ranges the page offers.
 *
 * Defined once because every part of the page has to agree: the headline
 * numbers, the chart's bucket width and the heatmap all answer "in this
 * range", and a range that only some of them honoured would make the numbers
 * contradict each other on screen.
 *
 * `hours` is what decides the bucket width: a single day is shown by hour, a
 * month by day. That choice is what makes the chart readable at every range —
 * 24 buckets for 24 hours, 30 for 30 days, and never 720 bars.
 */
export const RANGES = [
  { id: "today", hours: 24, bucket: "hour", labelKey: "usage.range.today" },
  { id: "24h", hours: 24, bucket: "hour", labelKey: "usage.range.24h" },
  { id: "7d", hours: 24 * 7, bucket: "day", labelKey: "usage.range.7d" },
  { id: "30d", hours: 24 * 30, bucket: "day", labelKey: "usage.range.30d" },
  { id: "all", hours: 0, bucket: "day", labelKey: "usage.range.all" },
];

export function findRange(id) {
  return RANGES.find((range) => range.id === id) ?? RANGES[2];
}

/**
 * Narrows samples to a range.
 *
 * `today` starts at local midnight while `24h` is a rolling window, so the two
 * genuinely differ in the morning: "today" answers "what have I spent today",
 * "24h" answers "in the last day". Treating them as synonyms would make one of
 * the two buttons lie.
 */
export function withinRange(samples, rangeId, now = Date.now()) {
  const range = findRange(rangeId);
  if (range.hours === 0) {
    return { samples, bucket: range.bucket, from: undefined };
  }
  const from =
    range.id === "today" ? startOfLocalDay(now) : now - range.hours * 60 * 60 * 1000;
  return {
    samples: samples.filter((sample) => sample.at >= from),
    bucket: range.bucket,
    from,
  };
}

/**
 * Buckets samples for the chart at the range's own granularity.
 *
 * Every bucket in the window is present even when empty, so the x axis keeps a
 * stable width: a chart that only draws the hours that had traffic puts 09:00
 * next to 16:00 and misreads as continuous activity.
 */
export function chartBuckets(samples, rangeId, now = Date.now()) {
  const range = findRange(rangeId);
  if (range.bucket === "hour") {
    const isToday = rangeId === "today";
    const end = now;
    const start = isToday ? startOfLocalDay(now) : now - 24 * 60 * 60 * 1000;
    // Bucket by local hour for "today" (the axis reads 00:00..23:00) and by
    // rolling hour for "24h" (the axis reads -24h..now).
    const slots = [];
    if (isToday) {
      for (let hour = 0; hour < 24; hour += 1) {
        slots.push({ key: String(hour).padStart(2, "0") + ":00", from: startOfLocalDay(now) + hour * 3600_000, to: startOfLocalDay(now) + (hour + 1) * 3600_000 });
      }
    } else {
      const startOfHour = Math.floor(now / 3600_000) * 3600_000;
      for (let offset = 23; offset >= 0; offset -= 1) {
        const at = startOfHour - offset * 3600_000;
        const date = new Date(at);
        slots.push({
          key: `${String(date.getHours()).padStart(2, "0")}:00`,
          from: at,
          to: at + 3600_000,
        });
      }
    }
    void end;
    return slots.map((slot) => {
      const inSlot = samples.filter((sample) => sample.at >= slot.from && sample.at < slot.to);
      const total = summarize(inSlot);
      return { label: slot.key, tokens: total.tokens, cost: total.cost, calls: total.calls };
    });
  }

  const days = range.hours === 0 ? 365 : Math.round(range.hours / 24);
  return dailySeries(samples, days, now).map((day) => ({
    label: day.day.slice(5),
    day: day.day,
    tokens: day.tokens,
    cost: day.cost,
    calls: day.calls,
  }));
}
