/**
 * Decides which `release/` artifacts are old enough to delete.
 *
 * Every build leaves eight files behind — dmg, zip and blockmap for two
 * architectures — at about 1.3 GB per version. Nothing removed them, so after
 * eight releases the directory held 12 GB, and every one of those files had
 * already been uploaded to a GitHub release: the local copy is a convenience,
 * not the source of truth.
 *
 * Two versions stay: the one just built and the one before it. The previous
 * version is what you install when the new one misbehaves, and re-deriving it
 * means checking out the tag and rebuilding 660 MB of dmgs.
 *
 * Lives outside `release-local.mjs` because that file does its work at import
 * time — importing it to reach this rule would start a build.
 */

/** How many versions to keep, newest first. */
export const KEEP_BUILDS = 2;

/**
 * `WanderPilot-0.7.7-arm64.dmg` → `0.7.7`.
 *
 * Anchored on the name electron-builder actually produces so that a stray file
 * someone dropped in `release/` is never a deletion candidate: anything this
 * pattern does not match is left alone.
 *
 * The pre-release part is deliberately narrow (`-rc.1`, not `-anything`):
 * `0.7.7-arm64.dmg` carries the architecture in the same position, and a loose
 * `-[\w.]+` turned that into version `0.7.7-arm64` — one version per
 * architecture, which silently means "never prune anything".
 */
const BUILD_NAME = /^WanderPilot-(\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?)(?=[.-]|$)/;

export function buildVersionOf(name) {
  return BUILD_NAME.exec(name)?.[1];
}

/**
 * Segment-wise comparison, and a pre-release sorts below its release.
 *
 * `"0.10.0" < "0.9.0"` under string comparison, which is the classic way a
 * cleanup rule deletes the newest build instead of the oldest.
 */
export function compareVersions(a, b) {
  const core = (value) => value.split("-")[0].split(".").map(Number);
  const left = core(a);
  const right = core(b);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  const leftPre = a.includes("-");
  const rightPre = b.includes("-");
  if (leftPre !== rightPre) return leftPre ? -1 : 1;
  if (!leftPre) return 0;
  return a.split("-").slice(1).join("-").localeCompare(b.split("-").slice(1).join("-"));
}

/**
 * Splits `release/` into what to keep and what to remove.
 *
 * Returns names, not paths, and leaves the deleting to the caller: the rule is
 * worth testing, the `rmSync` is not.
 */
export function staleBuilds(names, keep = KEEP_BUILDS) {
  const byVersion = new Map();
  for (const name of names) {
    const version = buildVersionOf(name);
    if (!version) continue;
    const list = byVersion.get(version);
    if (list) list.push(name);
    else byVersion.set(version, [name]);
  }

  const ordered = [...byVersion.keys()].sort((a, b) => compareVersions(b, a));
  const kept = ordered.slice(0, Math.max(0, keep));
  const keepSet = new Set(kept);
  const remove = [];
  for (const [version, files] of byVersion) {
    if (!keepSet.has(version)) remove.push(...files);
  }
  return { kept, remove };
}
