import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Automation } from "@wanderpilot/plugin-api";
import {
  AutomationService,
  describeSchedule,
  inputError,
  MAX_AUTOMATIONS,
  nextRunAt,
  sanitizeAutomations,
  scheduleError,
} from "./automations";

const local = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  new Date(year, month - 1, day, hour, minute, 0, 0);

describe("nextRunAt", () => {
  it("adds the interval for minute schedules", () => {
    const from = local(2026, 3, 4, 10, 0);
    expect(nextRunAt({ kind: "minutes", every: 15 }, from)).toBe(from.getTime() + 15 * 60_000);
  });

  it("uses the same day when the clock is still ahead", () => {
    const from = local(2026, 3, 4, 8, 15);
    expect(nextRunAt({ kind: "daily", time: "09:30" }, from)).toBe(
      local(2026, 3, 4, 9, 30).getTime(),
    );
  });

  it("rolls to tomorrow when today's clock already passed", () => {
    const from = local(2026, 3, 4, 10, 0);
    expect(nextRunAt({ kind: "daily", time: "09:30" }, from)).toBe(
      local(2026, 3, 5, 9, 30).getTime(),
    );
  });

  it("skips the weekend for weekday schedules", () => {
    // 2026-03-06 is a Friday.
    const friday = local(2026, 3, 6, 19, 0);
    expect(nextRunAt({ kind: "weekdays", time: "09:00" }, friday)).toBe(
      local(2026, 3, 9, 9, 0).getTime(),
    );
    // 2026-03-07 is a Saturday.
    const saturday = local(2026, 3, 7, 12, 0);
    expect(nextRunAt({ kind: "weekdays", time: "09:00" }, saturday)).toBe(
      local(2026, 3, 9, 9, 0).getTime(),
    );
  });
});

describe("schedule validation", () => {
  it("rejects out-of-range intervals and malformed times", () => {
    expect(scheduleError({ kind: "minutes", every: 0 })).toMatch(/between/);
    expect(scheduleError({ kind: "minutes", every: 1441 })).toMatch(/between/);
    expect(scheduleError({ kind: "minutes", every: 5.5 })).toMatch(/between/);
    expect(scheduleError({ kind: "daily", time: "24:00" })).toMatch(/09:30/);
    expect(scheduleError({ kind: "weekdays", time: "9:5" })).toMatch(/09:30/);
    expect(scheduleError({ kind: "daily", time: "23:59" })).toBeUndefined();
    expect(scheduleError({ kind: "weekdays", time: "00:00" })).toBeUndefined();
  });

  it("requires a name and a prompt", () => {
    const schedule = { kind: "minutes", every: 30 } as const;
    expect(inputError({ name: " ", prompt: "x", schedule })).toMatch(/name/i);
    expect(inputError({ name: "x".repeat(81), prompt: "x", schedule })).toMatch(/80/);
    expect(inputError({ name: "Nightly", prompt: " ", schedule })).toMatch(/agent/);
    expect(inputError({ name: "Nightly", prompt: "Summarize", schedule })).toBeUndefined();
  });

  it("describes schedules for the UI", () => {
    expect(describeSchedule({ kind: "minutes", every: 30 })).toBe("Every 30 min");
    expect(describeSchedule({ kind: "minutes", every: 60 })).toBe("Every 1 hour");
    expect(describeSchedule({ kind: "daily", time: "09:00" })).toBe("Daily at 09:00");
    expect(describeSchedule({ kind: "weekdays", time: "18:30" })).toBe("Weekdays at 18:30");
  });
});

