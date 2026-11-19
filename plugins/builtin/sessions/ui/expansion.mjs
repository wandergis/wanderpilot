/**
 * Canonical key for a project path.
 *
 * The tree receives paths from three different calls; a trailing separator or a
 * stale spelling must never create a second bucket for the same folder, or one
 * row's disclosure/cached sessions would show up under another project.
 */
export function projectKey(path) {
  const value = String(path ?? "");
  if (value.length <= 1) return value;
  return value.replace(/\/+$/, "");
}

/**
 * Per-project disclosure state for the session tree.
 *
 * Only explicit user choices are stored. A project without an entry falls back
 * to "open when active", so switching workspaces never rewrites the state of
 * the projects the user left behind.
 */
export function isProjectOpen(overrides, path, { active = false, filtering = false } = {}) {
  if (filtering) return true;
  return overrides.get(projectKey(path)) ?? active;
}

export function toggleProject(overrides, path, { active = false } = {}) {
  const next = new Map(overrides);
  next.set(projectKey(path), !isProjectOpen(overrides, path, { active }));
  return next;
}

/**
 * Moves the active marker from `previous` to `next`.
 *
 * The project being left stays open (it was open a moment ago), so switching
 * a conversation never collapses the groups the user was reading. A project
 * the user had explicitly collapsed stays collapsed. The project being entered
 * always opens.
 */
export function switchProject(overrides, previous, target) {
  const next = new Map(overrides);
  if (previous && !next.has(projectKey(previous))) next.set(projectKey(previous), true);
  next.delete(projectKey(target));
  return next;
}
