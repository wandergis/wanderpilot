import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { estimateContextBreakdown, type ContextMessage } from "./context-usage";

const text = (value: string) => ({ type: "text" as const, text: value });

describe("estimateContextBreakdown", () => {
  it("splits prompt sections, tool declarations, files, results and chat", () => {
    const messages: ContextMessage[] = [
      {
        role: "system",
        content: "base prompt",
        sections: {
          tools: "- read: read a file",
          skills: "skill list",
          project_context: "AGENTS.md instructions",
        },
      },
      { role: "user", content: [text("hello"), { type: "image" }] },
      {
        role: "assistant",
        content: [text("answer"), { type: "thinking", thinking: "reasoning" }],
        usage: { input: 100, cacheRead: 900, cacheWrite: 0 },
      },
      { role: "toolResult", toolName: "read", content: [text("file body")] },
      { role: "toolResult", toolName: "bash", content: [text("command output")] },
    ];
    const result = estimateContextBreakdown({
      messages,
      tools: [
        { name: "read", description: "Read a file", parameters: { type: "object" } },
        { name: "hidden", description: "Not declared" },
      ],
      activeToolNames: ["read"],
      usageTokens: 2_000,
    });
    const tokensOf = (kind: string) =>
      result.parts.find((part) => part.kind === kind)?.tokens ?? 0;
    assert.ok(tokensOf("system") > 0, "base system prompt is counted");
    assert.ok(tokensOf("tools") > 0, "tool declaration is counted");
    assert.ok(tokensOf("skills") > 0, "skills section is counted");
    assert.ok(tokensOf("memory") > 0, "project context is counted as memory");
    assert.ok(tokensOf("files") >= 1_200, "image and read result count as files");
    assert.ok(tokensOf("results") > 0, "non-read tool output counts as results");
    assert.ok(tokensOf("chat") > 0, "user and assistant text counts as chat");
    assert.equal(
      result.parts.reduce((sum, part) => sum + part.tokens, 0),
      2_000,
      "parts are scaled to the provider-reported prompt tokens",
    );
    assert.deepEqual(result.cache, { read: 900, total: 1_000 });
  });

  it("treats a removed prompt section as gone and ignores inactive tools", () => {
    const result = estimateContextBreakdown({
      messages: [
        { role: "system", content: "base", sections: { skills: "skills text" } },
        { role: "system", content: "", sections: { skills: null } },
      ],
      tools: [{ name: "read" }, { name: "deferred" }],
      activeToolNames: ["read"],
    });
    assert.equal(result.parts.find((part) => part.kind === "skills"), undefined);
    const tools = result.parts.find((part) => part.kind === "tools");
    assert.ok(tools && tools.tokens > 0, "only the active tool is declared");
    assert.equal(result.cache, null);
  });

  it("keeps estimates untouched when usage is unknown", () => {
    const result = estimateContextBreakdown({
      messages: [{ role: "user", content: "12345678" }],
      usageTokens: null,
    });
    assert.deepEqual(result.parts, [{ kind: "chat", tokens: 2 }]);
  });

  it("counts transcript tool declarations instead of the live registry", () => {
    const result = estimateContextBreakdown({
      messages: [
        {
          role: "system",
          content: "",
          toolsAdded: [{ name: "read", description: "Read a file" }],
        },
        { role: "system", content: "", toolsAdded: [{ name: "bash" }] },
      ],
      tools: [{ name: "live-only", description: "Must not be counted" }],
    });
    const tools = result.parts.find((part) => part.kind === "tools");
    const expected = Math.ceil(JSON.stringify([{ name: "read", description: "Read a file" }, { name: "bash" }]).length / 4);
    assert.equal(tools?.tokens, expected);
  });
});
