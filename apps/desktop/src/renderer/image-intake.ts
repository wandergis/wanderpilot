/**
 * Turning whatever the clipboard hands over into something we can send.
 *
 * Two problems this solves, both seen with images copied from Raycast's history:
 *
 * 1. A pasted file often has an empty `type`. The composer used to filter on
 *    `IMAGE_TYPES.has(file.type)`, so those were dropped without a word — the
 *    image simply did not appear. The browser can decode them fine; the check
 *    was ours.
 *
 * 2. A retina screenshot is routinely 10–20 MB, and the composer refused
 *    anything over 8 MB. Re-encoding through a canvas brings that down by
 *    roughly 7× at a size that still reads well, so the limit stops being
 *    something the user has to work around.
 *
 * No image library: measured against the same bitmap, a canvas re-encode took
 * 10.5 MB to 1.5 MB, which is enough. sharp would add ~34 MB of native binaries
 * for both architectures to do the same job.
 */

/** What the model accepts, plus what a clipboard can actually produce. */
export const IMAGE_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
  "image/tiff",
  "image/heic",
  "image/heif",
]);

/** Extensions, for the files whose `type` arrives empty. */
const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "avif",
  "bmp",
  "tif",
  "tiff",
  "heic",
  "heif",
]);

/** Longest side kept when re-encoding. Models downscale past this anyway. */
export const MAX_EDGE = 2048;

/** Quality for the re-encode. 0.85 is where artifacts stop being visible. */
export const JPEG_QUALITY = 0.85;

/** Everything is re-encoded to this regardless of the source format. */
function isImageName(name: string): boolean {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return false;
  return IMAGE_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

/**
 * True when a file looks like an image, by type or by name.
 *
 * The name matters: a clipboard entry with no type is still an image if it is
 * called `screenshot.png`, and refusing it is the bug this function exists to
 * prevent.
 */
export function looksLikeImage(file: { type?: string; name?: string }): boolean {
  const type = (file.type ?? "").toLowerCase();
  if (type.startsWith("image/")) return true;
  return isImageName(file.name ?? "");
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

export interface PreparedImage {
  /** Base64 payload without the `data:` prefix. */
  data: string;
  /** Full data URL, for the composer preview. */
  preview: string;
  mimeType: string;
  /** Byte size of the encoded result. */
  bytes: number;
  /** True when the image was actually re-encoded. */
  resized: boolean;
}

/**
 * Decodes whatever this is and re-encodes it as JPEG at `MAX_EDGE`.
 *
 * A transparent PNG would come out on black; JPEG has no alpha, so the canvas
 * is filled white first. That is the one visible trade this makes.
 */
export async function prepareImage(file: Blob & { name?: string }): Promise<PreparedImage | undefined> {
  let bitmap: ImageBitmap;
  try {
    // `createImageBitmap` decodes without needing a MIME type, which is exactly
    // the case that used to fail.
    bitmap = await createImageBitmap(file);
  } catch {
    return undefined;
  }
  const size = fitWithin(bitmap.width, bitmap.height, MAX_EDGE);
  if (size.width === 0 || size.height === 0) return undefined;

  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close?.();

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY);
  });
  if (!blob) return undefined;

  const buffer = new Uint8Array(await blob.arrayBuffer());
  const data = toBase64(buffer);
  return {
    data,
    preview: `data:image/jpeg;base64,${data}`,
    mimeType: "image/jpeg",
    bytes: buffer.byteLength,
    resized: size.width !== bitmap.width || size.height !== bitmap.height,
  };
}

/** Base64 without `btoa` on a huge string, which blows the argument limit. */
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}