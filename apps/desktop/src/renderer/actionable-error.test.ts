import { describe, expect, it } from "vitest";
import { actionableError, missingModelId } from "./actionable-error";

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
describe("missingModelId", () => {
  it("pulls the id out of magpie's 404 body", () => {
    // The real failure: a JSON body from the provider, several thousand
    // characters of "did you mean" followed by every model it does serve. The
    // conversation rendered all of it inline.
    const raw =
      '404: {"code":null,"message":"magpie knows no model \\"qwen-token-plan/deepseek-v4.1-flash-1017\\"; did you mean ' +
      'a/b, c/d? Name a model as provider/model","type":"not_found_error"}';
    expect(missingModelId(raw)).toBe("qwen-token-plan/deepseek-v4.1-flash-1017");
  });

  it("works on the bare sentence too", () => {
    expect(missingModelId('magpie knows no model "a/b"; did you mean')).toBe("a/b");
  });

  it("returns undefined for unrelated failures", () => {
    expect(missingModelId("No API key found for openai")).toBeUndefined();
    expect(missingModelId("")).toBeUndefined();
    expect(missingModelId(undefined)).toBeUndefined();
  });

  it("does not fire on a model name mentioned in passing", () => {
    // Guessing here would replace a real diagnostic with the wrong advice.
    expect(missingModelId('Switched to model "glm-5"')).toBeUndefined();
  });
});
