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
