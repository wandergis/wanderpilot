/**
 * Browser state is conversation-scoped, so two projects that happen to reuse a
 * session id (or both fall back to the "scratch" bucket) must never share tabs.
 * The workspace prefix makes the isolation explicit in the persisted store.
 */
export function browserSessionKey(cwd, sessionId) {
  const workspace = normalizePath(cwd) || "workspace";
  const session =
    typeof sessionId === "string" && sessionId.trim() ? sessionId.trim() : "scratch";
  return `${workspace}::${session}`;
}

/**
 * Compares an agent tool's workspace with the project currently on screen.
 * Browser webContents live in the visible renderer, so a background project
 * cannot drive them without leaking its pages into another project.
 */
export function sameWorkspace(left, right) {
  const a = normalizePath(left);
  const b = normalizePath(right);
  return Boolean(a) && a === b;
}

export function browserWorkspaceError(activeCwd, toolCwd) {
  const active = normalizePath(activeCwd);
  const owner = normalizePath(toolCwd);
  if (!active || !owner || active === owner) return "";
  return `Browser tools only run in the project on screen. Switch back to ${owner} to use the browser.`;
}

function normalizePath(value) {
  return typeof value === "string" ? value.trim().replace(/[\\/]+$/, "") : "";
}
