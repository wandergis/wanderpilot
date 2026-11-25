import { describe, expect, it } from "vitest";
import { describeRunning, shouldConfirmQuit } from "./quit-guard";

/**
 * Quitting with a turn in flight kills it mid-stream. The user should be told;
 * everything else about this rule is about not asking twice.
 */
describe("shouldConfirmQuit", () => {
  it("asks when something is running", () => {
    expect(shouldConfirmQuit({ running: 1, shuttingDown: false, confirmed: false })).toBe(true);
  });

  it("does not ask when nothing is running", () => {
    expect(shouldConfirmQuit({ running: 0, shuttingDown: false, confirmed: false })).toBe(false);
  });

  it("does not ask a second time during shutdown", () => {
    // Re-entry would deadlock the quit: preventDefault with nothing left to
    // resume it.
    expect(shouldConfirmQuit({ running: 2, shuttingDown: true, confirmed: false })).toBe(false);
  });

  it("does not ask again after the user said yes", () => {
    // `app.quit()` at the end of the dialog re-enters before-quit. Without this
    // the dialog would open in a loop.
    expect(shouldConfirmQuit({ running: 2, shuttingDown: false, confirmed: true })).toBe(false);
  });
});

describe("describeRunning", () => {
  const more = (remaining: number, total: number) => ` 等 ${total} 个`;

  it("lists every title when there are few", () => {
    expect(describeRunning([{ title: "a" }, { title: "b" }], more)).toBe("a、b");
  });

  it("names the first three and counts the rest", () => {
    // A dialog full of session titles is noise; the count is the useful part.
    expect(
      describeRunning(
        [{ title: "a" }, { title: "b" }, { title: "c" }, { title: "d" }, { title: "e" }],
        more,
      ),
    ).toBe("a、b、c 等 5 个");
  });

  it("does not append the tail at exactly the threshold", () => {
    expect(describeRunning([{ title: "a" }, { title: "b" }, { title: "c" }], more)).toBe("a、b、c");
  });

  it("survives an empty list", () => {
    expect(describeRunning([], more)).toBe("");
  });
});
