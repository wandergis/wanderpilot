import { describe, expect, it } from "vitest";
import { shouldNotifyTurnEnd, turnEndNotification } from "./notifications";

describe("turn-end notifications", () => {
  it("stays quiet while the window is focused", () => {
    expect(
      shouldNotifyTurnEnd({
        enabled: true,
        onlyWhenUnfocused: true,
        focused: true,
        minimized: false,
      }),
    ).toBe(false);
  });

  it("notifies when the window is unfocused or minimized", () => {
    const base = { enabled: true, onlyWhenUnfocused: true };
    expect(
      shouldNotifyTurnEnd({ ...base, focused: false, minimized: false }),
    ).toBe(true);
    expect(
      shouldNotifyTurnEnd({ ...base, focused: true, minimized: true }),
    ).toBe(true);
  });

  it("respects the global disable and always-notify modes", () => {
    expect(
      shouldNotifyTurnEnd({
        enabled: false,
        onlyWhenUnfocused: false,
        focused: true,
        minimized: false,
      }),
    ).toBe(false);
    expect(
      shouldNotifyTurnEnd({
        enabled: true,
        onlyWhenUnfocused: false,
        focused: true,
        minimized: false,
      }),
    ).toBe(true);
  });

  it("builds a short, whitespace-free body", () => {
    const note = turnEndNotification({
      status: "idle",
      sessionName: "Refactor",
      projectName: "sample-project",
      excerpt: "  Done.\n\nAll tests pass.  ",
    });
    expect(note).toEqual({
      title: "Pi finished",
      body: "Refactor · sample-project: Done. All tests pass.",
    });
    expect(turnEndNotification({ status: "error" }).title).toBe("Pi hit an error");
  });
});
