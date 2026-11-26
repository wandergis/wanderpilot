/**
 * Turning whatever the clipboard hands over into something we can send.
 *
 * Two problems this solves, both seen with images copied from Raycast's history:
 *
 * 1. A pasted file often has an empty `type`. The composer used to filter on a
 *    MIME whitelist, so those were dropped without a word — the image simply
 *    did not appear, and nothing said why.
 *
 * 2. A retina screenshot is routinely 10–20 MB, and the composer refused
 *    anything over 8 MB. Re-encoding brings that down by roughly 7×, so the cap
 *    stops being something the user has to work around.
 *
 * The encode itself runs in the main process — see `main/image-transform.ts` for
 * why (short version: photon's loader is a node wasm build, and it belongs off
 * the UI thread anyway).
 */

import {
  MAX_IMAGE_EDGE,
  PI_IMAGE_MAX_BYTES,
  fitWithin,
  looksLikeImage,
  withinPiLimits,
} from "@wanderpilot/plugin-api/image-rules";
import { invoke } from "./bridge";

// Re-exported from the shared module, never from `main/`. Importing the main
// module from here pulled `node:worker_threads` into the renderer bundle and
// crashed the app at startup with "createRequire is not a function".
export { fitWithin, looksLikeImage, withinPiLimits };

/** Longest side kept when re-encoding. Mirrors the main-process value. */
export const MAX_EDGE = MAX_IMAGE_EDGE;

export interface PreparedImage {
  /** Base64 payload without the `data:` prefix. */
  data: string;
  /** Full data URL, for the composer preview. */
  preview: string;
  mimeType: string;
  /** Byte size of the encoded result. */
  bytes: number;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  /** True when the image was actually downscaled. */
  resized: boolean;
}

/**
 * Decodes the file and asks the main process to re-encode it.
 *
 * Returns `undefined` when the bytes are not a decodable image, which the
 * composer turns into a toast rather than attaching something unusable.
 */
/** Reads width and height without decoding the pixels. */
async function measure(blob: Blob): Promise<{ width: number; height: number } | undefined> {
  try {
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return undefined;
  }
}

/** Base64 for a byte array, in chunks so a large image does not blow the stack. */
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function passthrough(file: Blob, bytes: Uint8Array, size: { width: number; height: number }): PreparedImage {
  const mimeType = file.type || "image/png";
  const data = toBase64(bytes);
  return {
    data,
    preview: `data:${mimeType};base64,${data}`,
    mimeType,
    bytes: bytes.byteLength,
    width: size.width,
    height: size.height,
    originalWidth: size.width,
    originalHeight: size.height,
    resized: false,
  };
}

export async function prepareImage(
  file: Blob & { name?: string },
): Promise<PreparedImage | undefined> {
  const bytes = new Uint8Array(await file.arrayBuffer());

  // Small enough to send as it is: skip the encode entirely.
  if (bytes.byteLength <= PI_IMAGE_MAX_BYTES) {
    const size = await measure(file);
    if (size && withinPiLimits(bytes.byteLength, size.width, size.height)) {
      return passthrough(file, bytes, size);
    }
  }

  // A Uint8Array survives structured clone as a typed array, which is what the
  // handler expects; a plain Array would arrive as a plain object.
  const result = await invoke<PreparedImage | null>("ui:prepare-image", bytes).catch(
    () => null,
  );
  return result ?? undefined;
}