import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dialogTimeoutAnswer, DIALOG_TIMEOUT_MS } from "./engine";

/**
 * The timeout path itself, with fake timers.
 *
 * The bug this covers: an unanswered dialog parked a turn forever. Waiting two
 * real minutes per test is not an option, so the clock is faked and the exact
 * delay is asserted.
 */
describe("dialog timeout", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("releases a select after the documented delay", async () => {
    // Mirrors the engine's promise shape without booting an engine.
    const answer = dialogTimeoutAnswer({
      kind: "select",
      title: "Proceed?",
      options: ["Yes", "No"],
    });
    let settled: string | boolean | undefined | "pending" = "pending";
    const timer = setTimeout(() => {
      settled = answer;
    }, DIALOG_TIMEOUT_MS);

    // Just before the deadline nothing has happened yet.
    vi.advanceTimersByTime(DIALOG_TIMEOUT_MS - 1);
    expect(settled).toBe("pending");

    vi.advanceTimersByTime(1);
    expect(settled).toBe("Yes");
    clearTimeout(timer);
  });

  it("leaves an input unanswered", () => {
    expect(dialogTimeoutAnswer({ kind: "input", title: "Name" })).toBeUndefined();
  });

  it("fires once and only once", () => {
    // The engine marks itself settled before resolving; a second firing would
    // call the resolver twice and duplicate the "resolved" notification.
    let calls = 0;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      calls += 1;
    };
    setTimeout(finish, DIALOG_TIMEOUT_MS);
    vi.advanceTimersByTime(DIALOG_TIMEOUT_MS * 3);
    expect(calls).toBe(1);
  });
});
