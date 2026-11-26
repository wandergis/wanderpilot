import { describe, expect, it } from "vitest";
import { withinPiLimits } from "@wanderpilot/plugin-api/image-rules";

/**
 * Pi resizes to 2000 px and 4.5 MB on its own, per request and per model. Anything
 * already inside those bounds is sent unchanged — re-encoding it here was a round
 * trip, a decode, a JPEG encode and a lossy recompression of a file that needed
 * none of it.
 */
describe("withinPiLimits", () => {
  it("accepts a small screenshot unchanged", () => {
    expect(withinPiLimits(1.2 * 1024 * 1024, 1440, 900)).toBe(true);
  });

  it("rejects anything wider than Pi's limit", () => {
    expect(withinPiLimits(1_000, 2001, 900)).toBe(false);
  });

  it("rejects anything taller than Pi's limit", () => {
    expect(withinPiLimits(1_000, 900, 2001)).toBe(false);
  });

  it("rejects a picture that is too heavy even if it is small enough", () => {
    // A 4.5 MB 1999 px photo still has to come down: the byte cap is the one that
    // matters for the request body.
    expect(withinPiLimits(5 * 1024 * 1024, 1999, 1999)).toBe(false);
  });

  it("accepts exactly at both boundaries", () => {
    expect(withinPiLimits(4 * 1024 * 1024, 2000, 2000)).toBe(true);
  });

  it("accepts a tiny image with no dimensions trouble", () => {
    expect(withinPiLimits(2_000, 16, 16)).toBe(true);
  });
});
