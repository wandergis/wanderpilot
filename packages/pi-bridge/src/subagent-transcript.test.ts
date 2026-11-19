import { describe, expect, it } from "vitest";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatItem } from "@pi-workbench/plugin-api";
import {
  isSubagentOutputPath,
  parseSubagentChat,
  subagentOutputPath,
} from "./subagent-transcript";

const agentItem: ChatItem = {
  kind: "tool",
  id: "tool-a1",
  callId: "a1",
  name: "Agent",
  args: { description: "Scan renderer" },
  status: "ok",
  output:
    "Agent started in background.\nAgent ID: agent-42\nType: Explore\n" +
    "Description: Scan renderer\nOutput file: /tmp/pi-subagents-501/x/agent-42.output",
  timestamp: 1,
};

describe("subagentOutputPath", () => {
  it("reads the path from the Agent tool result text", () => {
    expect(subagentOutputPath([agentItem], "agent-42")).toBe(
      "/tmp/pi-subagents-501/x/agent-42.output",
    );
  });

  it("ignores results for other agents", () => {
    expect(subagentOutputPath([agentItem], "other")).toBeUndefined();
  });

  it("only accepts temp-dir files named after the agent", () => {
    const path = join(tmpdir(), "pi-subagents-501", "agent-42.output");
    expect(isSubagentOutputPath(path, "agent-42")).toBe(true);
    expect(isSubagentOutputPath(path, "other")).toBe(false);
    expect(isSubagentOutputPath("/etc/passwd", "agent-42")).toBe(false);
  });
});

describe("parseSubagentChat", () => {
  const lines = [
    { type: "user", message: { role: "user", content: "List the renderer files." } },
    {
      type: "assistant",
      message: {
        role: "assistant",
        timestamp: 1_700_000_000_000,
        usage: { input: 100, output: 20, cacheRead: 300, cacheWrite: 0, totalTokens: 120 },
        content: [
          { type: "thinking", thinking: "I should start with the entry points." },
          { type: "text", text: "Scanning now." },
          { type: "toolCall", id: "call-1", name: "ls", arguments: { path: "src" } },
        ],
      },
    },
    {
      type: "toolResult",
      message: {
        role: "toolResult",
        toolCallId: "call-1",
        toolName: "ls",
        durationMs: 42,
        content: [{ type: "text", text: "App.tsx\nmain.tsx" }],
      },
    },
  ];
  const raw = lines.map((line) => JSON.stringify(line)).join("\n");

  it("rebuilds the same ChatItem shapes the main stream renders", () => {
    const items = parseSubagentChat(raw);
    expect(items.map((item) => item.kind)).toEqual(["user", "assistant", "tool"]);
    expect(items[1]).toMatchObject({
      kind: "assistant",
      text: "Scanning now.",
      thinking: "I should start with the entry points.",
      streaming: false,
      usage: { totalTokens: 120 },
    });
    expect(items[2]).toMatchObject({
      kind: "tool",
      callId: "call-1",
      name: "ls",
      args: { path: "src" },
      status: "ok",
      output: "App.tsx\nmain.tsx",
      durationMs: 42,
    });
  });

  it("skips broken lines and keeps a notice when a result has no call", () => {
    const noisy = `not json\n${raw}`;
    expect(parseSubagentChat(noisy)).toHaveLength(3);
    const orphan = parseSubagentChat(
      JSON.stringify({
        type: "toolResult",
        message: {
          role: "toolResult",
          toolCallId: "missing",
          toolName: "grep",
          isError: true,
          content: "boom",
        },
      }),
    );
    expect(orphan[0]).toMatchObject({ kind: "notice", tone: "error" });
  });
});
