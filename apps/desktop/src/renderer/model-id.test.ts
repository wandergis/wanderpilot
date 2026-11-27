import { describe, expect, it } from "vitest";
import { modelLabel, splitModelId } from "./model-id";

describe("splitModelId", () => {
  it("splits the gateway's plan prefix off the model", () => {
    expect(splitModelId("qwen-token-plan/glm-5.3")).toEqual({
      model: "glm-5.3",
      source: "qwen-token-plan",
    });
  });

  it("leaves an unprefixed id alone", () => {
    expect(splitModelId("gpt-4o")).toEqual({ model: "gpt-4o" });
  });

  it("treats only the first segment as the source", () => {
    expect(splitModelId("a/b/c")).toEqual({ model: "b/c", source: "a" });
  });

  it("does not mistake a trailing slash for a source", () => {
    expect(splitModelId("trailing/")).toEqual({ model: "trailing/" });
  });
});

describe("modelLabel", () => {
  const flash = {
    id: "qwen-token-plan/deepseek-v4.1-flash-1017",
    name: "DeepSeek V4.1 Flash 1017",
    provider: "magpie",
  };
  // The same model behind an endpoint that publishes no display name: it echoes
  // the id back, which is what alibaba-token-plan actually does.
  const flashBare = {
    id: "deepseek-v4.1-flash-1017",
    name: "deepseek-v4.1-flash-1017",
    provider: "alibaba-token-plan",
  };

  it("prefers the model's own display name", () => {
    expect(modelLabel(flash, [flash, flashBare])).toBe("DeepSeek V4.1 Flash 1017");
  });

  it("borrows a display name from another provider when its own is the id", () => {
    // Selected through alibaba-token-plan, which has no readable name; magpie
    // serves the same model and does.
    expect(modelLabel(flashBare, [flashBare, flash])).toBe("DeepSeek V4.1 Flash 1017");
  });

  it("falls back to the id with the plan prefix removed", () => {
    const lonely = { id: "vendor/some-model", name: "vendor/some-model" };
    expect(modelLabel(lonely, [lonely])).toBe("some-model");
  });

  it("does not borrow a name from a different model", () => {
    const other = { id: "other-model", name: "Other Model" };
    const bare = { id: "some-model", name: "some-model" };
    expect(modelLabel(bare, [bare, other])).toBe("some-model");
  });

  it("ignores a blank name", () => {
    expect(modelLabel({ id: "x", name: "   " }, [])).toBe("x");
  });

  it("returns undefined when nothing is selected", () => {
    expect(modelLabel(undefined, [flash])).toBeUndefined();
  });

  it("does not match across providers on the full id alone", () => {
    // A prefixed id and a bare id for the same model must still be recognised as
    // the same model; comparing whole ids would miss it.
    expect(splitModelId(flash.id).model).toBe(splitModelId(flashBare.id).model);
  });
});