import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { coerceToolText } from "./engine";

/**
 * pi does not export its estimator, so reach it by path. It has to be the real
 * one: the whole point of these tests is that the function the app calls on
 * every request is the function that throws.
 */
const requireFromHere = createRequire(import.meta.url);
// By absolute path: the package's `exports` map does not expose its internals,
// so every subpath form is refused even though the file is right there.
const estimatePath = join(
  __dirname,
  "../../../node_modules/@earendil-works/pi-ai/dist/utils/estimate.js",
);
const { estimateMessageTokens } = requireFromHere(estimatePath) as {
  estimateMessageTokens: (message: unknown) => number;
};

describe("coerceToolText", () => {
  it("reads the documented {text} shape", () => {
    expect(coerceToolText({ text: "done", details: {} })).toBe("done");
  });

  it("reads the {content} shape the docs used to teach", () => {
    // example.md shipped this for a while; plugins in the wild still return it.
    expect(coerceToolText({ content: "No focus block is running." })).toBe(
      "No focus block is running.",
    );
  });

  it("reads a bare string", () => {
    expect(coerceToolText("plain text")).toBe("plain text");
  });

  it("reads a content array like pi's own tools", () => {
    expect(coerceToolText({ content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] })).toBe(
      "a\nb",
    );
  });

  it("skips blocks in a content array that have no text", () => {
    expect(coerceToolText({ content: [{ type: "text" }, { type: "text", text: "kept" }] })).toBe(
      "kept",
    );
  });

  it("never returns undefined for useless input", () => {
    for (const value of [undefined, null, {}, 42, [], { text: 123 }, { text: null }]) {
      const text = coerceToolText(value);
      expect(typeof text).toBe("string");
      expect(text.length).toBeGreaterThan(0);
    }
  });

  it("produces a block pi's estimator can read", () => {
    // The bug: a text block without `text` made every later request throw
    // "Cannot read properties of undefined (reading 'length')".
    const text = coerceToolText({ content: "hello" });
    const message = {
      role: "toolResult" as const,
      toolName: "x",
      content: [{ type: "text" as const, text }],
      timestamp: 0,
    };
    expect(() => estimateMessageTokens(message)).not.toThrow();
  });

  it("documents the failure it prevents", () => {
    // Guards against someone "simplifying" the helper away: this is what the
    // old wrapper produced, and it is unrecoverable.
    const poisoned = {
      role: "toolResult" as const,
      toolName: "x",
      content: [{ type: "text" as const, text: undefined as unknown as string }],
      timestamp: 0,
    };
    expect(() => estimateMessageTokens(poisoned)).toThrow(/length/);
  });
});
