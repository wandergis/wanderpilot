import { createHash } from "node:crypto";
import { join } from "node:path";
import {
  chartBuckets,
  dailySeries,
  findRange,
  groupBy,
  heatmap,
  hourBuckets,
  performance,
  summarize,
  windowTotals,
  withinRange,
} from "../../../../plugins/builtin/usage/usage-aggregate.mjs";
import { scanSessions } from "../../../../plugins/builtin/usage/usage-scan.mjs";
// Same helper the sidebar renders session names with, so the two views cannot
// disagree about what a conversation is called.
import { displayUserPrompt } from "@wanderpilot/pi-bridge";

/**
 * Collects token usage and cost for the usage page.
 *
 * Everything here comes from Pi's own session files — the numbers are already
 * on disk, so this only scans, caches and shapes them. The scan is incremental
 * (see `usage-scan.mjs`), so the second open of the page costs a directory walk
 * rather than a full parse of every conversation.
 */

export interface UsageStats {
  /** The range every number on this page was computed over. */
  range: string;
  /** Bucket width that range implies ("hour" or "day"). */
  bucket: string;
  chart: ReturnType<typeof chartBuckets>;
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
  /** Short id per session file, so two rows with one name stay distinguishable. */
  sessionKeys: Record<string, string>;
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

/** Kept short because this is one row in a table, not a document heading. */
export const SESSION_LABEL_MAX = 34;

/**
 * A session's display name: the human title if the file records one, else the
 * first user message, else the file's own timestamp — never the raw path, which
 * is unreadable at a glance.
 *
 * The first message goes through `displayUserPrompt`, the same function the
 * sidebar uses. A user turn is not only what the person typed: memory and context
 * are appended as markup, and skill invocations arrive as a wrapper. Reimplementing
 * that cleanup here is how "<workbench-memory …>" ended up as the visible tail of
 * six rows — and how the two surfaces would drift apart again the next time the
 * wrapper changes.
 */
function sessionTitle(firstUserText: string | undefined, fallback: string): string {
  const text = displayUserPrompt(firstUserText ?? "").replace(/\s+/g, " ").trim();
  if (!text) return fallback;
  if (text.length <= SESSION_LABEL_MAX) return text;
  const cut = text.slice(0, SESSION_LABEL_MAX);
  // Cut on a word boundary where the language has them, by character where it
  // does not — the same rule the generated titles use.
  const space = cut.lastIndexOf(" ");
  return `${(space > SESSION_LABEL_MAX * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export class UsageService {
  private readonly sessionDir: string;
  private readonly indexPath: string;
  private cached: { at: number; range: string; stats: UsageStats } | undefined;
  /**
   * Reuse for a moment: the page and the status chip both poll, and a scan per
   * call would re-read every session file.
   *
   * Must stay below the status chip's poll interval (5s), otherwise the chip
   * would keep waking up to a cache that has not expired and the number would
   * look frozen.
   */
  private readonly ttlMs = 4000;

  constructor(options: { appDataDir: string }) {
    this.sessionDir = join(options.appDataDir, "sessions");
    // The index lives beside the sessions but outside the folder being walked,
    // so a stray `.json` never shows up as a session.
    this.indexPath = join(options.appDataDir, "usage-index.json");
  }

  invalidate(): void {
    this.cached = undefined;
  }

  async stats(options: { range?: string; force?: boolean } = {}): Promise<UsageStats> {
    const now = Date.now();
    const rangeId = options.range ?? "7d";
    // The cache is keyed by range: switching from 7d to 30d must not serve the
    // previous window's numbers for a few seconds.
    if (
      !options.force &&
      this.cached &&
      this.cached.range === rangeId &&
      now - this.cached.at < this.ttlMs
    ) {
      return this.cached.stats;
    }
    const days = findRange(rangeId).hours === 0 ? 365 : Math.round(findRange(rangeId).hours / 24);
    // Types come from the .d.mts beside each module, so no cast is needed here.
    const { samples } = await scanSessions({
      sessionDir: this.sessionDir,
      indexPath: this.indexPath,
    });
    const all = samples;
    // Everything below is computed over the selected range; the heatmap is the
    // exception and always shows a year, because its job is to show the
    // pattern across months rather than to restate the range.
    const scoped = withinRange(all, rangeId, now);
    const inRange = scoped.samples as typeof all;
    const stats: UsageStats = {
      range: rangeId,
      bucket: scoped.bucket,
      chart: chartBuckets(inRange, rangeId, now),
      windows: windowTotals(inRange, now),
      daily: dailySeries(inRange, days, now),
      hours: hourBuckets(inRange),
      heat: heatmap(all, 53, now),
      perf: performance(inRange),
      byModel: groupBy(
        inRange,
        (sample: any) => sample.model,
        (sample: any) => sample.provider,
      ),
      byProject: groupBy(inRange, (sample: any) => projectLabel(sample.cwd)),
      byProvider: groupBy(inRange, (sample: any) => sample.provider),
      byThinking: groupBy(inRange, (sample: any) => sample.thinking ?? "default"),
      // Session rows name the file, which is not a sample field, so they are
      // grouped from the same scoped list.
      // Ranked by tokens, not cost. Cost is the right order in principle, but a
      // provider that reports no price makes every row cost zero — and then the
      // order fell back to tokens anyway while the heading still claimed "most
      // expensive". Ranking by the number the page actually has is honest, and the
      // heading says which number that is.
      topSessions: groupBy(all, (sample: any) => sample.session)
        .sort((a, b) => b.tokens - a.tokens || b.cost - a.cost || a.key.localeCompare(b.key))
        .slice(0, 10),
      sessionLabels: {},
      sessionKeys: {},
      scannedAt: now,
      sessionCount: new Set(samples.map((sample: any) => sample.session)).size,
      // The badge only claims "provider-reported" when nothing was estimated.
      costFromProvider:
        inRange.length > 0 && inRange.every((sample: any) => sample.priced && sample.fromProvider),
    };
    // A conversation is named by Pi's own session name when one exists — the
    // application sets it from the first exchange, and the sidebar shows it. Reading
    // the same field is what keeps this page and the sidebar calling a session the
    // same thing; before naming existed both fell back to the opening line.
    const firstName = new Map<string, string | undefined>();
    const firstText = new Map<string, string | undefined>();
    for (const sample of samples) {
      const key = sample.session;
      if (!key) continue;
      if (sample.sessionName && !firstName.has(key)) firstName.set(key, sample.sessionName);
      if (sample.userText && !firstText.has(key)) firstText.set(key, sample.userText);
    }
    for (const row of stats.topSessions) {
      const name = (String(row.key).split(/[\\/]/).pop() ?? String(row.key)).replace(/\.jsonl$/, "");
      const at = parseSessionStamp(name.split("_")[0]);
      stats.sessionLabels[row.key] = sessionTitle(
        firstName.get(row.key) ?? firstText.get(row.key),
        at === undefined ? name : formatSessionStamp(at),
      );
      // The uuid after the `<timestamp>_` prefix, shortened the same way the
      // sidebar shortens it: four of the timestamp, four of the random group. Two
      // conversations can share a name; they cannot share an id.
      const uuid = name.includes("_") ? name.slice(name.indexOf("_") + 1) : name;
      const [stamp = "", random = ""] = uuid.split("-");
      stats.sessionKeys[row.key] = `${stamp.slice(0, 4)}-${random.slice(0, 4)}`;
    }
    this.cached = { at: now, range: rangeId, stats };
    return stats;
  }
}

/** Stable hash used when a caller needs to key rows without the full path. */
export function shortHash(value: string): string {
  return createHash("sha1").update(value).digest("hex").slice(0, 8);
}

export { parseSessionStamp, sessionTitle, summarize };