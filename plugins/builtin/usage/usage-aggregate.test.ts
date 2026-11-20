import { describe, expect, it } from "vitest";
// @ts-expect-error plugin modules ship as plain ESM, outside the workspace tsconfig
import {
  dailySeries,
  dayKey,
  groupBy,
  startOfLocalDay,
  startOfLocalMonth,
  startOfLocalWeek,
  summarize,
  toSample,
  windowTotals,
} from "./usage-aggregate.mjs";

const sample = (over: Record<string, unknown> = {}) => ({
  at: new Date(2026, 10, 21, 12, 0, 0).getTime(),
  provider: "magpie",
  model: "deepseek-flash",
  cwd: "/work/app",
  session: "a.jsonl",
  input: 1000,
  output: 100,
  cacheRead: 0,
  cacheWrite: 0,
  cost: 0.001,
  priced: true,
  ...over,
});

describe("summarize", () => {
  it("adds the four token kinds and the cost", () => {
    const totals = summarize([
      sample({ input: 100, output: 10, cacheRead: 50, cacheWrite: 5, cost: 0.5 }),
      sample({ input: 200, output: 20, cacheRead: 0, cacheWrite: 0, cost: 1.5 }),
    ]);
    expect(totals.calls).toBe(2);
    expect(totals.input).toBe(300);
    expect(totals.output).toBe(30);
    expect(totals.cacheRead).toBe(50);
    expect(totals.cacheWrite).toBe(5);
    expect(totals.tokens).toBe(385);
    expect(totals.cost).toBe(2);
  });

  /**
   * The cache hit rate is what tells a user whether prompt caching is actually
   * earning its keep: a cached input token costs ~50x less than a fresh one on
   * the gateway, so 0% is a bill nobody asked for.
   */
  it("computes the cache hit rate from prompt tokens only", () => {
    // 800 cached + 200 fresh = 80% of prompt tokens came from cache.
    const totals = summarize([sample({ input: 200, cacheRead: 800, output: 9999 })]);
    expect(totals.cacheHitRate).toBe(80);
  });

  it("reports no hit rate when there were no prompt tokens", () => {
    expect(summarize([sample({ input: 0, cacheRead: 0 })]).cacheHitRate).toBe(0);
    expect(summarize([]).cacheHitRate).toBe(0);
  });

  it("marks totals as priced only when some sample carried a price", () => {
    expect(summarize([sample({ priced: false, cost: 0 })]).priced).toBe(false);
    expect(
      summarize([sample({ priced: false, cost: 0 }), sample({ priced: true })]).priced,
    ).toBe(true);
  });

  it("summarises an empty list without inventing numbers", () => {
    expect(summarize([])).toEqual({
      calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0,
      tokens: 0, cost: 0, cacheHitRate: 0, priced: false,
    });
  });
});

describe("groupBy", () => {
  it("orders by cost, then tokens", () => {
    const rows = groupBy(
      [
        sample({ model: "cheap", cost: 0.1, input: 5000 }),
        sample({ model: "dear", cost: 9 }),
        sample({ model: "cheap", cost: 0.1 }),
      ],
      (s: any) => s.model,
    );
    expect(rows.map((r: any) => r.key)).toEqual(["dear", "cheap"]);
    expect(rows[1].calls).toBe(2);
    expect(rows[1].cost).toBeCloseTo(0.2);
  });

  it("skips samples with no key instead of bucketing them under undefined", () => {
    const rows = groupBy([sample({ model: undefined }), sample({ model: "x" })], (s: any) => s.model);
    expect(rows.map((r: any) => r.key)).toEqual(["x"]);
  });

  it("carries the secondary label", () => {
    const rows = groupBy([sample()], (s: any) => s.model, (s: any) => s.provider);
    expect(rows[0].sub).toBe("magpie");
  });
});

describe("calendar windows", () => {
  const now = new Date(2026, 10, 21, 15, 30, 0).getTime();

  it("starts the day at local midnight", () => {
    const start = new Date(startOfLocalDay(now));
    expect(start.getHours()).toBe(0);
    expect(start.getMinutes()).toBe(0);
    expect(start.getDate()).toBe(21);
  });

  /**
   * Weeks start on Monday, matching every calendar a Chinese user has open.
   * 2026-11-21 is a Saturday, so the week began on the 16th.
   */
  it("starts the week on Monday", () => {
    const start = new Date(startOfLocalWeek(now));
    expect(start.getDay()).toBe(1);
    expect(start.getDate()).toBe(16);
  });

  it("starts the month on the 1st", () => {
    const start = new Date(startOfLocalMonth(now));
    expect(start.getDate()).toBe(1);
    expect(start.getMonth()).toBe(10);
  });

  it("buckets a sample into the right windows", () => {
    const windows = windowTotals(
      [
        sample({ at: now, cost: 1 }),                                        // today
        sample({ at: new Date(2026, 10, 18, 9, 0, 0).getTime(), cost: 10 }), // this week
        sample({ at: new Date(2026, 10, 3, 9, 0, 0).getTime(), cost: 100 }), // this month
        sample({ at: new Date(2026, 9, 20, 9, 0, 0).getTime(), cost: 1000 }),// older
      ],
      now,
    );
    expect(windows.today.cost).toBe(1);
    expect(windows.week.cost).toBe(11);
    expect(windows.month.cost).toBe(111);
    expect(windows.all.cost).toBe(1111);
  });
});

describe("dailySeries", () => {
  it("returns one slot per day and counts empty days as zero", () => {
    const now = new Date(2026, 10, 21, 12, 0, 0).getTime();
    const series = dailySeries([sample({ at: now, input: 100, output: 0 })], 3, now);
    expect(series).toHaveLength(3);
    expect(series.map((s: any) => s.day)).toEqual(["2026-11-19", "2026-11-20", "2026-11-21"]);
    expect(series[2].tokens).toBe(100);
    expect(series[1].tokens).toBe(0);
  });

  it("ignores samples outside the range", () => {
    const now = new Date(2026, 10, 21, 12, 0, 0).getTime();
    const old = new Date(2026, 0, 1, 12, 0, 0).getTime();
    const series = dailySeries([sample({ at: old, cost: 99 })], 3, now);
    expect(series.reduce((sum: number, s: any) => sum + s.cost, 0)).toBe(0);
  });

  it("keys days in local time", () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59, 0).getTime())).toBe("2026-01-05");
  });
});

describe("toSample", () => {
  const meta = { at: 1000, provider: "magpie", model: "m", cwd: "/w", session: "s" };

  it("reads the four token kinds off a real session entry", () => {
    // Shape taken from an actual .jsonl line.
    const s = toSample(
      { input: 24621, output: 3, cacheRead: 0, cacheWrite: 0, reasoning: 0, totalTokens: 24624,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
      meta,
    );
    expect(s).toMatchObject({ input: 24621, output: 3, at: 1000, model: "m" });
    expect(s.priced).toBe(true);
  });

  it("sums the parts when the entry has no total", () => {
    const s = toSample({ input: 1, output: 0, cost: { input: 0.5, output: 0.25 } }, meta);
    expect(s.cost).toBeCloseTo(0.75);
  });

  it("drops entries with no usable tokens", () => {
    // A zero-token row is not a call; counting it would inflate the call count.
    expect(toSample({ input: 0, output: 0 }, meta)).toBeUndefined();
    expect(toSample(undefined, meta)).toBeUndefined();
    expect(toSample("nope", meta)).toBeUndefined();
  });
});