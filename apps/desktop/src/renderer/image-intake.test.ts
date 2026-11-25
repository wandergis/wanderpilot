import { describe, expect, it } from "vitest";
import { fitWithin, looksLikeImage, MAX_EDGE } from "./image-intake";

describe("looksLikeImage", () => {
  it("accepts a normal image type", () => {
    expect(looksLikeImage({ type: "image/png", name: "a.png" })).toBe(true);
  });

  it("accepts a file whose type is empty but whose name is an image", () => {
    // The Raycast case: the clipboard entry arrives with no MIME type, and
    // filtering on type alone dropped it without saying anything.
    expect(looksLikeImage({ type: "", name: "Screenshot 2026-11-25.png" })).toBe(true);
    expect(looksLikeImage({ name: "photo.JPG" })).toBe(true);
  });

  it("accepts formats the old list rejected", () => {
    expect(looksLikeImage({ type: "image/heic" })).toBe(true);
    expect(looksLikeImage({ type: "image/avif" })).toBe(true);
    expect(looksLikeImage({ type: "image/tiff", name: "scan.tiff" })).toBe(true);
  });

  it("rejects something that is not an image", () => {
    expect(looksLikeImage({ type: "text/plain", name: "notes.txt" })).toBe(false);
    expect(looksLikeImage({ type: "", name: "archive.zip" })).toBe(false);
    expect(looksLikeImage({})).toBe(false);
  });

  it("does not treat a name with no extension as an image", () => {
    expect(looksLikeImage({ type: "", name: "README" })).toBe(false);
  });
});

describe("fitWithin", () => {
  it("leaves a small image alone", () => {
    expect(fitWithin(800, 600, 2048)).toEqual({ width: 800, height: 600 });
  });

  it("scales the long side down to the limit", () => {
    expect(fitWithin(4000, 3000, 2048)).toEqual({ width: 2048, height: 1536 });
  });

  it("handles a portrait image", () => {
    // The long side is the height here; scaling by width would crop it.
    expect(fitWithin(3000, 4000, 2048)).toEqual({ width: 1536, height: 2048 });
  });

  it("keeps an exact-limit image untouched", () => {
    expect(fitWithin(MAX_EDGE, MAX_EDGE, MAX_EDGE)).toEqual({ width: MAX_EDGE, height: MAX_EDGE });
  });

  it("never returns a zero dimension for a tiny but valid image", () => {
    // A 1×4000 strip scales to 1×2048; rounding must not produce 0.
    expect(fitWithin(1, 4000, 2048)).toEqual({ width: 1, height: 2048 });
  });

  it("survives a degenerate size", () => {
    expect(fitWithin(0, 0, 2048)).toEqual({ width: 0, height: 0 });
  });
});