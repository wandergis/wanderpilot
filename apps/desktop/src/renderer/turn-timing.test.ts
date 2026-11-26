import { describe, expect, it } from "vitest";
import type { ChatItem } from "@wanderpilot/plugin-api";
import {
  formatMessageTime,
  formatWorkedDuration,
  turnElapsedMs,
  turnFinishedAt,
} from "./turn-timing";

const user = (id: string, timestamp: number, steer = false): ChatItem => ({
  kind: "user",
  id,
  text: id,
  timestamp,
  steer,
});

const assistant = (
  id: string,
  timestamp: number,
  options: { text?: string; streaming?: boolean } = {},
): ChatItem => ({
  kind: "assistant",
  id,
  text: options.text ?? "done",
  thinking: "",
  streaming: options.streaming ?? false,
  timestamp,
});

const tool = (id: string, timestamp: number): ChatItem => ({
  kind: "tool",
  id,
  callId: id,
  name: "read",
  args: {},
  status: "ok",
  output: "",
  timestamp,
});

describe("turnElapsedMs", () => {
  it("reports one duration on the last assistant message of a tool-using turn", () => {
    const items = [
      user("ask", 1_000),
      assistant("first", 3_000, { text: "" }),
      tool("read", 5_000),
      assistant("last", 19_000),
    ];
    expect(turnElapsedMs(items, 0)).toBeUndefined();
    expect(turnElapsedMs(items, 1)).toBeUndefined();
    expect(turnElapsedMs(items, 2)).toBeUndefined();
    expect(turnElapsedMs(items, 3)).toBe(18_000);
  });

  it("does not report while the last message is still streaming", () => {
    const items = [user("ask", 1_000), assistant("reply", 5_000, { streaming: true })];
    expect(turnElapsedMs(items, 1)).toBeUndefined();
  });

  it("starts the clock at the original prompt when a steer message interrupts", () => {
    const items = [
      user("ask", 1_000),
      user("steer", 4_000, true),
      assistant("reply", 11_000),
    ];
    expect(turnElapsedMs(items, 2)).toBe(10_000);
  });

  it("holds the duration until the running turn settles", () => {
    const live = [
      user("ask", 1_000),
      tool("read", 5_000),
      assistant("reply", 11_000),
    ];
    expect(turnElapsedMs(live, 2, true)).toBeUndefined();
    expect(turnElapsedMs(live, 2, false)).toBe(10_000);
  });

  it("reports earlier turns while a later turn runs", () => {
    const items = [
      user("ask", 1_000),
      assistant("first", 5_000),
      user("again", 9_000),
      assistant("working", 15_000),
    ];
    expect(turnElapsedMs(items, 1, true)).toBe(4_000);
    expect(turnElapsedMs(items, 3, true)).toBeUndefined();
  });
});

describe("formatWorkedDuration", () => {
  it("uses compact units", () => {
    expect(formatWorkedDuration(820)).toBe("820ms");
    expect(formatWorkedDuration(18_200)).toBe("18s");
    expect(formatWorkedDuration(127_000)).toBe("2m 7s");
    expect(formatWorkedDuration(3_840_000)).toBe("1h 4m");
  });
});

describe("formatMessageTime", () => {
  it("includes date and minute in the active locale", () => {
    const timestamp = new Date(2026, 10, 16, 10, 33).getTime();
    expect(formatMessageTime(timestamp, "en")).toMatch(/11\/16.*10:33/);
    expect(formatMessageTime(timestamp, "zh-CN")).toMatch(/11\/16.*10:33/);
  });
});

describe("turnFinishedAt", () => {
  it("reports the instant the turn ended, not the prompt's", () => {
    const items = [user("ask", 1_000), assistant("reply", 43_000), tool("t", 44_000)];
    expect(turnFinishedAt(items, 1)).toBe(44_000);
  });

  it("agrees with turnElapsedMs about where the turn ends", () => {
    const items = [user("ask", 1_000), assistant("reply", 43_000), tool("t", 44_000)];
    expect(turnFinishedAt(items, 1)! - items[0]!.timestamp).toBe(turnElapsedMs(items, 1));
  });

  it("stays silent while the turn is still streaming", () => {
    const items = [user("ask", 1_000), assistant("reply", 2_000, { streaming: true })];
    expect(turnFinishedAt(items, 1)).toBeUndefined();
  });

  it("only reports on the last visible assistant message of the turn", () => {
    const items = [user("ask", 1_000), assistant("first", 2_000), assistant("second", 3_000)];
    expect(turnFinishedAt(items, 1)).toBeUndefined();
    expect(turnFinishedAt(items, 2)).toBe(3_000);
  });

  it("ignores an empty assistant card between the prompt and the answer", () => {
    const items = [user("ask", 1_000), assistant("empty", 1_500, { text: "" }), assistant("done", 4_000)];
    expect(turnFinishedAt(items, 2)).toBe(4_000);
  });
});
