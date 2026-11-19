import { describe, expect, it } from "vitest";
import type { ChatItem, PluginSnapshot } from "@pi-workbench/plugin-api";
import { groupConversation } from "../chat-grouping";

const plugins: PluginSnapshot[] = [];

const user = (id: string): ChatItem => ({ kind: "user", id, text: id, timestamp: 0 });

const assistant = (
  id: string,
  text: string,
  thinking = "",
  streaming = false,
): ChatItem => ({
  kind: "assistant",
  id,
  text,
  thinking,
  streaming,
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

const kinds = (running: boolean, items: ChatItem[]) =>
  groupConversation(items, plugins, running, false).map((entry) => entry.kind);

describe("chat grouping", () => {
  it("folds a thought that follows a run into that run", () => {
    const items = [
      user("u1"),
      tool("t1"),
      tool("t2"),
      assistant("a1", "", "thinking"),
      assistant("a2", "done"),
    ];

    const entries = groupConversation(items, plugins, false, false);
    expect(entries.map((entry) => entry.kind)).toEqual([
      "user",
      "tool-run",
      "assistant",
    ]);
    const run = entries[1];
    expect(run.kind === "tool-run" && run.steps.map((step) => step.kind)).toEqual([
      "tool",
      "tool",
      "thought",
    ]);
  });

  it("folds intermediate commentary into the finished run", () => {
    const items = [
      user("u1"),
      tool("t1"),
      assistant("a1", "building the card"),
      tool("t2"),
      assistant("a2", "all done"),
    ];

    const entries = groupConversation(items, plugins, false, false);
    expect(entries.map((entry) => entry.kind)).toEqual([
      "user",
      "tool-run",
      "assistant",
    ]);
    const run = entries[1];
    expect(run.kind === "tool-run" && run.steps.map((step) => step.kind)).toEqual([
      "tool",
      "note",
      "tool",
    ]);
    expect(entries[2].kind === "assistant" && entries[2].text).toBe("all done");
  });

  it("keeps the live commentary outside the group while the turn runs", () => {
    expect(
      kinds(true, [
        user("u1"),
        tool("t1"),
        assistant("a1", "building the card"),
        tool("t2"),
        assistant("a2", "streaming", "", true),
      ]),
    ).toEqual(["user", "tool", "assistant", "tool", "assistant"]);
  });

  it("collapses the previous turn while the next one runs", () => {
    const items = [
      user("u1"),
      tool("t1"),
      assistant("a1", "first answer"),
      user("u2"),
      tool("t2"),
      assistant("a2", "second answer", "", true),
    ];
    const entries = groupConversation(items, plugins, true, false);
    expect(entries.map((entry) => entry.kind)).toEqual([
      "user",
      "tool",
      "assistant",
      "user",
      "tool",
      "assistant",
    ]);
  });
});
