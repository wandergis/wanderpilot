import { describe, expect, it } from "vitest";
import type { ChatItem } from "@pi-workbench/plugin-api";
import { interruptedTurns } from "./turn-completion";

const user = (id: string, extra: Record<string, unknown> = {}): ChatItem => ({
  kind: "user",
  id,
  text: id,
  timestamp: 0,
  ...extra,
});

const assistant = (id: string, text: string, extra: Record<string, unknown> = {}): ChatItem => ({
  kind: "assistant",
  id,
  text,
  thinking: "",
  streaming: false,
  timestamp: 0,
  ...extra,
});

const tool = (id: string): ChatItem => ({
  kind: "tool",
  id,
  callId: id,
  name: "bash",
  args: {},
  status: "ok",
  output: "",
  timestamp: 0,
});

describe("interrupted turns", () => {
  it("flags a prompt whose assistant messages stayed empty", () => {
    const items = [user("u1"), assistant("a1", ""), tool("t1")];
    expect([...interruptedTurns(items, false).keys()]).toEqual(["u1"]);
  });

  it("keeps turns that produced assistant text", () => {
    const items = [user("u1"), assistant("a1", "done")];
    expect(interruptedTurns(items, false).size).toBe(0);
  });

  it("leaves provider failures to the assistant error card", () => {
    const items = [user("u1"), assistant("a1", "", { error: "boom" })];
    expect(interruptedTurns(items, false).size).toBe(0);
  });

  it("does not flag the turn that is still running", () => {
    const items = [user("u1"), assistant("a1", "done"), user("u2"), assistant("a2", "", { streaming: true })];
    expect([...interruptedTurns(items, true).keys()]).toEqual([]);
    expect([...interruptedTurns(items, false).keys()]).toEqual(["u2"]);
  });

  it("ignores steer and queued messages as turn boundaries", () => {
    const items = [
      user("u1"),
      assistant("a1", ""),
      user("steer-1", { steer: true }),
      assistant("a2", ""),
      user("queued-1", { pending: true }),
    ];
    expect([...interruptedTurns(items, false).keys()]).toEqual(["u1"]);
  });

  it("reports every unfinished turn in history", () => {
    const items = [user("u1"), user("u2"), assistant("a1", "done")];
    expect([...interruptedTurns(items, false).keys()]).toEqual(["u1"]);
  });
});
