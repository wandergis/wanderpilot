const normalize = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/**
 * A market row is installed only when this exact skills.sh entry is tracked.
 * Same-named skills from other repositories must stay installable; legacy
 * registry rows without an id fall back to source + slug.
 */
export function isMarketSkillInstalled(item, installed) {
  return installed.some((entry) =>
    entry.marketId
      ? entry.marketId === item.id
      : entry.source === item.source && normalize(entry.slug) === normalize(item.slug),
  );
}
