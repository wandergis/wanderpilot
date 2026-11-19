import { describe, expect, it } from "vitest";
import { distanceFromBottom, nextFollow, sticksToBottom } from "./follow-scroll";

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
