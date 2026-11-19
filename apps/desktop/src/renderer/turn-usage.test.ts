import { describe, expect, it } from "vitest";
import type { ChatItem, TokenUsage } from "@pi-workbench/plugin-api";
import { isFinalAssistantText, turnUsage } from "./turn-usage";

const usage = (totalTokens: number, input: number, output: number): TokenUsage => ({
  input,
  output,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens,
  cost: 0,
});

const user = (id: string): ChatItem => ({ kind: "user", id, text: id, timestamp: 0 });

const assistant = (id: string, text: string, tokens?: TokenUsage): ChatItem => ({
  kind: "assistant",
  id,
  text,
  thinking: "",
  streaming: false,
  usage: tokens,
  timestamp: 0,
});

const tool = (id: string): ChatItem => ({
  kind: "tool",
  id,
  callId: id,
  name: "read",
  args: {},
  status: "ok",
  output: "",
  timestamp: 0,
});

describe("turn token usage", () => {
  it("reports one aggregate on the last written assistant message of a turn", () => {
    const items = [
      user("u1"),
      assistant("a1", "first", usage(1000, 100, 10)),
      tool("t1"),
      assistant("a2", "second", usage(1600, 200, 20)),
    ];
    expect(turnUsage(items, 1)).toBeUndefined();
    expect(turnUsage(items, 3)).toEqual({
      input: 300,
      output: 30,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 1600,
      cost: 0,
    });
  });

  it("does not merge usage across user turns", () => {
    const items = [
      user("u1"),
      assistant("a1", "first", usage(900, 90, 9)),
      user("u2"),
      assistant("a2", "second", usage(1200, 120, 12)),
    ];
    expect(turnUsage(items, 1)).toMatchObject({ input: 90, output: 9, totalTokens: 900 });
    expect(turnUsage(items, 3)).toMatchObject({ input: 120, output: 12, totalTokens: 1200 });
  });

  it("stays hidden when the turn has no usage", () => {
    expect(turnUsage([user("u1"), assistant("a1", "done")], 1)).toBeUndefined();
  });
});

describe("final assistant text", () => {
  it("only marks the last written reply of a turn", () => {
    const items = [
      user("u1"),
      assistant("a1", "patching the header"),
      tool("t1"),
      assistant("a2", "now the footer"),
      tool("t2"),
      assistant("a3", "all done"),
    ];
    expect(isFinalAssistantText(items, 1)).toBe(false);
    expect(isFinalAssistantText(items, 3)).toBe(false);
    expect(isFinalAssistantText(items, 5)).toBe(true);
  });

  it("does not treat thinking-only or user items as a final reply", () => {
    const thinkingOnly: ChatItem = {
      kind: "assistant",
      id: "a1",
      text: "",
      thinking: "hmm",
      streaming: false,
      timestamp: 0,
    };
    expect(isFinalAssistantText([user("u1"), thinkingOnly], 1)).toBe(false);
    expect(isFinalAssistantText([user("u1"), assistant("a2", "done")], 0)).toBe(false);
  });

  it("waits for a running turn to settle", () => {
    const items = [user("u1"), tool("t1"), assistant("a1", "still working")];
    expect(isFinalAssistantText(items, 2, true)).toBe(false);
    expect(isFinalAssistantText(items, 2, false)).toBe(true);
  });

  it("keeps earlier turns final while a later turn runs", () => {
    const items = [
      user("u1"),
      assistant("a1", "first"),
      user("u2"),
      tool("t1"),
      assistant("a2", "working"),
    ];
    expect(isFinalAssistantText(items, 1, true)).toBe(true);
    expect(isFinalAssistantText(items, 4, true)).toBe(false);
  });

  it("treats steer prompts as part of the open turn", () => {
    const items: ChatItem[] = [
      user("u1"),
      assistant("a1", "working"),
      { kind: "user", id: "u2", text: "steer", timestamp: 0, steer: true },
      tool("t1"),
      assistant("a2", "done"),
    ];
    expect(isFinalAssistantText(items, 1, true)).toBe(false);
    expect(isFinalAssistantText(items, 1, false)).toBe(false);
  });
});
