import { describe, expect, it } from "vitest";
import { fitWithin, looksLikeImage } from "@wanderpilot/plugin-api/image-rules";
import { MAX_EDGE, transformImage } from "./image-transform";

/**
 * A real PNG from a raw RGBA buffer.
 *
 * Built with photon — the project's own image dependency, the same wasm module
 * the app decodes with. It used to be sharp, which is not a project dependency:
 * it resolved on the author's machine but not on a CI runner, where `tsc` failed
 * on the import before any test ran.
 */
async function makePng(width: number, height: number): Promise<Uint8Array> {
  const { PhotonImage } = await import("@silvia-odwyer/photon-node");
  const pixels = new Uint8Array(width * height * 4);
  for (let index = 0; index < pixels.length; index += 4) {
    pixels[index] = 30;
    pixels[index + 1] = 120;
    pixels[index + 2] = 200;
    pixels[index + 3] = 255;
  }
  return new PhotonImage(pixels, width, height).get_bytes();
}

describe("looksLikeImage", () => {
  it("accepts an image MIME type", () => {
    expect(looksLikeImage({ type: "image/png", name: "a.png" })).toBe(true);
  });

  it("accepts a file whose type is empty but whose name says image", () => {
    // The Raycast case: no MIME type at all, and the old filter dropped it
    // without a word.
    expect(looksLikeImage({ type: "", name: "Screenshot 2026-11-25.png" })).toBe(true);
    expect(looksLikeImage({ name: "photo.JPG" })).toBe(true);
  });

  it("accepts formats the old whitelist rejected", () => {
    expect(looksLikeImage({ type: "image/heic" })).toBe(true);
    expect(looksLikeImage({ type: "image/avif" })).toBe(true);
    expect(looksLikeImage({ type: "", name: "scan.TIFF" })).toBe(true);
  });

  it("rejects non-images", () => {
    expect(looksLikeImage({ type: "text/plain", name: "notes.txt" })).toBe(false);
    expect(looksLikeImage({ type: "", name: "archive.zip" })).toBe(false);
    expect(looksLikeImage({})).toBe(false);
  });

  it("does not treat an extensionless name as an image", () => {
    expect(looksLikeImage({ type: "", name: "README" })).toBe(false);
  });
});

describe("fitWithin", () => {
  it("leaves a small image alone", () => {
    expect(fitWithin(800, 600, 2048)).toEqual({ width: 800, height: 600 });
  });

  it("scales the long side down", () => {
    expect(fitWithin(4000, 3000, 2048)).toEqual({ width: 2048, height: 1536 });
  });

  it("scales a portrait image by its height", () => {
    expect(fitWithin(3000, 4000, 2048)).toEqual({ width: 1536, height: 2048 });
  });

  it("keeps an exact-limit image untouched", () => {
    expect(fitWithin(MAX_EDGE, MAX_EDGE, MAX_EDGE)).toEqual({ width: MAX_EDGE, height: MAX_EDGE });
  });

  it("never rounds a thin image down to zero", () => {
    expect(fitWithin(1, 4000, 2048)).toEqual({ width: 1, height: 2048 });
  });

  it("survives a degenerate size", () => {
    expect(fitWithin(0, 0, 2048)).toEqual({ width: 0, height: 0 });
  });
});

describe("transformImage", () => {
  it("decodes a PNG with no MIME type and re-encodes it as JPEG", async () => {
    const png = await makePng(4000, 3000);
    const out = await transformImage(png);
    expect(out).toBeDefined();
    expect(out?.mimeType).toBe("image/jpeg");
    expect(out?.width).toBe(MAX_EDGE);
    expect(out?.height).toBe(1536);
    expect(out?.originalWidth).toBe(4000);
    expect(out?.resized).toBe(true);
  });

  it("produces a data URL the preview can use directly", async () => {
    const out = await transformImage(await makePng(400, 300));
    expect(out?.preview.startsWith("data:image/jpeg;base64,")).toBe(true);
    expect(out?.preview.slice("data:image/jpeg;base64,".length)).toBe(out?.data);
  });

  it("does not upscale a small image", async () => {
    // A 400×300 screenshot should stay 400×300; scaling it up would only add
    // bytes.
    const out = await transformImage(await makePng(400, 300));
    expect(out?.width).toBe(400);
    expect(out?.height).toBe(300);
    expect(out?.resized).toBe(false);
  });

  it("reports the byte size of the encoded result", async () => {
    const out = await transformImage(await makePng(2000, 1500));
    expect(out?.bytes).toBeGreaterThan(0);
    // base64 is 4/3 of the raw bytes; confirm the two agree.
    expect(Math.round(out!.data.length * 0.75)).toBeCloseTo(out!.bytes, -1);
  });

  it("returns undefined for bytes that are not an image", async () => {
    const notAnImage = new TextEncoder().encode("this is definitely not a png");
    expect(await transformImage(notAnImage)).toBeUndefined();
  });

  it("honours a custom max edge", async () => {
    const out = await transformImage(await makePng(1000, 500), { maxEdge: 200 });
    expect(out?.width).toBe(200);
    expect(out?.height).toBe(100);
  });

  it("shrinks a large screenshot by a wide margin", async () => {
    // The complaint this fixes: a retina screenshot over the old 8 MB cap.
    const out = await transformImage(await makePng(4000, 3000));
    expect(out!.bytes).toBeLessThan(8 * 1024 * 1024);
  });
});
