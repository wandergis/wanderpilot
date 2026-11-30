import { describe, expect, it } from "vitest";
import {
  canLeaveBottom,
  distanceFromBottom,
  leavesTail,
  nextFollow,
  reachesBottom,
  sticksToBottom,
} from "./follow-scroll";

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

describe("reachesBottom", () => {
  const base = { clientHeight: 600, scrollHeight: 1200 };

  it("is false in the 24 px band that sticksToBottom accepts", () => {
    // The gap between the two: streaming wants to stay pinned within 24 px, but
    // coming back to follow should need an actual arrival.
    const inBand = { ...base, scrollTop: 580 };
    expect(sticksToBottom(inBand)).toBe(true);
    expect(reachesBottom(inBand)).toBe(false);
  });

  it("is true only at the bottom, within a pixel", () => {
    expect(reachesBottom({ ...base, scrollTop: 599 })).toBe(true);
    expect(reachesBottom({ ...base, scrollTop: 600 })).toBe(true);
    expect(reachesBottom({ ...base, scrollTop: 598 })).toBe(false);
  });

  it("tolerates a sub-pixel resting position", () => {
    // Browsers land on fractional offsets; 0.4 px off is still the bottom.
    expect(reachesBottom({ ...base, scrollTop: 599.6 })).toBe(true);
  });
});

describe("canLeaveBottom", () => {
  /**
   * An empty conversation is 652px of pane holding 652px of content. A wheel
   * tick upward over the welcome screen used to count as "the reader scrolled
   * away" and raised the jump-to-latest button over a page that had nowhere to
   * go.
   */
  it("says no when the content already fits", () => {
    expect(canLeaveBottom({ scrollTop: 0, scrollHeight: 652, clientHeight: 652 })).toBe(false);
  });

  it("says no for a sub-pixel difference", () => {
    expect(canLeaveBottom({ scrollTop: 0, scrollHeight: 652.5, clientHeight: 652 })).toBe(false);
  });

  it("says yes once there is something above", () => {
    expect(canLeaveBottom({ scrollTop: 900, scrollHeight: 3052, clientHeight: 652 })).toBe(true);
  });
});
