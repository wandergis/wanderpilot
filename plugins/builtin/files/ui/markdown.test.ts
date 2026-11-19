import { describe, expect, it } from "vitest";
import { isMarkdownFile, renderMarkdown } from "./markdown.mjs";

describe("markdown preview", () => {
  it("renders headings, tables and task lists", () => {
    const html = renderMarkdown("# Title\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n- [x] done");
    expect(html).toContain('<h1 data-markdown="h1">Title</h1>');
    expect(html).toContain('<table data-markdown="table">');
    expect(html).toContain('type="checkbox"');
  });

  it("drops raw HTML instead of executing it", () => {
    const html = renderMarkdown('<img src=x onerror="alert(1)">\n\n<script>alert(1)</script>');
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("onerror");
  });

  it("drops javascript: links but keeps relative and external ones", () => {
    const html = renderMarkdown(
      "[bad](javascript:alert(1)) [doc](./docs/a.md) [web](https://example.com)",
    );
    expect(html).not.toContain("javascript:");
    expect(html).toContain('href="./docs/a.md"');
    expect(html).toContain('href="https://example.com" target="_blank"');
  });

  it("defers relative images to the file service", () => {
    const html = renderMarkdown("![shot](images/a.png) ![web](https://x.test/a.png)");
    expect(html).toContain('data-src="images/a.png"');
    expect(html).toContain('src="https://x.test/a.png"');
  });

  it("renders math as svg like chat", () => {
    const html = renderMarkdown("Inline $a^2+b^2$\n\n$$\n\\frac{1}{2}\n$$");
    expect(html).toContain('data-markdown="math"');
    expect(html).toContain('data-markdown="math-display"');
  });

  it("renders mermaid fences as svg like chat", () => {
    const html = renderMarkdown("```mermaid\ngraph LR\nA-->B\n```");
    expect(html).toContain('data-markdown="mermaid"');
    expect(html).toContain("<svg");
    // Diagram labels use the chat diagram size, not Pele's 16px default.
    expect(html).toContain("font:13px");
  });

  it("detects markdown names", () => {
    expect(isMarkdownFile("README.md")).toBe(true);
    expect(isMarkdownFile("notes.MDX")).toBe(true);
    expect(isMarkdownFile("main.ts")).toBe(false);
  });
});
