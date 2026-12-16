import { describe, expect, it } from "vitest";
import { isPlaceholderModel, publicModel, shouldCacheModels, startupModel } from "./models";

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

describe("publicModel", () => {
  /*
   * What a person sees when a profile has no providers: the composer button
   * read "unknown" and its tooltip read `unknown/unknown` — Pi's internal
   * marker, leaked. The UI already has a state for "nothing selected", and it
   * sits next to the button that opens the provider settings.
   */
  it("erases the placeholder so the UI can say 'no model selected'", () => {
    expect(publicModel({ provider: "unknown", id: "unknown" })).toBeUndefined();
  });

  it("passes a real model through unchanged", () => {
    const model = { provider: "magpie", id: "qwen-token-plan/glm-5.3", name: "GLM 5.3" };
    expect(publicModel(model)).toBe(model);
  });

  it("treats a provider id that happens to be 'unknown' as a placeholder", () => {
    // Both halves are checked, so either one is enough to disqualify it.
    expect(publicModel({ provider: "unknown", id: "glm-5.3" })).toBeUndefined();
    expect(publicModel({ provider: "magpie", id: "unknown" })).toBeUndefined();
  });
});

describe("shouldCacheModels", () => {
  /**
   * The bug this guards: a model lookup during startup ran before the provider
   * plugins registered, `getAvailable()` threw, the error was swallowed into an
   * empty array, and that empty array was cached for fifteen seconds. The
   * providers were ready a moment later, but every caller kept reading the
   * snapshot — which on screen is "all my providers disappeared".
   */
  it("does not remember an empty list", () => {
    expect(shouldCacheModels([])).toBe(false);
  });

  it("remembers a real list", () => {
    expect(shouldCacheModels([{ provider: "magpie", id: "x" }])).toBe(true);
  });
});
