/**
 * Image intake, run in the main process.
 *
 * The renderer cannot do this: photon ships a wasm-bindgen *node* target, so its
 * loader opens with `require("util")` and there is no `require` in a sandboxed
 * renderer. Splitting it this way also keeps the decode off the UI thread — a
 * 20-megapixel screenshot takes long enough to be a visible hitch.
 *
 * Why photon rather than sharp: sharp is not a dependency of this project at
 * all. It can resolve locally because of a stray install under the user's home,
 * which is exactly the kind of thing that works until it ships. Adding it for
 * real means dragging in @img/sharp-libvips-darwin-{x64,arm64}, ~17 MB each.
 * photon is a 2.2 MB wasm module that pi already depends on, it has no
 * platform-specific builds, and `@silvia-odwyer/**` is already in asarUnpack —
 * the packaging path is proven.
 */

import { encodeOnWorker } from "./image-worker";

import { IMAGE_JPEG_QUALITY, MAX_IMAGE_EDGE } from "@wanderpilot/plugin-api/image-rules";

/** How long the long side is allowed to be after the re-encode. */
export const MAX_EDGE = MAX_IMAGE_EDGE;

/** JPEG quality for the re-encode. */
export const JPEG_QUALITY = IMAGE_JPEG_QUALITY;

export interface TransformResult {
  /** Base64 JPEG, no `data:` prefix. */
  data: string;
  /** Full data URL for the composer preview. */
  preview: string;
  mimeType: string;
  bytes: number;
  width: number;
  height: number;
  /** Dimensions before scaling, for the toast that reports the shrink. */
  originalWidth: number;
  originalHeight: number;
  resized: boolean;
}

/**
 * Decodes `bytes` and re-encodes as JPEG, capped at `MAX_EDGE`.
 *
 * Returns `undefined` when photon cannot decode it — an SVG, a corrupt file, or
 * something that merely has an image extension. The caller turns that into a
 * toast rather than attaching an unusable file.
 *
 * A transparent PNG comes out on white: JPEG has no alpha channel.
 */
export async function transformImage(
  bytes: Uint8Array,
  options: { maxEdge?: number; quality?: number } = {},
): Promise<TransformResult | undefined> {
  const maxEdge = options.maxEdge ?? MAX_EDGE;
  const quality = options.quality ?? JPEG_QUALITY;

  let encoded: Awaited<ReturnType<typeof encodeOnWorker>>;
  try {
    encoded = await encodeOnWorker({ bytes, maxEdge, quality });
  } catch (error) {
    // An undecodable buffer and a dead worker look the same from here, and
    // neither should attach something unusable. Report which, once, so the two
    // are distinguishable in a bug report instead of both being "nothing happened".
    // Logged rather than returned: the caller shows one message for "unusable
    // image" either way, but the reason has to reach the log or a dead module and
    // a corrupt file stay indistinguishable.
    console.error("[image] encode failed", error);
    return undefined;
  }

  const data = Buffer.from(encoded.jpeg).toString("base64");
  return {
    data,
    preview: `data:image/jpeg;base64,${data}`,
    mimeType: "image/jpeg",
    bytes: encoded.jpeg.length,
    width: encoded.width,
    height: encoded.height,
    originalWidth: encoded.originalWidth,
    originalHeight: encoded.originalHeight,
    resized: encoded.resized,
  };
}