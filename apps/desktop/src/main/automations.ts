import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import type { Automation, AutomationInput, AutomationSchedule } from "@pi-workbench/plugin-api";

export const MAX_AUTOMATIONS = 50;
const MAX_TEXT = 2000;
const ID_PATTERN = /^[a-z0-9-]{8,64}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function scheduleError(schedule: AutomationSchedule | undefined): string | undefined {
  if (!schedule || typeof schedule !== "object") return "A schedule is required.";
  if (schedule.kind === "minutes") {
    const every = Number(schedule.every);
    if (!Number.isInteger(every) || every < 1 || every > 1440) {
      return "Interval must be between 1 and 1440 minutes.";
    }
    return undefined;
  }
  if (schedule.kind === "daily" || schedule.kind === "weekdays") {
    return TIME_PATTERN.test(String(schedule.time)) ? undefined : "Time must look like 09:30.";
  }
  return "Unknown schedule kind.";
}

export function inputError(input: AutomationInput): string | undefined {
  const name = String(input?.name ?? "").trim();
  if (!name) return "Give the automation a name.";
  if (name.length > 80) return "Name must stay under 80 characters.";
  if (!String(input?.prompt ?? "").trim()) return "Describe what the agent should do.";
  return scheduleError(input?.schedule);
}

function nextClock(from: Date, time: string): Date {
  const [hours, minutes] = time.split(":").map(Number);
  const next = new Date(from.getTime());
  next.setHours(hours, minutes, 0, 0);
  if (next.getTime() <= from.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  return next;
}

/** Next fire time in epoch ms. Pure so the scheduler stays testable. */
export function nextRunAt(schedule: AutomationSchedule, from: Date): number {
  if (schedule.kind === "minutes") {
    return from.getTime() + Math.max(1, Math.round(schedule.every)) * 60_000;
  }
  let candidate = nextClock(from, schedule.time);
  if (schedule.kind === "weekdays") {
    while (candidate.getDay() === 0 || candidate.getDay() === 6) {
      candidate = nextClock(candidate, schedule.time);
    }
  }
  return candidate.getTime();
}

export function describeSchedule(schedule: AutomationSchedule): string {
  if (schedule.kind === "minutes") {
    return schedule.every % 60 === 0
      ? `Every ${schedule.every / 60} hour${schedule.every === 60 ? "" : "s"}`
      : `Every ${schedule.every} min`;
  }
  return `${schedule.kind === "weekdays" ? "Weekdays" : "Daily"} at ${schedule.time}`;
}

function sanitizeOne(raw: unknown): Automation | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as Partial<Automation>;
  if (typeof value.id !== "string" || !ID_PATTERN.test(value.id)) return undefined;
  const base: AutomationInput = {
    name: String(value.name ?? ""),
    prompt: String(value.prompt ?? ""),
    schedule: value.schedule as AutomationSchedule,
  };
  if (inputError(base)) return undefined;
  const createdAt = Number(value.createdAt);
  return {
    id: value.id,
    name: base.name.trim(),
    prompt: base.prompt.trim(),
    schedule: base.schedule,
    workspace: typeof value.workspace === "string" ? value.workspace : "",
    enabled: value.enabled !== false,
    createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
    nextRunAt: Number.isFinite(Number(value.nextRunAt)) ? Number(value.nextRunAt) : undefined,
    runs: Number.isFinite(Number(value.runs)) && Number(value.runs) > 0 ? Number(value.runs) : 0,
    lastRunAt: Number.isFinite(Number(value.lastRunAt)) ? Number(value.lastRunAt) : undefined,
    lastStatus:
      value.lastStatus === "ok" || value.lastStatus === "error" || value.lastStatus === "running"
        ? value.lastStatus
        : undefined,
    lastText:
      typeof value.lastText === "string" ? value.lastText.slice(0, MAX_TEXT) : undefined,
    sessionId: typeof value.sessionId === "string" ? value.sessionId : undefined,
  };
}

export function sanitizeAutomations(raw: unknown): Automation[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: Automation[] = [];
  for (const entry of raw) {
    const automation = sanitizeOne(entry);
    if (!automation || seen.has(automation.id)) continue;
    seen.add(automation.id);
    result.push(automation);
    if (result.length >= MAX_AUTOMATIONS) break;
  }
  return result;
}

export interface AutomationRunResult {
  sessionId: string;
  text: string;
}

export interface AutomationServiceOptions {
  file: string;
  currentWorkspace: () => string;
  /** True while a foreground turn occupies the engine. */
  isBusy: () => boolean;
  run: (automation: Automation) => Promise<AutomationRunResult>;
  onChange?: (automations: Automation[]) => void;
  notify?: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
  tickMs?: number;
  now?: () => number;
}

/**
 * Persists unattended tasks and fires them on a coarse timer. Each run goes
 * through a child Pi session, so it never steals the composer or transcript.
 * Tasks are workspace-scoped: a task only fires while its folder is open,
 * which keeps runs reproducible without maintaining several live engines.
 */
export class AutomationService {
  private readonly options: AutomationServiceOptions;
  private automations: Automation[] = [];
  private timer?: NodeJS.Timeout;
  private running = false;
  private disposed = false;