describe("sanitizeAutomations", () => {
  const valid = {
    id: "a1b2c3d4-0000-4000-8000-000000000000",
    name: "Nightly review",
    prompt: "Summarize the diff",
    schedule: { kind: "daily", time: "22:00" },
    workspace: "/tmp/work",
    enabled: true,
    createdAt: 1,
    runs: 2,
  };

  it("keeps valid entries and drops junk", () => {
    const result = sanitizeAutomations([
      valid,
      { ...valid, id: "short" },
      { ...valid, id: "a1b2c3d4-1111-4000-8000-000000000000", prompt: "" },
      "nope",
      null,
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("Nightly review");
    expect(result[0].runs).toBe(2);
  });

  it("dedupes ids and caps the list", () => {
    const many = Array.from({ length: MAX_AUTOMATIONS + 5 }, (_, index) => ({
      ...valid,
      id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    }));
    expect(sanitizeAutomations([...many, many[0]])).toHaveLength(MAX_AUTOMATIONS);
  });

  it("ignores non-array input", () => {
    expect(sanitizeAutomations(undefined)).toEqual([]);
    expect(sanitizeAutomations({})).toEqual([]);
  });
});

describe("AutomationService", () => {
  let dir: string;
  let file: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "wander-automations-"));
    file = join(dir, "automations.json");
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const service = (
    run: (automation: Automation) => Promise<{ sessionId: string; text: string }>,
    overrides: Partial<{ busy: boolean; workspace: string; now: () => number }> = {},
  ) => {
    const events: Automation[][] = [];
    const instance = new AutomationService({
      file,
      currentWorkspace: () => overrides.workspace ?? "/tmp/work",
      isBusy: () => overrides.busy ?? false,
      run,
      onChange: (list) => events.push(list),
      now: overrides.now ?? (() => local(2026, 3, 4, 10, 0).getTime()),
      tickMs: 1_000_000,
    });
    return { instance, events };
  };

  it("creates, persists and reloads a task", async () => {
    const { instance } = service(async () => ({ sessionId: "s1", text: "ok" }));
    await instance.initialize();
    const list = await instance.create({
      name: "Morning digest",
      prompt: "Summarize open changes",
      schedule: { kind: "weekdays", time: "09:00" },
    });
    expect(list).toHaveLength(1);
    expect(list[0].workspace).toBe("/tmp/work");
    expect(list[0].nextRunAt).toBe(local(2026, 3, 5, 9, 0).getTime());
    instance.dispose();

    const stored = JSON.parse(await readFile(file, "utf8"));
    expect(stored[0].name).toBe("Morning digest");

    const reloaded = service(async () => ({ sessionId: "s1", text: "ok" }));
    await reloaded.instance.initialize();
    expect(reloaded.instance.list()).toHaveLength(1);
    reloaded.instance.dispose();
  });

  it("runs a task, records its session and advances the schedule", async () => {
    const { instance, events } = service(async () => ({
      sessionId: "child-session",
      text: "All clear",
    }));
    await instance.initialize();
    const [created] = await instance.create({
      name: "Nightly review",
      prompt: "Review",
      schedule: { kind: "daily", time: "09:00" },
    });
    const list = await instance.runNow(created.id);
    expect(list[0].runs).toBe(1);
    expect(list[0].lastStatus).toBe("ok");
    expect(list[0].lastText).toBe("All clear");
    expect(list[0].sessionId).toBe("child-session");
    expect(list[0].nextRunAt).toBe(local(2026, 3, 5, 9, 0).getTime());
    expect(events.at(-1)?.[0].lastStatus).toBe("ok");
    instance.dispose();
  });

  it("records failures instead of throwing", async () => {
    const { instance } = service(async () => {
      throw new Error("model offline");
    });
    await instance.initialize();
    const [created] = await instance.create({
      name: "Nightly review",
      prompt: "Review",
      schedule: { kind: "minutes", every: 30 },
    });
    const list = await instance.runNow(created.id);
    expect(list[0].lastStatus).toBe("error");
    expect(list[0].lastText).toBe("model offline");
    instance.dispose();
  });

  it("only ticks tasks for the open workspace", async () => {
    const calls: string[] = [];
    const { instance } = service(
      async (automation) => {
        calls.push(automation.name);
        return { sessionId: "s", text: "done" };
      },
      { workspace: "/tmp/other" },
    );
    await instance.initialize();
    await instance.create({
      name: "Nightly review",
      prompt: "Review",
      schedule: { kind: "minutes", every: 1 },
    });
    await instance.tick();
    expect(calls).toEqual([]);
    instance.dispose();
  });

  it("waits while a foreground turn is running", async () => {
    const calls: string[] = [];
    const { instance } = service(
      async () => {
        calls.push("run");
        return { sessionId: "s", text: "done" };
      },
      { busy: true },
    );
    await instance.initialize();
    await instance.create({
      name: "Nightly review",
      prompt: "Review",
      schedule: { kind: "minutes", every: 1 },
    });
    await instance.tick();
    expect(calls).toEqual([]);
    instance.dispose();
  });

  it("updates, disables and removes tasks", async () => {
    const { instance } = service(async () => ({ sessionId: "s", text: "ok" }));
    await instance.initialize();
    const [created] = await instance.create({
      name: "Nightly review",
      prompt: "Review",
      schedule: { kind: "daily", time: "09:00" },
    });
    const disabled = await instance.update(created.id, { enabled: false });
    expect(disabled[0].enabled).toBe(false);
    expect(disabled[0].nextRunAt).toBeUndefined();
    const renamed = await instance.update(created.id, { name: "Weekly review" });
    expect(renamed[0].name).toBe("Weekly review");
    expect(await instance.remove(created.id)).toEqual([]);
    instance.dispose();
  });

  it("rejects invalid input and unknown ids", async () => {
    const { instance } = service(async () => ({ sessionId: "s", text: "ok" }));
    await instance.initialize();
    await expect(
      instance.create({ name: "", prompt: "x", schedule: { kind: "minutes", every: 5 } }),
    ).rejects.toThrow(/name/i);
    await expect(instance.runNow("missing")).rejects.toThrow(/Unknown/);
    await expect(instance.update("missing", { name: "x" })).rejects.toThrow(/Unknown/);
    instance.dispose();
  });
});
