export interface MentionToken {
  start: number;
  query: string;
}

/**
 * Finds the `@` mention token that ends at the caret. A mention starts at the
 * beginning of the input or after whitespace, and never spans a space.
 */
export function findMention(value: string, caret: number): MentionToken | undefined {
  const head = value.slice(0, caret);
  const at = head.lastIndexOf("@");
  if (at === -1) return undefined;
  const before = at === 0 ? "" : head[at - 1];
  if (before && !/\s/.test(before)) return undefined;
  const query = head.slice(at + 1);
  if (/\s/.test(query)) return undefined;
  return { start: at, query };
}

/** Removes the mention token and returns the caret position after the cut. */
export function removeMention(value: string, start: number, caret: number): string {
  const head = value.slice(0, start);
  const tail = value.slice(caret);
  return `${head}${tail}`.replace(/[ \t]{2,}/g, " ");
}
