import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";

export const RECENT_WORKSPACES_LIMIT = 8;

/**
 * Recent workspace list: resolved paths, no duplicates, capped so the switcher
 * stays scannable.
 *
 * The list doubles as the sidebar's project order, so `promote: false` keeps an
 * existing entry where it is: switching into a project must not reshuffle the
 * tree under the user's cursor. Folders that are not in the list yet still land
 * on top, because adding one is an explicit act and should be visible.
 */
export function rememberWorkspace(
  recent: readonly string[] | undefined,
  next: string,
  { limit = RECENT_WORKSPACES_LIMIT, promote = true } = {},
): string[] {
  const target = resolve(next);
  const existing = (recent ?? []).map((entry) => resolve(entry));
  const merged =
    existing.includes(target) && !promote ? existing : [target, ...existing];
  return [...new Set(merged)].slice(0, limit);
}

/** Drop folders that no longer exist and collapse duplicates. */
export function pruneWorkspaces(
  recent: readonly string[] | undefined,
  exists: (path: string) => boolean = existsSync,
): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const entry of recent ?? []) {
    const path = resolve(entry);
    if (seen.has(path) || !exists(path)) continue;
    seen.add(path);
    kept.push(path);
  }
  return kept;
}

/**
 * Drops one folder from the project list. This is a list operation only: the
 * folder, its files and the session transcripts on disk are left untouched.
 */
export function forgetWorkspace(
  recent: readonly string[] | undefined,
  target: string,
): string[] {
  const drop = resolve(target);
  return (recent ?? [])
    .map((entry) => resolve(entry))
    .filter((path) => path !== drop);
}

export interface ProjectRow {
  path: string;
  name: string;
  sessions: number;
  latest?: string;
  active: boolean;
}

/**
 * Joins the recent-workspace list with per-folder session stats so the sidebar
 * can show every project with its own conversation count.
 */
export function buildProjects(
  recent: readonly string[],
  stats: ReadonlyMap<string, { sessions: number; latest?: string }>,
  cwd: string,
  aliases: Readonly<Record<string, string>> = {},
): ProjectRow[] {
  const active = resolve(cwd);
  return recent.map((entry) => {
    const path = resolve(entry);
    const stat = stats.get(path);
    const alias = aliases[path]?.trim();
    return {
      path,
      name: alias || basename(path) || path,
      sessions: stat?.sessions ?? 0,
      latest: stat?.latest,
      active: path === active,
    };
  });
}

/**
 * Startup workspace precedence: explicit env override, then the last saved
 * workspace if it still exists, then the default folder.
 */
export function resolveStartupWorkspace(options: {
  envCwd?: string;
  saved?: string;
  fallback: string;
  exists?: (path: string) => boolean;
}): string {
  const exists = options.exists ?? existsSync;
  if (options.envCwd) return resolve(options.envCwd);
  if (options.saved && exists(options.saved)) return resolve(options.saved);
  return resolve(options.fallback);
}
