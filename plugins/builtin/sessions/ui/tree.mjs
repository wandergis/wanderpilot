import { projectKey } from "./expansion.mjs";

/** The project matching the open workspace is the only active row. */
export function isActiveProject(path, cwd) {
  return projectKey(path) === projectKey(cwd);
}

/**
 * Conversations painted under one project header.
 *
 * The cached list is trusted only for the workspace it was fetched for. A
 * refresh that lands mid-switch carries a newer cwd than its project rows, and
 * without this check the row for the previously active folder renders the
 * conversations of the folder being opened.
 */
export function projectRows({ path, cwd, sessions, sessionsPath, remote }) {
  const key = projectKey(path);
  if (isActiveProject(key, cwd)) {
    return projectKey(sessionsPath) === key ? sessions : [];
  }
  return remote.get(key) ?? [];
}

/**
 * The archived sessions the footer drawer shows, across every project.
 *
 * Archiving used to render one drawer per project body, each with its own
 * count, all sharing a single open/closed flag — so archiving in three folders
 * grew three rows and opening one opened all of them. The drawer is one row at
 * the foot of the column, so it needs every archived session in one list.
 *
 * `matches` is applied here rather than by the caller: a drawer that counts
 * sessions the search has filtered out would say "3" above a list of one.
 */
export function archivedDrawerRows(sessions, matches) {
  return sessions.filter((session) => session.archived && matches(session));
}

/**
 * Which project a session belongs to.
 *
 * The archived drawer lists sessions from every project at once, so each row
 * has to say where it came from — otherwise a row under the last folder looks
 * like it belongs to that folder. The workspace's own list covers the active
 * project; every other project answers from its own cached list.
 *
 * Returns `undefined` for a session nobody claims, which the caller renders
 * without a project label rather than guessing.
 */
export function projectOfSession({ id, cwd, sessions, sessionsPath, remote }) {
  const activeKey = projectKey(cwd);
  if (projectKey(sessionsPath) === activeKey && sessions.some((s) => s.id === id)) {
    return cwd;
  }
  for (const [path, rows] of remote) {
    if (rows.some((s) => s.id === id)) return path;
  }
  return undefined;
}
