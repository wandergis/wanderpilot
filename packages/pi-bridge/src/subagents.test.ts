import { describe, expect, it } from "vitest";
import type { SubagentRun } from "@wanderpilot/plugin-api";
import {
  isNestedAgent,
  reduceSubagentEvent,
  subagentSignature,
  trimSubagentRuns,
} from "./subagents";

const created = (now: number): SubagentRun[] =>
  reduceSubagentEvent(
    [],
    "subagents:created",
    { id: "agent-1", type: "general-purpose", description: "Audit the router" },
    now,
  );

describe("reduceSubagentEvent", () => {
  it("creates a running row from the created channel", () => {
    const [run] = created(1_000);
    expect(run).toMatchObject({
      id: "agent-1",
      type: "general-purpose",
      description: "Audit the router",
      status: "running",
      startedAt: 1_000,
    });
  });

  it("accumulates live tokens and keeps the start time", () => {
    const started = created(1_000);
    const first = reduceSubagentEvent(
      started,
      "subagents:usage",
      { id: "agent-1", usage: { totalTokens: 1200 }, model: "workbench/qoder/dfmodel", depth: 1 },
      1_500,
    );
    const second = reduceSubagentEvent(
      first,
      "subagents:usage",
      { id: "agent-1", usage: { totalTokens: 800 }, thinking: "high" },
      2_000,
    );
    const [run] = second;
    expect(run.tokens).toBe(2000);
    expect(run.model).toBe("workbench/qoder/dfmodel");
    expect(run.thinking).toBe("high");
    expect(run.startedAt).toBe(1_000);
    expect(run.updatedAt).toBe(2_000);
  });

  it("finalizes duration, tools and result on completion", () => {
    const started = created(1_000);
    const [run] = reduceSubagentEvent(
      started,
      "subagents:completed",
      {
        id: "agent-1",
        status: "completed",
        durationMs: 6_250,
        tokens: { total: 4_400 },
        toolUses: 9,
        result: "All routes checked.",
      },
      8_000,
    );
    expect(run).toMatchObject({
      status: "completed",
      durationMs: 6_250,
      tokens: 4_400,
      toolUses: 9,
      result: "All routes checked.",
    });
  });

  it("maps aborted failures to stopped and keeps the error", () => {
    const started = created(1_000);
    const [run] = reduceSubagentEvent(
      started,
      "subagents:failed",
      { id: "agent-1", status: "aborted", error: "aborted by user" },
      3_000,
    );
    expect(run.status).toBe("stopped");
    expect(run.error).toBe("aborted by user");
    expect(run.durationMs).toBe(2_000);
  });

  it("restarts the clock when a finished agent is resumed", () => {
    const [done] = reduceSubagentEvent(
      created(1_000),
      "subagents:completed",
      { id: "agent-1", durationMs: 500, result: "first pass" },
      2_000,
    );
    const [resumed] = reduceSubagentEvent(
      [done],
      "subagents:created",
      { id: "agent-1", type: "general-purpose", description: "Continue" },
      9_000,
    );
    expect(resumed.status).toBe("running");
    expect(resumed.startedAt).toBe(9_000);
    expect(resumed.result).toBeUndefined();
  });

  it("ignores payloads without an id and unknown channels", () => {
    expect(reduceSubagentEvent([], "subagents:created", { type: "x" })).toEqual([]);
    expect(reduceSubagentEvent(created(1), "subagents:steered", { id: "agent-1" })).toHaveLength(1);
  });
});

describe("trimSubagentRuns", () => {
  it("drops terminal rows after their display window", () => {
    const runs: SubagentRun[] = [
      {
        id: "old",
        type: "x",
        description: "old",
        status: "completed",
        startedAt: 0,
        updatedAt: 1_000,
      },
      {
        id: "live",
        type: "x",
        description: "live",
        status: "running",
        startedAt: 0,
        updatedAt: 1_000,
      },
    ];
    const kept = trimSubagentRuns(runs, 10 * 60_000);
    expect(kept.map((run) => run.id)).toEqual(["live"]);
  });
});

describe("subagentSignature", () => {
  it("changes when tokens or status change", () => {
    const base = created(1_000);
    const withTokens = reduceSubagentEvent(
      base,
      "subagents:usage",
      { id: "agent-1", usage: { totalTokens: 10 } },
      1_100,
    );
    expect(subagentSignature(base)).not.toBe(subagentSignature(withTokens));
  });
});

describe("nested agents", () => {
  const payload = (over: Record<string, unknown> = {}) => ({
    id: "a1", type: "Explore", description: "look", ...over,
  });

  /**
   * pi-subagents 0.26.2 began sending lifecycle events for nested and workflow
   * agents on the same channels. The strip lists the session's own fleet, so a
   * nested agent appearing there would be a row with no visible parent.
   */
  it("ignores an agent that belongs to another agent", () => {
    const runs = reduceSubagentEvent([], "subagents:started", payload({ parentAgentId: "parent" }));
    expect(runs).toHaveLength(0);
  });

  it("ignores an agent that belongs to a workflow", () => {
    const runs = reduceSubagentEvent([], "subagents:started", payload({ workflowId: "wf" }));
    expect(runs).toHaveLength(0);
  });

  it("still tracks a top-level agent", () => {
    const runs = reduceSubagentEvent([], "subagents:started", payload());
    expect(runs).toHaveLength(1);
    expect(runs[0].id).toBe("a1");
  });

  it("does not let a nested event mutate an existing run", () => {
    const started = reduceSubagentEvent([], "subagents:started", payload());
    // Same id, but now reported as nested: the existing row must be untouched.
    const after = reduceSubagentEvent(started, "subagents:failed", payload({ parentAgentId: "p" }));
    expect(after[0].status).toBe(started[0].status);
  });

  it("classifies an empty parent id as top level", () => {
    // The field arrives as "" on some emitters; that is not a parent.
    expect(isNestedAgent(payload({ parentAgentId: "" }))).toBe(false);
    expect(isNestedAgent(payload())).toBe(false);
    expect(isNestedAgent(payload({ parentAgentId: "p" }))).toBe(true);
  });
});
