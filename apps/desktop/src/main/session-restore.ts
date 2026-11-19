/**
 * Startup session precedence: reopen the saved conversation only when it still
 * exists in the current workspace. A deleted or foreign session id falls back
 * to the fresh session Pi created during initialize.
 */
export function resolveRestoreSession(
  saved: string | undefined,
  sessions: readonly { id: string }[],
): string | undefined {
  if (!saved) return undefined;
  return sessions.some((session) => session.id === saved) ? saved : undefined;
}
