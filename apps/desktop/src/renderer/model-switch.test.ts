import { describe, expect, it } from "vitest";
import { modelSwitchFailure } from "./model-switch";

describe("modelSwitchFailure", () => {
  it("names the model that could not be switched to", () => {
    const entry = modelSwitchFailure("magpie", "codingplan/glm-5", new Error("Unknown model"));
    expect(entry.message).toBe("Could not switch model to magpie/codingplan/glm-5");
    expect(entry.context).toEqual({ provider: "magpie", model: "codingplan/glm-5" });
  });

  it("keeps the underlying reason as the detail", () => {
    expect(modelSwitchFailure("p", "m", new Error("No API key")).detail).toBe("No API key");
  });

  it("handles a non-Error rejection", () => {
    expect(modelSwitchFailure("p", "m", "boom").detail).toBe("boom");
  });

  it("is an error-level entry so the panel does not hide it", () => {
    expect(modelSwitchFailure("p", "m", new Error("x")).level).toBe("error");
  });

  it("attributes the entry instead of falling back to unknown", () => {
    expect(modelSwitchFailure("p", "m", new Error("x")).source).toBe("renderer");
  });
});
