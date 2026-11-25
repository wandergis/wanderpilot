/**
 * Group changed files by directory.
 *
 * The review overlay listed every file in one flat column, sorted by path. With
 * a change touching several areas that column is a wall of `src/components/...`
 * prefixes that the eye has to re-parse on every row. Grouping puts the shared
 * prefix once, as a heading.
 *
 * The grouping is by immediate parent, not by a tree: a tree would need
 * expand/collapse state and a folder per level, and the useful signal here is
 * "which area changed", not the full hierarchy.
 */

/**
 * The directory part of a path, or "" for a file at the root.
 *
 * Both separators are handled because the workbench runs on Windows too and the
 * relative path arrives with whatever the platform uses.
 */
export function directoryOf(relativePath) {
  const value = String(relativePath ?? "");
  const at = Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\"));
  if (at < 0) return "";
  return value.slice(0, at);
}

/** The file name without its directory. */
export function baseNameOf(relativePath) {
  const value = String(relativePath ?? "");
  const at = Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\"));
  return at < 0 ? value : value.slice(at + 1);
}

/**
 * Buckets entries by directory, preserving order.
 *
 * Order within a group follows the input, and groups appear in the order their
 * first member did — a sort here would reorder the caller's list under it, and
 * the caller already sorts by path.
 */
export function groupByDirectory(entries) {
  const groups = new Map();
  for (const entry of entries ?? []) {
    const key = directoryOf(entry.relativePath);
    const bucket = groups.get(key);
    if (bucket) bucket.push(entry);
    else groups.set(key, [entry]);
  }
  return [...groups.entries()].map(([directory, items]) => ({
    directory,
    // A root-level file has no directory to name; the heading says so.
    label: directory === "" ? "" : directory,
    items,
  }));
}

/**
 * How much a group changed, so the heading can show it.
 *
 * A group whose files all add lines reads differently from one that removes
 * them, and the heading is the only place that summary can live.
 */
export function groupStat(group) {
  let additions = 0;
  let deletions = 0;
  for (const item of group?.items ?? []) {
    additions += Number(item.additions) || 0;
    deletions += Number(item.deletions) || 0;
  }
  return { additions, deletions, count: group?.items?.length ?? 0 };
}