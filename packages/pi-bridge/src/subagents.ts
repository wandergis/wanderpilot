import type { SubagentRun } from "@wanderpilot/plugin-api";

const TERMINAL = new Set(["completed", "failed", "stopped"]);
const MAX_RUNS = 16;
const KEEP_TERMINAL_MS = 5 * 60_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;

const number = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const clip = (value: string, length = 400): string =>
  value.length > length ? `${value.slice(0, length)}…` : value;

/**
 * One `subagents:*` channel reduced into the workbench's fleet list.
 *
 * Only the public event bus payloads are read, so the strip keeps working when
 * the bundled package changes internals; unknown fields are ignored and the
 * shape is validated field by field.
 */
/**
 * True for an agent that belongs to another agent rather than to the session.
 *
 * Since pi-subagents 0.26.2 the lifecycle channels also fire for nested and
 * workflow agents. The strip mirrors the session's own fleet, so those are
 * dropped: they would otherwise appear as extra top-level rows with no way to
 * tell which parent they belong to.
 */
export function isNestedAgent(payload: Record<string, unknown>): boolean {
  return Boolean(text(payload.parentAgentId) ?? text(payload.workflowId));
}

export function reduceSubagentEvent(
  runs: readonly SubagentRun[],
  channel: string,
  payload: unknown,
  now = Date.now(),
): SubagentRun[] {
  if (!isRecord(payload)) return [...runs];
  if (isNestedAgent(payload)) return [...runs];
  const id = text(payload.id);
  if (!id) return [...runs];

  const existing = runs.find((run) => run.id === id);
  const base: SubagentRun = existing ?? {
    id,
    type: text(payload.type) ?? "subagent",
    description: text(payload.description) ?? "",
    status: "running",
    startedAt: now,
    updatedAt: now,
  };

  const next: SubagentRun = {
    ...base,
    type: text(payload.type) ?? base.type,
    description: text(payload.description) ?? base.description,
    updatedAt: now,
  };

  switch (channel) {
    case "subagents:created":
    case "subagents:started": {
      // A resumed agent reuses its id: restart the clock, keep the ledger.
      next.status = "running";
      next.error = undefined;
      if (TERMINAL.has(base.status)) {
        next.startedAt = now;
        next.durationMs = undefined;
        next.result = undefined;
      }
      break;
    }
    case "subagents:usage": {
      const usage = isRecord(payload.usage) ? payload.usage : undefined;
      const total = number(usage?.totalTokens);
      if (total !== undefined) next.tokens = (base.tokens ?? 0) + total;
      next.model = text(payload.model) ?? next.model;
      next.thinking = text(payload.thinking) ?? next.thinking;
      next.depth = number(payload.depth) ?? next.depth;
      next.parentAgentId = text(payload.parentAgentId) ?? next.parentAgentId;
      break;
    }
    case "subagents:completed":
    case "subagents:failed": {
      const status = text(payload.status);
      next.status =
        channel === "subagents:failed"
          ? status === "stopped" || status === "aborted"
            ? "stopped"
            : "failed"
          : "completed";
      next.durationMs = number(payload.durationMs) ?? now - next.startedAt;
      const tokens = isRecord(payload.tokens) ? number(payload.tokens.total) : undefined;
      next.tokens = tokens ?? next.tokens;
      next.toolUses = number(payload.toolUses) ?? next.toolUses;
      const result = text(payload.result);
      if (result) next.result = clip(result);
      const error = text(payload.error);
      if (error) next.error = clip(error);
      break;
    }
    default:
      return [...runs];
  }

  const merged = existing
    ? runs.map((run) => (run.id === id ? next : run))
    : [...runs, next];
  return trimSubagentRuns(merged, now);
}

/** Drops long-finished rows so a session that spawned many agents stays cheap. */
export function trimSubagentRuns(
  runs: readonly SubagentRun[],
  now = Date.now(),
  keepTerminalMs = KEEP_TERMINAL_MS,
): SubagentRun[] {
  const live = runs.filter(
    (run) => !TERMINAL.has(run.status) || now - run.updatedAt < keepTerminalMs,
  );
  return live
    .slice()
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, MAX_RUNS)
    .sort((a, b) => a.startedAt - b.startedAt);
}

/** Stable signature so the engine only re-emits state when the fleet changed. */
export function subagentSignature(runs: readonly SubagentRun[]): string {
  return runs
    .map((run) =>
      [
        run.id,
        run.status,
        run.tokens ?? 0,
        run.toolUses ?? 0,
        run.durationMs ?? 0,
        run.model ?? "",
      ].join(":"),
    )
    .join("|");
}
