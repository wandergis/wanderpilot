import { createHash } from "node:crypto";
import { join } from "node:path";
import {
  dailySeries,
  groupBy,
  heatmap,
  hourBuckets,
  performance,
  summarize,
  windowTotals,
} from "../../../../plugins/builtin/usage/usage-aggregate.mjs";
import { scanSessions } from "../../../../plugins/builtin/usage/usage-scan.mjs";

/**
 * Collects token usage and cost for the usage page.
 *
 * Everything here comes from Pi's own session files — the numbers are already
 * on disk, so this only scans, caches and shapes them. The scan is incremental
 * (see `usage-scan.mjs`), so the second open of the page costs a directory walk
 * rather than a full parse of every conversation.
 */

export interface UsageStats {
  windows: ReturnType<typeof windowTotals>;
  daily: ReturnType<typeof dailySeries>;
  hours: ReturnType<typeof hourBuckets>;
  heat: ReturnType<typeof heatmap>;
  perf: ReturnType<typeof performance>;
  byModel: ReturnType<typeof groupBy>;
  byProject: ReturnType<typeof groupBy>;
  byProvider: ReturnType<typeof groupBy>;
  byThinking: ReturnType<typeof groupBy>;
  /** The most expensive sessions, newest tie-break. */
  topSessions: ReturnType<typeof groupBy>;
  /** Totals per session file, used to label the top rows. */
  sessionLabels: Record<string, string>;
  scannedAt: number;
  sessionCount: number;
  /** True when every priced sample got its cost from the provider itself. */
  costFromProvider: boolean;
}

/**
 * Reads the timestamp out of a session file name.
 *
 * Pi writes `2026-11-21T03-16-42-469Z`: colons and the dot are replaced with
 * dashes so the name is filesystem-safe. `Date.parse` rejects that form, so the
 * separator is restored before parsing.
 */
function parseSessionStamp(stamp: string | undefined): number | undefined {
  if (!stamp) return undefined;
  const direct = Date.parse(stamp);
  if (Number.isFinite(direct)) return direct;
  // `YYYY-MM-DDTHH-MM-SS-mmmZ` → `YYYY-MM-DDTHH:MM:SS.mmmZ`
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/.exec(stamp);
  if (!match) return undefined;
  const iso = `${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * A session label that reads like a time, e.g. "11-21 03:07".
 *
 * The raw file name leads with a full ISO timestamp and a uuid, which pushes
 * the actual cost off the row on any narrow window.
 */
function formatSessionStamp(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Shortens a project path for display: the last two segments. */
function projectLabel(cwd: string | undefined): string | undefined {
  if (!cwd) return undefined;
  const parts = cwd.split(/[\\/]+/).filter(Boolean);
  if (parts.length === 0) return cwd;
  return parts.slice(-2).join("/");
}

/**
 * A session's display name: the human title if the file records one, else the
 * first user message, else the file's own timestamp — never the raw path, which
 * is unreadable at a glance.
 */
function sessionTitle(firstUserText: string | undefined, fallback: string): string {
  const text = (firstUserText ?? "").replace(/\s+/g, " ").trim();
  if (!text) return fallback;
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

export class UsageService {
  private readonly sessionDir: string;
  private readonly indexPath: string;
  private cached: { at: number; stats: UsageStats } | undefined;
  /** Reuse for a few seconds: the page repaints on every snapshot tick. */
  private readonly ttlMs = 5000;

  constructor(options: { appDataDir: string }) {
    this.sessionDir = join(options.appDataDir, "sessions");
    // The index lives beside the sessions but outside the folder being walked,
    // so a stray `.json` never shows up as a session.
    this.indexPath = join(options.appDataDir, "usage-index.json");
  }

  invalidate(): void {
    this.cached = undefined;
  }

  async stats(options: { days?: number; force?: boolean } = {}): Promise<UsageStats> {
    const now = Date.now();
    if (!options.force && this.cached && now - this.cached.at < this.ttlMs) {
      return this.cached.stats;
    }
    const days = options.days ?? 14;
    // Types come from the .d.mts beside each module, so no cast is needed here.
    const { samples } = await scanSessions({
      sessionDir: this.sessionDir,
      indexPath: this.indexPath,
    });
    const all = samples;
    const stats: UsageStats = {
      windows: windowTotals(all, now),
      daily: dailySeries(all, days, now),
      hours: hourBuckets(all),
      heat: heatmap(all, 12, now),
      perf: performance(all),
      byModel: groupBy(
        all,
        (sample: any) => sample.model,
        (sample: any) => sample.provider,
      ),
      byProject: groupBy(all, (sample: any) => projectLabel(sample.cwd)),
      byProvider: groupBy(all, (sample: any) => sample.provider),
      byThinking: groupBy(all, (sample: any) => sample.thinking ?? "default"),
      topSessions: groupBy(all, (sample: any) => sample.session).slice(0, 10),
      sessionLabels: {},
      scannedAt: now,
      sessionCount: new Set(samples.map((sample: any) => sample.session)).size,
      // The badge only claims "provider-reported" when nothing was estimated.
      costFromProvider:
        all.length > 0 && all.every((sample: any) => sample.priced && sample.fromProvider),
    };
    // The file name is `<isoTimestamp>_<uuid>.jsonl`; the ISO half is at least
    // readable as a date, and dropping the uuid keeps the row from wrapping.
    for (const row of stats.topSessions) {
      const name = (String(row.key).split(/[\\/]/).pop() ?? String(row.key)).replace(/\.jsonl$/, "");
      const at = parseSessionStamp(name.split("_")[0]);
      stats.sessionLabels[row.key] = sessionTitle(
        undefined,
        at === undefined ? name : formatSessionStamp(at),
      );
    }
    this.cached = { at: now, stats };
    return stats;
  }
}

/** Stable hash used when a caller needs to key rows without the full path. */
export function shortHash(value: string): string {
  return createHash("sha1").update(value).digest("hex").slice(0, 8);
}

export { parseSessionStamp, summarize };