import { createHash } from "node:crypto";
import { join } from "node:path";
// @ts-expect-error plugin module ships as plain ESM, outside the workspace tsconfig
import { dailySeries, groupBy, summarize, windowTotals } from "../../../../plugins/builtin/usage/usage-aggregate.mjs";
// @ts-expect-error plugin module ships as plain ESM, outside the workspace tsconfig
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
  byModel: ReturnType<typeof groupBy>;
  byProject: ReturnType<typeof groupBy>;
  byProvider: ReturnType<typeof groupBy>;
  /** The most expensive sessions, newest tie-break. */
  topSessions: ReturnType<typeof groupBy>;
  /** Totals per session file, used to label the top rows. */
  sessionLabels: Record<string, string>;
  scannedAt: number;
  sessionCount: number;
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
    const { samples } = (await scanSessions({
      sessionDir: this.sessionDir,
      indexPath: this.indexPath,
    })) as { samples: Array<Record<string, unknown>> };

    // Cast at the boundary: the .mjs modules are untyped, but everything inside
    // this method treats them as the sample shape documented there.
    const all = samples as never[];
    const stats: UsageStats = {
      windows: windowTotals(all, now),
      daily: dailySeries(all, days, now),
      byModel: groupBy(
        all,
        (sample: any) => sample.model,
        (sample: any) => sample.provider,
      ),
      byProject: groupBy(all, (sample: any) => projectLabel(sample.cwd)),
      byProvider: groupBy(all, (sample: any) => sample.provider),
      topSessions: groupBy(all, (sample: any) => sample.session).slice(0, 10),
      sessionLabels: {},
      scannedAt: now,
      sessionCount: new Set(samples.map((sample: any) => sample.session)).size,
    };
    // Label each session by its file name's timestamp, which is what Pi uses.
    for (const row of stats.topSessions) {
      const name = String(row.key).split(/[\\/]/).pop() ?? String(row.key);
      stats.sessionLabels[row.key] = sessionTitle(undefined, name.replace(/\.jsonl$/, ""));
    }
    this.cached = { at: now, stats };
    return stats;
  }
}

/** Stable hash used when a caller needs to key rows without the full path. */
export function shortHash(value: string): string {
  return createHash("sha1").update(value).digest("hex").slice(0, 8);
}

export { summarize };