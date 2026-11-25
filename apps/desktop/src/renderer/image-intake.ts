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

import { MAX_IMAGE_EDGE, fitWithin, looksLikeImage } from "@wanderpilot/plugin-api/image-rules";
import { invoke } from "./bridge";

// Re-exported from the shared module, never from `main/`. Importing the main
// module from here pulled `node:worker_threads` into the renderer bundle and
// crashed the app at startup with "createRequire is not a function".
export { fitWithin, looksLikeImage };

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
export async function prepareImage(
  file: Blob & { name?: string },
): Promise<PreparedImage | undefined> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // A Uint8Array survives structured clone as a typed array, which is what the
  // handler expects; a plain Array would arrive as a plain object.
  const result = await invoke<PreparedImage | null>("ui:prepare-image", bytes).catch(
    () => null,
  );
  return result ?? undefined;
}