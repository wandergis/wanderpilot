export const MAX_EDIT_BYTES = 1024 * 1024;

export function editability(
  size: number,
  head: Buffer,
): { ok: true } | { ok: false; reason: string } {
  if (size > MAX_EDIT_BYTES) return { ok: false, reason: "File is larger than 1 MB." };
  if (head.includes(0)) return { ok: false, reason: "Binary files cannot be edited as text." };
  return { ok: true };
}

export function isStale(actualModified: string, expectedModified?: string): boolean {
  return Boolean(expectedModified) && actualModified !== expectedModified;
}
