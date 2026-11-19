import { beforeEach, describe, expect, it } from "vitest";
import { forgetScroll, pickAnchor, recallScroll, rememberScroll } from "./scroll-memory";

describe("pickAnchor", () => {
  it("anchors on the last message scrolled past the top edge", () => {
    expect(
      pickAnchor(
        [
          { id: "a", top: -320 },
          { id: "b", top: -12 },
          { id: "c", top: 180 },
        ],
        false,
      ),
    ).toEqual({ id: "b", top: -12, atBottom: false });
  });

  it("falls back to the first message when the list starts below the fold", () => {
    expect(pickAnchor([{ id: "only", top: 24 }], false)).toEqual({
      id: "only",
      top: 24,
      atBottom: false,
    });
  });

  it("returns nothing for an empty transcript", () => {
    expect(pickAnchor([], false)).toBeUndefined();
  });
});

describe("scroll memory", () => {
  beforeEach(() => forgetScroll("s1"));

  it("remembers an anchor per session", () => {
    rememberScroll("s1", { id: "m2", top: -40, atBottom: false });
    expect(recallScroll("s1")).toEqual({ id: "m2", top: -40, atBottom: false });
  });

  it("ignores unknown sessions and undefined anchors", () => {
    expect(recallScroll("nope")).toBeUndefined();
    rememberScroll(undefined, { id: "m1", top: 0, atBottom: true });
    expect(recallScroll(undefined)).toBeUndefined();
  });
});
