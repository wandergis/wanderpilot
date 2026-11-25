/**
 * Error collection for the diagnostics panel.
 *
 * The app had no persistent record of anything going wrong. Errors existed in
 * three shapes that all evaporated: a toast that faded, a chat card bound to one
 * conversation, and `console.error` visible only in devtools — which a packaged
 * build does not open. Nothing was written to disk, and nothing was caught
 * globally, so a main-process crash left no trace at all.
 *
 * What a bug report needs is boring and specific: what broke, where, when, on
 * what version. That is what gets recorded here.
 *
 * Two rules shape the design:
 *
 * 1. **Local only.** Nothing here ever leaves the machine. There is no upload
 *    path, no endpoint, and no "report automatically" switch to accidentally
 *    turn on. The user reads the log and decides what to send. This is a
 *    product principle, not a default — see the privacy section in the README.
 * 2. **Cheap to write, cheap to lose.** A logging failure must never become the
 *    error. Every write is best-effort and swallows its own exceptions, and the
 *    in-memory ring keeps the app usable even if the disk is full or read-only.
 */

import { appendFile, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type DiagnosticLevel = "error" | "warn" | "info";

/** Where the error came from. Used for filtering and for the report header. */
export type DiagnosticSource =
  | "main"
  | "renderer"
  | "plugin"
  | "agent"
  | "browser"
  | "terminal"
  | "unknown";

export interface DiagnosticEntry {
  /** ISO timestamp. */
  at: string;
  level: DiagnosticLevel;
  source: DiagnosticSource;
  /** Short, human-readable summary. This is the line shown in the list. */
  message: string;
  /** Stack or extra detail, shown when the row is expanded. */
  detail?: string;
  /** Plugin id, session id, tool name — whatever identifies the context. */
  context?: Record<string, string>;
}

/** Kept in memory so the panel can show recent entries without touching disk. */
const RING_LIMIT = 500;

/** Rotate the file at this size; a runaway loop must not fill the disk. */
const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Keep one previous file so a rotation does not lose the crash being reported. */
const ROTATED_SUFFIX = ".1";

export interface DiagnosticsOptions {
  /** Directory the log lives in. Usually `<userData>/workbench`. */
  dir: string;
  /** Version string written into every export. */
  version?: string;
  /** Clock, injectable so tests do not depend on wall time. */
  now?: () => Date;
}

export interface DiagnosticsSnapshot {
  entries: DiagnosticEntry[];
  /** Absolute path of the log file, for the "reveal in Finder" affordance. */
  path: string;
  /** Total entries ever recorded this session, including ones aged out. */
  total: number;
}

/**
 * Collects errors, keeps the recent ones in memory, and appends them to a file.
 *
 * Deliberately not a general-purpose logger: `info` exists so the report has a
 * little surrounding context, but the intent is errors and warnings. Recording
 * every successful operation was considered and rejected — it would mean keeping
 * a trace of what the user did, which is exactly what this product promises not
 * to do.
 */
export class Diagnostics {
  private readonly dir: string;
  private readonly version: string;
  private readonly now: () => Date;
  private readonly buffer: DiagnosticEntry[] = [];
  private total = 0;
  private writeChain: Promise<void> = Promise.resolve();
  private listeners = new Set<(snapshot: DiagnosticsSnapshot) => void>();

  constructor(options: DiagnosticsOptions) {
    this.dir = options.dir;
    this.version = options.version ?? "0.0.0";
    this.now = options.now ?? (() => new Date());
  }

  /** Absolute path of the log file. */
  get path(): string {
    return join(this.dir, "diagnostics.log");
  }

  /** Absolute path of the previous log file. */
  private get rotatedPath(): string {
    return this.path + ROTATED_SUFFIX;
  }

  /** Subscribes to changes. Returns an unsubscribe function. */
  subscribe(listener: (snapshot: DiagnosticsSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Records one entry.
   *
   * Returns the entry so callers can log the same thing to the console without
   * building it twice. Never throws.
   */
  record(input: {
    level?: DiagnosticLevel;
    source?: DiagnosticSource;
    message: string;
    detail?: string;
    context?: Record<string, string | undefined>;
  }): DiagnosticEntry {
    const entry: DiagnosticEntry = {
      at: this.now().toISOString(),
      level: input.level ?? "error",
      source: input.source ?? "unknown",
      message: String(input.message ?? "").slice(0, 4000),
      ...(input.detail ? { detail: String(input.detail).slice(0, 20000) } : {}),
      ...(input.context ? { context: compact(input.context) } : {}),
    };

    this.buffer.push(entry);
    this.total += 1;
    if (this.buffer.length > RING_LIMIT) this.buffer.splice(0, this.buffer.length - RING_LIMIT);

    this.persist(entry);
    this.emit();
    return entry;
  }

  /** Records an Error, keeping its stack. */
  recordError(error: unknown, input: { source?: DiagnosticSource; context?: Record<string, string | undefined> } = {}): DiagnosticEntry {
    const err = error instanceof Error ? error : new Error(String(error));
    return this.record({
      level: "error",
      source: input.source ?? "unknown",
      message: err.message || err.name,
      detail: err.stack,
      context: input.context,
    });
  }

  /** Recent entries, newest last. */
  entries(limit = RING_LIMIT): DiagnosticEntry[] {
    return this.buffer.slice(-limit);
  }

  snapshot(): DiagnosticsSnapshot {
    return { entries: this.entries(), path: this.path, total: this.total };
  }

  /** Removes everything, in memory and on disk. */
  async clear(): Promise<void> {
    this.buffer.length = 0;
    this.total = 0;
    await rm(this.path, { force: true }).catch(() => undefined);
    await rm(this.rotatedPath, { force: true }).catch(() => undefined);
    this.emit();
  }

  /**
   * Builds the text a user pastes into a bug report.
   *
   * Header first: a stack trace is useless without the version it came from.
   * Everything here is already local — this function reads nothing new.
   */
  buildReport(extra: Record<string, string> = {}): string {
    const header = [
      "# WanderPilot diagnostics",
      `version: ${this.version}`,
      `exported: ${this.now().toISOString()}`,
      `platform: ${process.platform} ${process.arch}`,
      `electron: ${process.versions.electron ?? "?"}`,
      `chrome: ${process.versions.chrome ?? "?"}`,
      `node: ${process.versions.node ?? "?"}`,
      ...Object.entries(extra).map(([key, value]) => `${key}: ${value}`),
      "",
      `entries: ${this.buffer.length}`,
      "",
      "--- log ---",
    ];

    const lines = this.buffer.map((entry) => {
      const head = `[${entry.at}] ${entry.level.toUpperCase()} ${entry.source}: ${entry.message}`;
      const context = entry.context
        ? `\n  context: ${Object.entries(entry.context).map(([k, v]) => `${k}=${v}`).join(" ")}`
        : "";
      const detail = entry.detail ? `\n${indent(entry.detail)}` : "";
      return head + context + detail;
    });

    if (lines.length === 0) lines.push("(no entries)");
    return [...header, ...lines, ""].join("\n");
  }

  /** Appends to disk, rotating first when the file has grown too large. */
  private persist(entry: DiagnosticEntry): void {
    // Serialised through one chain: concurrent appends to the same file would
    // interleave, and a rotate racing an append could lose the entry.
    this.writeChain = this.writeChain
      .then(async () => {
        await mkdir(this.dir, { recursive: true });
        const size = await stat(this.path).then((s) => s.size).catch(() => 0);
        if (size > MAX_FILE_BYTES) {
          await rm(this.rotatedPath, { force: true }).catch(() => undefined);
          await rename(this.path, this.rotatedPath).catch(() => undefined);
        }
        await appendFile(this.path, `${formatLine(entry)}\n`, "utf8");
      })
      .catch(() => {
        // A log that cannot be written must not become a second error. The
        // in-memory ring still has the entry, and the panel still shows it.
      });
  }

  private emit(): void {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // A bad subscriber must not break logging.
      }
    }
  }

  /**
   * Waits for queued writes to finish.
   *
   * Without this, a test that removes its temp directory can race the write
   * chain and fail with ENOTEMPTY — and on quit, the last error before a crash
   * could be lost the same way.
   */
  async flush(): Promise<void> {
    await this.writeChain.catch(() => undefined);
  }

  /** Reads the on-disk log. Used by the export action. */
  async readFile(): Promise<string> {
    const current = await readFile(this.path, "utf8").catch(() => "");
    const previous = await readFile(this.rotatedPath, "utf8").catch(() => "");
    return [previous, current].filter(Boolean).join("\n");
  }

  /** Writes the report to disk and returns its path. */
  async writeReport(extra: Record<string, string> = {}): Promise<string> {
    await mkdir(this.dir, { recursive: true });
    const target = join(this.dir, `diagnostics-${this.now().toISOString().replace(/[:.]/g, "-")}.txt`);
    await writeFile(target, this.buildReport(extra), "utf8");
    return target;
  }
}

/** One line per entry on disk: greppable, and no nested JSON to escape. */
function formatLine(entry: DiagnosticEntry): string {
  const context = entry.context
    ? " " + Object.entries(entry.context).map(([k, v]) => `${k}=${v}`).join(" ")
    : "";
  const first = `[${entry.at}] ${entry.level.toUpperCase()} ${entry.source}${context} :: ${entry.message}`;
  if (!entry.detail) return first;
  // Indent continuation lines so a stack stays attached to its entry when the
  // file is read with grep.
  return first + "\n" + indent(entry.detail);
}

function indent(text: string): string {
  return text
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
}

/** Drops undefined values so the stored context has no empty keys. */
function compact(input: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === "string" && value.length > 0) out[key] = value;
  }
  return out;
}