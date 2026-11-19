import { describe, expect, it } from "vitest";
import { preserveHardBreaks } from "./markdown-text";

describe("preserveHardBreaks", () => {
  it("turns a single newline inside a paragraph into a hard break", () => {
    expect(preserveHardBreaks("first line\nsecond line")).toBe("first line  \nsecond line");
  });

  it("leaves blank lines alone", () => {
    expect(preserveHardBreaks("a\n\nb")).toBe("a\n\nb");
  });

  it("keeps fenced code untouched", () => {
    const source = ["```ts", "const a = 1;", "const b = 2;", "```"].join("\n");
    expect(preserveHardBreaks(source)).toBe(source);
  });

  it("keeps tildes fences and nested backticks untouched", () => {
    const source = ["~~~md", "```ts", "const a = 1;", "```", "~~~"].join("\n");
    expect(preserveHardBreaks(source)).toBe(source);
  });

  it("does not rewrite table rows", () => {
    const source = ["| a | b |", "| --- | --- |", "| 1 | 2 |"].join("\n");
    expect(preserveHardBreaks(source)).toBe(source);
  });

  it("keeps list items on their own hard break", () => {
    expect(preserveHardBreaks("- one\n- two")).toBe("- one  \n- two");
  });

  it("does not touch indented code", () => {
    const source = "    const a = 1;\n    const b = 2;";
    expect(preserveHardBreaks(source)).toBe(source);
  });
});
