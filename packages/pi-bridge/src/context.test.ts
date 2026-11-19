import { describe, expect, it } from "vitest";
import { buildPrompt, stripPromptContext } from "./context";

describe("prompt context envelope", () => {
  it("returns plain text when nothing is attached", () => {
    expect(buildPrompt("hello")).toBe("hello");
    expect(buildPrompt({ text: "hello", context: [] })).toBe("hello");
  });

  it("appends a labelled document block", () => {
    const prompt = buildPrompt({
      text: "summarize",
      context: [{ label: "src/a.ts", text: "export const a = 1;" }],
    });
    expect(prompt.startsWith("summarize\n\n<workbench-context>")).toBe(true);
    expect(prompt).toContain('<document label="src/a.ts">');
    expect(prompt).toContain("export const a = 1;");
    expect(stripPromptContext(prompt)).toBe("summarize");
  });

  it("truncates oversized documents and marks them", () => {
    const prompt = buildPrompt({
      text: "read",
      context: [{ label: "big.txt", text: "x".repeat(50_000) }],
    });
    expect(prompt).toContain("[truncated]");
    expect(prompt.length).toBeLessThan(41_000);
  });

  it("escapes labels and keeps text without an envelope intact", () => {
    const prompt = buildPrompt({
      text: "hi",
      context: [{ label: 'a"<b>.ts', text: "body" }],
    });
    expect(prompt).toContain('label="a&quot;&lt;b&gt;.ts"');
    expect(stripPromptContext("plain message")).toBe("plain message");
  });

  it("appends memory before attached documents and strips both", () => {
    const prompt = buildPrompt({
      text: "review this",
      memory: '<workbench-memory scopes="global">\n- Uses pnpm.\n</workbench-memory>',
      context: [{ label: "notes.md", text: "hello" }],
    });
    expect(prompt.indexOf("<workbench-memory")).toBeLessThan(
      prompt.indexOf("<workbench-context>"),
    );
    expect(stripPromptContext(prompt)).toBe("review this");
  });

  it("keeps memory-only prompts readable in history", () => {
    const prompt = buildPrompt({
      text: "hi",
      memory: '<workbench-memory scopes="project">\n- Electron 43.\n</workbench-memory>',
    });
    expect(prompt).toContain("<workbench-memory");
    expect(stripPromptContext(prompt)).toBe("hi");
  });
});
