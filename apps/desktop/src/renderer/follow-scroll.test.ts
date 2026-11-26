import { describe, expect, it } from "vitest";
import { distanceFromBottom, leavesTail, nextFollow, sticksToBottom } from "./follow-scroll";

describe("streaming scroll follow", () => {
  it("measures the clamped distance to the end", () => {
    expect(
      distanceFromBottom({ scrollTop: 600, scrollHeight: 1200, clientHeight: 600 }),
    ).toBe(0);
    expect(
      distanceFromBottom({ scrollTop: 900, scrollHeight: 1200, clientHeight: 600 }),
    ).toBe(0);
    expect(
      distanceFromBottom({ scrollTop: 500, scrollHeight: 1200, clientHeight: 600 }),
    ).toBe(100);
  });

  it("only follows inside the tight bottom band", () => {
    const base = { scrollHeight: 1200, clientHeight: 600 };
    expect(sticksToBottom({ ...base, scrollTop: 576 })).toBe(true);
    expect(sticksToBottom({ ...base, scrollTop: 575 })).toBe(false);
    expect(sticksToBottom({ ...base, scrollTop: 500 })).toBe(false);
  });

  it("unpins on an upward wheel and keeps the state otherwise", () => {
    expect(nextFollow(true, -1)).toBe(false);
    expect(nextFollow(false, -48)).toBe(false);
    expect(nextFollow(true, 12)).toBe(true);
    expect(nextFollow(false, 0)).toBe(false);
  });
});

/**
 * The bug this pins down: sending a message left the view a whole turn above the
 * newest one, and only "jump to latest" brought it back.
 *
 * The cause was not the scroll target but the decision to stop following. While a
 * turn streams the content grows every frame, so the view is permanently more than
 * 24 px behind without anyone scrolling. Deciding "did the reader leave" from
 * position turned that into a self-inflicted unpin.
 */
describe("leavesTail", () => {
  it("does not treat content growth as the reader leaving", () => {
    // scrollTop unchanged while scrollHeight grew: still at the tail, still following.
    expect(leavesTail(500, 500)).toBe(false);
  });

  it("treats an upward move as leaving", () => {
    expect(leavesTail(500, 400)).toBe(true);
  });

  it("ignores sub-pixel jitter", () => {
    expect(leavesTail(500, 499)).toBe(false);
  });

  it("treats a downward move as staying", () => {
    expect(leavesTail(400, 500)).toBe(false);
  });
});
