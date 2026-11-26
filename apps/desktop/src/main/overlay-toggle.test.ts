import { describe, expect, it } from "vitest";
import { closesOverlay, nextOverlayState } from "./overlay-toggle";

describe("nextOverlayState", () => {
  it("opens when nothing is open", () => {
    expect(nextOverlayState({}, { id: "usage" })).toEqual({ id: "usage", section: undefined });
  });

  it("opens when a different overlay is already open", () => {
    expect(nextOverlayState({ id: "settings" }, { id: "usage" })).toEqual({
      id: "usage",
      section: undefined,
    });
  });

  it("closes when the requested overlay is already open", () => {
    expect(nextOverlayState({ id: "usage" }, { id: "usage" })).toEqual({
      id: undefined,
      section: undefined,
    });
  });

  it("carries the section through", () => {
    expect(nextOverlayState({}, { id: "settings", section: "providers" })).toEqual({
      id: "settings",
      section: "providers",
    });
  });

  it("honours an explicit close even when the id differs", () => {
    expect(nextOverlayState({ id: "settings" }, { id: "usage", close: true })).toEqual({
      id: undefined,
      section: undefined,
    });
  });

  it("a non-repeatable request re-asserts instead of closing", () => {
    // automations.run returns { overlay, toast }: an action, not navigation.
    expect(nextOverlayState({ id: "automations" }, { id: "automations", repeatable: false })).toEqual({
      id: "automations",
      section: undefined,
    });
  });

  it("a section change on the same overlay still closes it", () => {
    // Requesting the same panel with a new section is a re-open request, and the
    // repeat-click contract says the second one dismisses.
    expect(nextOverlayState({ id: "settings" }, { id: "settings", section: "providers" })).toEqual({
      id: undefined,
      section: undefined,
    });
  });
});

describe("closesOverlay", () => {
  it("is true for a repeat request", () => {
    expect(closesOverlay({ id: "usage" }, { id: "usage" })).toBe(true);
  });

  it("is false when opening a fresh overlay", () => {
    expect(closesOverlay({}, { id: "usage" })).toBe(false);
  });
});
