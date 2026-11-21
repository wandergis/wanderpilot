import { describe, expect, it } from "vitest";
import { parseSessionStamp } from "./usage";

/**
 * Pi writes session files as `<isoTimestamp>_<uuid>.jsonl`, with colons and the
 * dot replaced by dashes so the name is safe on every filesystem. That form is
 * not parseable as a date, which silently turned every session row into a raw
 * file name.
 */
describe("parseSessionStamp", () => {
  it("reads the filesystem-safe form Pi actually writes", () => {
    const at = parseSessionStamp("2026-11-21T03-16-42-469Z");
    expect(at).toBe(Date.parse("2026-11-21T03:16:42.469Z"));
  });

  it("accepts a plain ISO stamp too", () => {
    expect(parseSessionStamp("2026-11-21T03:16:42.469Z")).toBe(
      Date.parse("2026-11-21T03:16:42.469Z"),
    );
  });

  it("returns undefined rather than a bogus date", () => {
    expect(parseSessionStamp(undefined)).toBeUndefined();
    expect(parseSessionStamp("")).toBeUndefined();
    expect(parseSessionStamp("not-a-date")).toBeUndefined();
    expect(parseSessionStamp("2026-11-21")).toBe(Date.parse("2026-11-21"));
  });
});
