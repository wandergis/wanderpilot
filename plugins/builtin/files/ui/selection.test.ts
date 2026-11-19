import { describe, expect, it } from "vitest";
import { formatSelectionSnippet } from "./selection.mjs";

describe("formatSelectionSnippet", () => {
  it("wraps a selection with its workspace path and language", () => {
    expect(
      formatSelectionSnippet({
        path: "src/app.ts",
        language: "typescript",
        text: "const a = 1;\nconst b = 2;\n",
      }),
    ).toBe("`src/app.ts`\n\n```typescript\nconst a = 1;\nconst b = 2;\n```");
  });

  it("omits the fence language when unknown", () => {
    expect(
      formatSelectionSnippet({ path: "notes.txt", language: "text", text: "hello" }),
    ).toBe("`notes.txt`\n\n```\nhello\n```");
  });

  it("returns an empty string for blank selections", () => {
    expect(formatSelectionSnippet({ path: "a.ts", language: "typescript", text: "  \n" })).toBe("");
  });
});
