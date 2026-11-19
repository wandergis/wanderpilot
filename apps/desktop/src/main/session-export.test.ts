import { describe, expect, it } from "vitest";
import { renderSessionMarkdown } from "./session-export";

const line = (value: unknown) => JSON.stringify(value);

describe("renderSessionMarkdown", () => {
  it("keeps user and assistant turns and skips system prompts", () => {
    const raw = [
      line({ type: "session", id: "s1" }),
      line({ type: "message", message: { role: "system", content: "secret system prompt" } }),
      line({ type: "message", message: { role: "user", content: "Refactor the loader." } }),
      line({
        type: "message",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "Done." }],
        },
      }),
    ].join("\n");
    const { title, markdown } = renderSessionMarkdown(raw);
    expect(title).toBe("Refactor the loader.");
    expect(markdown).toContain("## You\n\nRefactor the loader.");
    expect(markdown).toContain("## Pi\n\nDone.");
    expect(markdown).not.toContain("secret system prompt");
  });

  it("renders tool calls and strips the prompt envelope", () => {
    const raw = [
      line({ type: "session", id: "s1" }),
      line({
        type: "message",
        message: {
          role: "user",
          content: "<workbench-context>files</workbench-context>\nWrite the file.",
        },
      }),
      line({
        type: "message",
        message: {
          role: "assistant",
          content: [
            { type: "text", text: "On it." },
            { type: "toolCall", name: "write", arguments: { path: "a.txt" } },
          ],
        },
      }),
    ].join("\n");
    const { markdown } = renderSessionMarkdown(raw);
    expect(markdown).toContain("Write the file.");
    expect(markdown).not.toContain("workbench-context");
    expect(markdown).toContain("> Tool call `write`");
    expect(markdown).toContain('"path": "a.txt"');
  });

  it("prefers the session name for the title", () => {
    const raw = [
      line({ type: "session", id: "s1" }),
      line({ type: "session_info", name: "Release notes" }),
      line({ type: "message", message: { role: "user", content: "hello" } }),
    ].join("\n");
    expect(renderSessionMarkdown(raw, "fallback").title).toBe("Release notes");
  });
});
