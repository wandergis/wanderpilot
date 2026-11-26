/**
 * Types for the usage aggregator.
 *
 * The module itself ships as plain ESM so the plugin bundle can consume it
 * without a build step; this declaration is what lets the Electron main process
 * import the same file with full checking instead of `any`.
 */

export interface UsageSample {
  at: number;
  provider?: string;
  model?: string;
  cwd?: string;
  session?: string;
  requestId?: string;
  thinking?: string;
  /** First user message in the session. */
  userText?: string;
  /** Pi's stored session name, set from the first exchange. */
  sessionName?: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  durationMs?: number;
  cost: number;
  priced: boolean;
  fromProvider: boolean;
}

export interface UsageTotals {
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  tokens: number;
  cost: number;
  cacheHitRate: number;
  priced: boolean;
}

export interface UsageBucket extends UsageTotals {
  key: string;
  sub?: string;
  /** Output tokens per second over the calls in this bucket that were timed. */
  outputPerSecond: number;
  averageMs: number;
}

export interface UsageWindows {
  today: UsageTotals;
  week: UsageTotals;
  month: UsageTotals;
  all: UsageTotals;
}

export interface DailyPoint {
  day: string;
  tokens: number;
  cost: number;
  calls: number;
}

export interface HourBucket {
  hour: number;
  tokens: number;
  cost: number;
  calls: number;
}

export interface HeatCell {
  day: string;
  column: number;
  row: number;
  tokens: number;
  cost: number;
  calls: number;
}

export interface Performance {
  samples: number;
  outputPerSecond: number;
  averageMs: number;
  totalSeconds: number;
}

export function summarize(samples: UsageSample[]): UsageTotals;
export function groupBy(
  samples: UsageSample[],
  key: (sample: UsageSample) => string | undefined,
  sub?: (sample: UsageSample) => string | undefined,
): UsageBucket[];
export function dayKey(at: number): string;
export function startOfLocalDay(now: number, daysAgo?: number): number;
export function startOfLocalWeek(now: number): number;
export function startOfLocalMonth(now: number): number;
export function windowTotals(samples: UsageSample[], now?: number): UsageWindows;
export function dailySeries(samples: UsageSample[], days?: number, now?: number): DailyPoint[];
export function hourBuckets(samples: UsageSample[]): HourBucket[];
export function heatmap(samples: UsageSample[], weeks?: number, now?: number): HeatCell[];
export function performance(samples: UsageSample[]): Performance;
export function toSample(
  usage: unknown,
  meta: {
    at: number;
    provider?: string;
    model?: string;
    cwd?: string;
    session?: string;
    requestId?: string;
    thinking?: string;
    userText?: string;
    sessionName?: string;
    durationMs?: number;
  },
): UsageSample | undefined;
export interface RangeSpec {
  id: string;
  /** Window length in hours; 0 means "no limit". */
  hours: number;
  bucket: "hour" | "day";
  labelKey: string;
}

export interface ChartBucket {
  label: string;
  day?: string;
  tokens: number;
  cost: number;
  calls: number;
}

export const RANGES: RangeSpec[];
export function findRange(id: string | undefined): RangeSpec;
export function withinRange(
  samples: UsageSample[],
  rangeId: string | undefined,
  now?: number,
): { samples: UsageSample[]; bucket: "hour" | "day"; from?: number };
export function chartBuckets(
  samples: UsageSample[],
  rangeId: string | undefined,
  now?: number,
): ChartBucket[];
