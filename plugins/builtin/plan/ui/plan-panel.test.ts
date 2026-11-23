import { describe, expect, it } from "vitest";
// @ts-expect-error plugin UI ships as plain ESM, outside the workspace tsconfig
import { gateSnapshot } from "./plan-panel.mjs";

describe("gateSnapshot", () => {
  it("adopts the first session it sees", () => {
    // Nothing is showing yet, so any snapshot is the right one to paint.
    expect(gateSnapshot({ sessionId: undefined }, "s1")).toEqual({ adopt: "s1", reset: false });
  });

  it("keeps painting snapshots from the current session", () => {
    expect(gateSnapshot({ sessionId: "s1" }, "s1")).toEqual({ adopt: undefined, reset: false });
  });

  it("adopts and resets when the session changes", () => {
    // The reported bug: switching to s2 must clear s1's plan rather than
    // leaving it on screen until s2 produces a tool call.
    expect(gateSnapshot({ sessionId: "s1" }, "s2")).toEqual({ adopt: "s2", reset: true });
  });

  it("tolerates a snapshot with no session id", () => {
    // Older payloads omit it; that must not throw away the current plan.
    expect(gateSnapshot({ sessionId: "s1" }, undefined)).toEqual({ adopt: undefined, reset: false });
  });

  it("does not reset when the same session is reported twice", () => {
    // Streams re-send snapshots; a reset would wipe the plan on every chunk.
    const first = gateSnapshot({ sessionId: "s1" }, "s1");
    expect(first.reset).toBe(false);
  });
});
