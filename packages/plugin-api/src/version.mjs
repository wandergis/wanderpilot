/**
 * Dotted-version comparison, in one place.
 *
 * Lives in `.mjs` rather than `.ts` because plugin UI is plain ES modules: a
 * module running in the renderer cannot import the TypeScript entry point, but
 * it does need to answer "is the catalog ahead of what I have installed". Rather
 * than a second implementation in the plugin (which would drift the moment the
 * rules changed), the rules live here and the TypeScript entry re-exports them.
 *
 * The same reason `format.mjs` exists.
 */

/** Compares dotted versions segment by segment; missing segments count as 0. */
export function compareVersions(left, right) {
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Splits `1.2.3-beta` into `[1, 2, 3]`, ignoring any pre-release suffix. */
export function parseVersion(value) {
  return value
    .trim()
    .replace(/^v/, "")
    .split("-")[0]
    .split(".")
    .map((part) => Number(part) || 0);
}

/**
 * Whether `candidate` is a newer version than `current`.
 *
 * An absent version on either side is not "newer": without a version on disk
 * there is nothing to compare against, and without one in the catalog there is
 * nothing to offer. Neither is a reason to show an Update button.
 */
export function isNewerVersion(candidate, current) {
  if (!candidate || !current) return false;
  return compareVersions(parseVersion(candidate), parseVersion(current)) > 0;
}
/**
 * Whether a plugin written against `required` can run on `provided`.
 *
 * `apiVersion` is a **floor**, not an equality check. A plugin declares the
 * oldest API it was written against; the host answers whether it is new enough.
 *
 *   1.0 plugin, 1.0 host  → true
 *   1.0 plugin, 1.1 host  → true   (1.1 only adds; nothing 1.0 relied on is gone)
 *   1.1 plugin, 1.0 host  → false  (the host lacks what the plugin asks for)
 *   2.0 plugin, 1.x host  → false  (a major bump is where removals live)
 *   1.x plugin, 2.0 host  → false  (1.x relied on things 2.0 may have removed)
 *
 * The last line is the important one: compatibility is not "provided >= required
 * numerically", it is "same major, and provided is not older". A 2.0 host cannot
 * promise it still honours the 1.x contract even though 2.0 > 1.0.
 *
 * Within a major version the contract is additive only — that is the whole point
 * of declaring a floor instead of pinning an exact build.
 */
export function isApiVersionCompatible(required, provided) {
  const want = parseVersion(required);
  const have = parseVersion(provided);
  if (want.length === 0 || have.length === 0) return false;
  if (want[0] !== have[0]) return false;
  return compareVersions(have, want) >= 0;
}

/**
 * Engine range check used by `engines.workbench` and registry entries.
 * Accepts `^`, `~`, `>=`, `<=`, `>`, `<`, `=` or a bare version.
 */
export function satisfiesVersion(range, version) {
  const match = /^(\^|~|>=|<=|>|<|=)?\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(range.trim());
  if (!match) return false;
  const [, operator = "", major, minor, patch] = match;
  const current = version.split("-")[0].split(".").map((part) => Number(part) || 0);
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
