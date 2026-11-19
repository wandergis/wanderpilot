/** Compares dotted versions segment by segment; missing segments count as 0. */
export function compareVersions(left: number[], right: number[]): number {
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Engine range check used by `engines.workbench` and registry entries.
 * Accepts `^`, `~`, `>=`, `<=`, `>`, `<`, `=` or a bare version.
 */
export function satisfiesVersion(range: string, version: string): boolean {
  const match = /^(\^|~|>=|<=|>|<|=)?\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(
    range.trim(),
  );
  if (!match) return false;
  const [, operator = "", major, minor, patch] = match;
  const current = version.split("-")[0]!.split(".").map((part) => Number(part) || 0);
  const wanted = [Number(major), Number(minor ?? 0), Number(patch ?? 0)];
  const compare = compareVersions(current, wanted);
  switch (operator) {
    case "^":
      return current[0] === wanted[0] && compare >= 0;
    case "~":
      return current[0] === wanted[0] && current[1] === wanted[1] && compare >= 0;
    case ">=":
      return compare >= 0;
    case ">":
      return compare > 0;
    case "<=":
      return compare <= 0;
    case "<":
      return compare < 0;
    default:
      return current[0] === wanted[0] && current[1] === wanted[1] && current[2] >= wanted[2];
  }
}
