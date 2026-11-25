import { describe, expect, it } from "vitest";
import { dialogTimeoutAnswer, DIALOG_TIMEOUT_MS } from "./engine";

/**
 * The rule that decides what happens when nobody answers a dialog.
 *
 * Without it the promise never settled and the turn hung with no output — which
 * is what stalled an end-to-end run for five minutes.
 */
describe("dialogTimeoutAnswer", () => {
  it("continues with the first option of a select", () => {
    // The first option is the recommended one; ask_user_question puts it there.
    expect(
      dialogTimeoutAnswer({ kind: "select", title: "Pick one", options: ["Keep going", "Stop"] }),
    ).toBe("Keep going");
  });

  it("stops when a select has no options", () => {
    expect(dialogTimeoutAnswer({ kind: "select", title: "Pick one", options: [] })).toBeUndefined();
  });

  it("stops on free text", () => {
    // There is no defensible default for a text answer.
    expect(dialogTimeoutAnswer({ kind: "input", title: "Name it" })).toBeUndefined();
  });

  it("stops on a confirmation", () => {
    // Auto-confirming is the one thing a timeout must never do.
    expect(
      dialogTimeoutAnswer({ kind: "confirm", title: "Delete everything?", message: "…" }),
    ).toBeUndefined();
  });

  it("stops when the recommended option is empty", () => {
    // An empty first option is not a recommendation, it is a bug in the caller;
    // picking it would send a blank answer back to the model.
    expect(
      dialogTimeoutAnswer({ kind: "select", title: "Pick one", options: ["", "Second"] }),
    ).toBeUndefined();
  });

  it("waits two minutes", () => {
    expect(DIALOG_TIMEOUT_MS).toBe(2 * 60_000);
  });

  it("keeps the approval budget separate and longer", () => {
    // Approving a destructive command deserves more care than answering a
    // question, so the two timeouts are deliberately not shared.
    expect(DIALOG_TIMEOUT_MS).toBeLessThan(5 * 60_000);
  });
});
