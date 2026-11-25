import { describe, expect, it } from "vitest";
import {
  annotationSummary,
  isAnnotationPrompt,
  parseAnnotationMessage,
} from "./annotation-message";

/** The exact shape `annotationPrompt` produces in the browser panel. */
const PROMPT = `The user annotated elements in the built-in browser.
Page: https://example.com/pricing

Treat every comment below as a change the user wants in this page.

1. main > h1
   element text: "Pricing"
   comment: Make this smaller

2. section#plans > div:nth-of-type(2)
   comment: Align the cards

Screenshot: /tmp/shot.png`;

describe("isAnnotationPrompt", () => {
  it("recognises the header", () => {
    expect(isAnnotationPrompt(PROMPT)).toBe(true);
  });

  it("ignores ordinary text", () => {
    expect(isAnnotationPrompt("summarise this file")).toBe(false);
    expect(isAnnotationPrompt("")).toBe(false);
  });

  it("does not match when the header merely appears later", () => {
    expect(isAnnotationPrompt("look at this\nThe user annotated elements in the built-in browser.")).toBe(false);
  });
});

describe("parseAnnotationMessage", () => {
  it("extracts every annotation", () => {
    const parsed = parseAnnotationMessage(PROMPT);
    expect(parsed?.entries).toHaveLength(2);
    expect(parsed?.entries[0]).toEqual({
      selector: "main > h1",
      elementText: "Pricing",
      comment: "Make this smaller",
    });
  });

  it("keeps an entry whose element had no text", () => {
    const parsed = parseAnnotationMessage(PROMPT);
    expect(parsed?.entries[1]).toEqual({
      selector: "section#plans > div:nth-of-type(2)",
      comment: "Align the cards",
    });
  });

  it("keeps the page and the screenshot path", () => {
    const parsed = parseAnnotationMessage(PROMPT);
    expect(parsed?.page).toBe("https://example.com/pricing");
    expect(parsed?.screenshot).toBe("/tmp/shot.png");
  });

  it("returns undefined for text that is not an annotation", () => {
    expect(parseAnnotationMessage("hello")).toBeUndefined();
  });

  it("returns undefined when there is nothing to summarise", () => {
    // A header with no entries has no chip worth showing; the raw text is more
    // honest than an empty one.
    expect(parseAnnotationMessage("The user annotated elements in the built-in browser.")).toBeUndefined();
  });

  it("survives a comment containing markup", () => {
    const parsed = parseAnnotationMessage(
      `The user annotated elements in the built-in browser.\n\n1. div\n   comment: use <b>bold</b> & "quotes"`,
    );
    expect(parsed?.entries[0].comment).toBe('use <b>bold</b> & "quotes"');
  });

  it("survives a selector that itself contains a dot", () => {
    const parsed = parseAnnotationMessage(
      `The user annotated elements in the built-in browser.\n\n1. .card.v2 > span\n   comment: tighten`,
    );
    expect(parsed?.entries[0].selector).toBe(".card.v2 > span");
  });

  it("takes a multi-digit index", () => {
    const many = [
      "The user annotated elements in the built-in browser.",
      "",
      ...Array.from({ length: 12 }, (_, i) => `${i + 1}. div:nth-child(${i + 1})\n   comment: c${i}`),
    ].join("\n");
    const parsed = parseAnnotationMessage(many);
    expect(parsed?.entries).toHaveLength(12);
    expect(parsed?.entries[11].selector).toBe("div:nth-child(12)");
  });

  it("keeps a malformed element-text value instead of dropping the line", () => {
    const parsed = parseAnnotationMessage(
      `The user annotated elements in the built-in browser.\n\n1. div\n   element text: unquoted value\n   comment: c`,
    );
    expect(parsed?.entries[0].elementText).toBe("unquoted value");
  });
});

describe("annotationSummary", () => {
  it("shows the host", () => {
    expect(annotationSummary({ entries: [], page: "https://example.com/a/b" })).toBe("example.com");
  });

  it("stays empty for a local file or a missing page", () => {
    expect(annotationSummary({ entries: [], page: "file:///tmp/x.html" })).toBe("");
    expect(annotationSummary({ entries: [] })).toBe("");
  });
});