  constructor(options: AutomationServiceOptions) {
    this.options = options;
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  async initialize(): Promise<void> {
    const raw = await readFile(this.options.file, "utf8").catch(() => "");
    let parsed: unknown;
    try {
      parsed = raw ? JSON.parse(raw) : [];
    } catch {
      parsed = [];
    }
    const now = new Date(this.now());
    this.automations = sanitizeAutomations(parsed).map((automation) => ({
      ...automation,
      nextRunAt:
        automation.enabled && !automation.nextRunAt
          ? nextRunAt(automation.schedule, now)
          : automation.nextRunAt,
    }));
    await this.persist();
    const interval = this.options.tickMs ?? 30_000;
    this.timer = setInterval(() => void this.tick(), interval);
    this.timer.unref?.();
  }

  list(): Automation[] {
    return this.automations.map((automation) => ({ ...automation }));
  }

  async create(input: AutomationInput): Promise<Automation[]> {
    const error = inputError(input);
    if (error) throw new Error(error);
    if (this.automations.length >= MAX_AUTOMATIONS) {
      throw new Error(`Automation limit reached (${MAX_AUTOMATIONS}).`);
    }
    const createdAt = this.now();
    const automation: Automation = {
      id: randomUUID(),
      name: input.name.trim(),
      prompt: input.prompt.trim(),
      schedule: input.schedule,
      workspace: this.options.currentWorkspace(),
      enabled: input.enabled !== false,
      createdAt,
      nextRunAt: nextRunAt(input.schedule, new Date(createdAt)),
      runs: 0,
    };
    this.automations = [...this.automations, automation];
    await this.commit();
    return this.list();
  }

  async update(id: string, patch: Partial<AutomationInput>): Promise<Automation[]> {
    const current = this.automations.find((automation) => automation.id === id);
    if (!current) throw new Error(`Unknown automation: ${id}`);
    const next: AutomationInput = {
      name: patch.name ?? current.name,
      prompt: patch.prompt ?? current.prompt,
      schedule: patch.schedule ?? current.schedule,
      enabled: patch.enabled ?? current.enabled,
    };
    const error = inputError(next);
    if (error) throw new Error(error);
    const scheduleChanged =
      describeSchedule(next.schedule) !== describeSchedule(current.schedule) ||
      next.schedule.kind !== current.schedule.kind;
    current.name = next.name.trim();
    current.prompt = next.prompt.trim();
    current.schedule = next.schedule;
    current.enabled = next.enabled !== false;
    if (!current.enabled) {
      current.nextRunAt = undefined;
    } else if (scheduleChanged || !current.nextRunAt) {
      current.nextRunAt = nextRunAt(current.schedule, new Date(this.now()));
    }
    await this.commit();
    return this.list();
  }

  async remove(id: string): Promise<Automation[]> {
    this.automations = this.automations.filter((automation) => automation.id !== id);
    await this.commit();
    return this.list();
  }

  async runNow(id: string): Promise<Automation[]> {
    const automation = this.automations.find((entry) => entry.id === id);
    if (!automation) throw new Error(`Unknown automation: ${id}`);
    if (this.options.isBusy()) {
      throw new Error("Wait for the current turn to finish first.");
    }
    if (automation.lastStatus === "running") return this.list();
    await this.execute(automation);
    return this.list();
  }

  async tick(): Promise<void> {
    if (this.running || this.disposed) return;
    const now = this.now();
    const workspace = this.options.currentWorkspace();
    const due = this.automations
      .filter(
        (automation) =>
          automation.enabled &&
          automation.workspace === workspace &&
          (automation.nextRunAt ?? 0) <= now,
      )
      .toSorted((a, b) => (a.nextRunAt ?? 0) - (b.nextRunAt ?? 0));
    if (due.length === 0 || this.options.isBusy()) return;
    this.running = true;
    try {
      for (const automation of due) {
        if (this.disposed) break;
        await this.execute(automation);
      }
    } finally {
      this.running = false;
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private async execute(automation: Automation): Promise<void> {
    automation.lastStatus = "running";
    await this.commit();
    try {
      const result = await this.options.run(automation);
      automation.runs += 1;
      automation.lastRunAt = this.now();
      automation.lastStatus = "ok";
      automation.lastText = result.text.slice(0, MAX_TEXT) || "(no output)";
      automation.sessionId = result.sessionId;
      this.options.notify?.(`Automation "${automation.name}" finished`, "success");
    } catch (error) {
      automation.runs += 1;
      automation.lastRunAt = this.now();
      automation.lastStatus = "error";
      automation.lastText = (error instanceof Error ? error.message : String(error)).slice(
        0,
        MAX_TEXT,
      );
      this.options.notify?.(
        `Automation "${automation.name}" failed: ${automation.lastText}`,
        "error",
      );
    } finally {
      automation.nextRunAt = automation.enabled
        ? nextRunAt(automation.schedule, new Date(this.now()))
        : undefined;
      await this.commit();
    }
  }

  private emit(): void {
    this.options.onChange?.(this.list());
  }

  private async commit(): Promise<void> {
    await this.persist();
    this.emit();
  }

  private async persist(): Promise<void> {
    const body = `${JSON.stringify(this.automations, null, 2)}\n`;
    const temp = `${this.options.file}.tmp`;
    await writeFile(temp, body, "utf8");
    await rename(temp, this.options.file);
  }
}
