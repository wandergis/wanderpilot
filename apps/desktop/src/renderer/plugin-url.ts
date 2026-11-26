/**
 * Where a plugin's UI module lives.
 *
 * The revision goes in the **path**, not just the query:
 *
 *     wander-plugin://builtin.browser/r3/ui/browser.mjs
 *
 * A plugin's own imports are resolved against their URL — `import "./state.mjs"`
 * inside `r3/ui/browser.mjs` becomes `r3/ui/state.mjs`. That is the point: an ES
 * module is cached by URL, so bumping only the entry's `?v=` left every shared
 * module on its old address, still holding its old exports. Adding an export to
 * `state.mjs` and reloading then mounted the panel against a stale module and it
 * failed to start — with the error pointing at the panel, not at the cache.
 *
 * Keeping the query string as well is harmless and keeps existing links working.
 */
export function pluginModuleUrl(
  plugin: { id: string; version: string; dir: string; revision?: number },
  entry: string,
): string {
  const revision = plugin.revision ?? 0;
  const path = entry.replace(/^\/+/, "");
  const cacheKey = encodeURIComponent(`${plugin.version}-${plugin.dir}-${revision}`);
  return `wander-plugin://${plugin.id}/r${revision}/${path}?v=${cacheKey}`;
}
