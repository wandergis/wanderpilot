export interface FindRange {
  start: number;
  end: number;
}

/**
 * Case-insensitive, non-overlapping substring matches. Used by the transcript
 * finder to build DOM ranges without touching React-owned nodes.
 */
export function findRanges(text: string, query: string): FindRange[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const haystack = text.toLowerCase();
  const ranges: FindRange[] = [];
  let cursor = 0;
  while (cursor <= haystack.length - needle.length) {
    const hit = haystack.indexOf(needle, cursor);
    if (hit < 0) break;
    ranges.push({ start: hit, end: hit + needle.length });
    cursor = hit + needle.length;
  }
  return ranges;
}

export function stepMatch(current: number, total: number, delta: number): number {
  if (total <= 0) return -1;
  if (current < 0) return delta > 0 ? 0 : total - 1;
  return (current + delta + total) % total;
}
