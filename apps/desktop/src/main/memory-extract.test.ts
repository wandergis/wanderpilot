import { describe, expect, it } from "vitest";
import type { ChatItem } from "@pi-workbench/plugin-api";
import {
  buildMemoryDigest,
  lastAssistantId,
  parseMemoryCandidates,
} from "./memory-extract";

const user = (id: string, text: string): ChatItem => ({
  kind: "user",
  id,
  text,
  timestamp: 1,
});

const assistant = (id: string, text: string): ChatItem => ({
  kind: "assistant",
  id,
  text,
  thinking: "",
  streaming: false,
  timestamp: 2,
});

const tool: ChatItem = {
  kind: "tool",
  id: "t1",
  callId: "c1",
  name: "read",
  args: {},
  status: "ok",
  output: "SECRET TOOL OUTPUT sk-abcdefghijklmnopqrstuvwxyz",
  timestamp: 3,
};

describe("buildMemoryDigest", () => {
  it("keeps the last turn's user and assistant prose only", () => {
    const digest = buildMemoryDigest([
      user("u1", "older turn"),
      assistant("a1", "older answer"),
      user("u2", "Use pnpm for this repo."),
      tool,
      assistant("a2", "Understood."),
    ]);
    expect(digest).toContain("User: Use pnpm for this repo.");
    expect(digest).toContain("Assistant: Understood.");
    expect(digest).not.toContain("older turn");
    expect(digest).not.toContain("SECRET TOOL OUTPUT");
    expect(lastAssistantId([user("u2", "x"), assistant("a2", "y")])).toBe("a2");
  });

  it("returns an empty digest without a user turn", () => {
    expect(buildMemoryDigest([assistant("a1", "orphan")])).toBe("");
  });
});

describe("parseMemoryCandidates", () => {
  it("accepts fenced output and drops weak or duplicate facts", () => {
    const raw = [
      "```json",
      "[",
      '{"scope":"project","title":"Package manager","text":"This repo uses pnpm for installs.","category":"convention"},',
      '{"scope":"project","title":"Dup","text":"This repo uses pnpm for installs.","category":"convention"},',
      '{"scope":"global","text":"short"},',
      '{"scope":"nope","text":"This scope is not valid at all."}',
      "]",
      "```",
    ].join("\n");
    const parsed = parseMemoryCandidates(raw);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      scope: "project",
      title: "Package manager",
      category: "convention",
    });
  });

  it("blocks secrets and caps the result at three", () => {
    const items = [
      { scope: "global", text: "My API key is sk-abcdefghijklmnopqrstuvwxyz123456" },
      ...Array.from({ length: 5 }, (_, index) => ({
        scope: "global",
        text: `Durable preference number ${index} that is long enough.`,
      })),
    ];
    const parsed = parseMemoryCandidates(JSON.stringify(items));
    expect(parsed).toHaveLength(3);
    expect(parsed.some((entry) => entry.text.includes("sk-"))).toBe(false);
  });

  it("accepts a wrapper object and ignores prose around the array", () => {
    const raw =
      'Here you go:\n{"memories":[{"scope":"global","text":"Replies in Simplified Chinese."}]}\nDone.';
    expect(parseMemoryCandidates(raw)).toEqual([
      { scope: "global", text: "Replies in Simplified Chinese.", title: undefined, category: undefined },
    ]);
  });
});
