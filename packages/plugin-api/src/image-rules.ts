/**
 * Image intake rules, shared by both processes.
 *
 * These live on their own because the renderer used to import them from
 * `main/image-transform.ts` — which dragged that whole module (and its
 * `node:worker_threads` import) into the renderer bundle. The symptom was
 * `createRequire is not a function` at startup, with React never mounting.
 *
 * Nothing here may import a node built-in.
 */

/** Longest side kept when re-encoding. Models downscale past this anyway. */
export const MAX_IMAGE_EDGE = 2048;

/** JPEG quality for the re-encode. 85 is where artifacts stop being visible. */
export const IMAGE_JPEG_QUALITY = 85;

/** Extensions, for the files whose `type` arrives empty. */
const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "bmp",
  "tif",
  "tiff",
  "avif",
  "heic",
  "heif",
]);

/**
 * True when a file looks like an image, by type or by name.
 *
 * The name matters: a clipboard entry with no type is still an image if it is
 * called `screenshot.png`. Filtering on a MIME whitelist alone dropped those
 * silently — the image simply never appeared, and nothing said why.
 */
export function looksLikeImage(input: { type?: string; name?: string }): boolean {
  const type = (input.type ?? "").toLowerCase();
  if (type.startsWith("image/")) return true;
  const name = (input.name ?? "").toLowerCase();
  const dot = name.lastIndexOf(".");
  if (dot < 0) return false;
  return IMAGE_EXTENSIONS.has(name.slice(dot + 1));
}

/** Fits `width × height` inside `max`, keeping the aspect ratio. */
export function fitWithin(
  width: number,
  height: number,
  max: number,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const scale = max / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}