import { describe, expect, it } from "vitest";
import { duplicateBinding, normalizeBinding } from "./shortcuts";

describe("normalizeBinding", () => {
  it("orders modifiers and upper-cases single keys", () => {
    expect(normalizeBinding("shift+mod+p")).toBe("Mod+Shift+P");
    expect(normalizeBinding("Alt+Mod+Enter")).toBe("Mod+Alt+Enter");
    expect(normalizeBinding("cmd+k")).toBe("Mod+K");
  });

  it("rejects modifier-only or unknown tokens", () => {
    expect(normalizeBinding("Mod+Shift")).toBeUndefined();
    expect(normalizeBinding("Hyper+K")).toBeUndefined();
    expect(normalizeBinding("")).toBeUndefined();
  });
});

describe("duplicateBinding", () => {
  it("reports the first conflicting pair case-insensitively", () => {
    expect(
      duplicateBinding([
        { id: "a", keybinding: "Mod+K" },
        { id: "b" },
        { id: "c", keybinding: "mod+k" },
      ]),
    ).toBe("mod+k (a and c)");
    expect(
      duplicateBinding([
        { id: "a", keybinding: "Mod+K" },
        { id: "b", keybinding: "Mod+J" },
      ]),
    ).toBeUndefined();
  });
});
