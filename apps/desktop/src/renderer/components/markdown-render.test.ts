import { describe, expect, it } from "vitest";
import { createHtmlRenderer } from "@pierre/words/html";
import { MARKDOWN_OPTIONS } from "./markdown-code";
import { preserveHardBreaks } from "./markdown-text";

function render(source: string): string {
  return createHtmlRenderer(MARKDOWN_OPTIONS).render(preserveHardBreaks(source), false, false).html;
}

describe("words markdown rendering", () => {
  it("keeps a hard break for a single newline", () => {
    const html = render("first line\nsecond line");
    expect(html).toContain("<br");
  });

  it("highlights fenced code through the shared workbench palette", () => {
    const html = render("```ts\nconst answer = 42;\n```");
    expect(html).toContain('data-markdown="code-block"');
    expect(html).toContain("--wb-hl-keyword");
    expect(html).toContain("--wb-hl-constant");
  });

  it("renders tables and lists", () => {
    const html = render("| a | b |\n| --- | --- |\n| 1 | 2 |\n\n- one\n- two");
    expect(html).toContain("<table");
    expect(html).toContain("<ul");
  });

  it("drops raw html and javascript links", () => {
    const html = render('<script>alert(1)</script>\n\n[x](javascript:alert(1))');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("javascript:");
  });

  it("supports cjk emphasis next to punctuation", () => {
    const html = render("这是**重点**，也要**加粗**。");
    expect(html).toContain("<strong");
  });

  it("renders a mermaid fence as inline svg", () => {
    const html = render("```mermaid\nflowchart LR\nA[开始] --> B[结束]\n```");
    expect(html).toContain('data-markdown="mermaid"');
    expect(html).toContain("<svg");
    expect(html).toContain("--pele-accent");
  });

  it("keeps an invalid mermaid fence as code", () => {
    const html = render("```mermaid\nnot a diagram\n```");
    expect(html).toContain('data-markdown="code-block"');
  });

  it("renders inline and display math as svg", () => {
    const inline = render("公式 $E=mc^2$ 结束");
    expect(inline).toContain('data-markdown="math"');
    const block = render("$$\na^2+b^2=c^2\n$$");
    expect(block).toContain('data-markdown="math-display"');
  });

  it("leaves dollar amounts as text", () => {
    const html = render("价格 $100 到 $200");
    expect(html).not.toContain('data-markdown="math');
    expect(html).toContain("$100");
  });
});
