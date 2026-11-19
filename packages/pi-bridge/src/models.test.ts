import { describe, expect, it } from "vitest";
import { isPlaceholderModel } from "./models";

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
