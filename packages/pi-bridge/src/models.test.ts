import { describe, expect, it } from "vitest";
import { isPlaceholderModel, startupModel } from "./models";

describe("isPlaceholderModel", () => {
  it("rejects the placeholder Pi reports without a configured provider", () => {
    expect(isPlaceholderModel({ provider: "unknown", id: "unknown" })).toBe(true);
  });

  it("rejects missing models", () => {
    expect(isPlaceholderModel(undefined)).toBe(true);
  });

  it("accepts a real gateway model", () => {
    expect(isPlaceholderModel({ provider: "workbench", id: "qoder/dfmodel" })).toBe(false);
  });
});

describe("startupModel", () => {
  /**
   * The bug this guards: passing `undefined` to the engine made it fall back to
   * the first catalog entry (`openai/chat-latest`) instead of the model the user
   * had picked from the local gateway.
   */
  it("keeps the model the user picked", () => {
    const saved = { provider: "magpie", id: "qwen-token-plan/deepseek-v4.1-flash-1017" };
    expect(startupModel(saved)).toEqual(saved);
  });

  it("treats a placeholder as no choice at all", () => {
    expect(startupModel({ provider: "unknown", id: "unknown" })).toBeUndefined();
  });

  it("treats a missing setting as no choice at all", () => {
    expect(startupModel(undefined)).toBeUndefined();
  });
});
