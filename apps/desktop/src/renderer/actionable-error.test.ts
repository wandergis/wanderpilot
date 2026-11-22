import { describe, expect, it } from "vitest";
import { actionableError } from "./actionable-error";

describe("actionableError", () => {
  it("recognises the missing-credentials shapes Pi emits", () => {
    // The real strings, including the trailing paths the packaged app appends.
    const cases = [
      'No API key found for "openai"',
      "No API key found",
      "No API key found for \"openai\". Use /login to log in into a provider via OAuth or API key.",
    ];
    for (const text of cases) {
      expect(actionableError(text), text).toBeDefined();
    }
  });

  it("keeps the original text for the details disclosure", () => {
    const raw = 'No API key found for "openai". Use /login to log in.';
    expect(actionableError(raw)?.detail).toBe(raw);
  });

  it("leaves every other failure alone", () => {
    // These must still render as they are: rewriting a rate limit or a syntax
    // error into "add a provider" would hide the real cause.
    const cases = [
      "429 Too Many Requests",
      "The model returned malformed JSON",
      "ENOENT: no such file or directory",
      "Request timed out after 30s",
      "",
      undefined,
    ];
    for (const text of cases) {
      expect(actionableError(text), String(text)).toBeUndefined();
    }
  });

  it("does not match the phrase inside a longer sentence", () => {
    // Anchored at the start on purpose: a tool output that merely mentions the
    // string should not become a configuration prompt.
    expect(actionableError("Tool failed: No API key found for openai")).toBeUndefined();
  });
});