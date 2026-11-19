import type { SessionConflict } from "@pi-workbench/plugin-api";

export interface ConflictParticipant {
  sessionId: string;
  sessionName: string;
  cwd: string;
  running: boolean;
  /** Paths this session wrote or edited during its current turn. */
  paths: string[];
}

/**
 * Two sessions streaming in the same folder are only a real hazard when they
 * touch the same file during the same turn. Overlapping historical edits are
 * already visible in the change panel and must not raise a live warning.
 */
export function findConflicts(
  participants: ConflictParticipant[],
  at = Date.now(),
): SessionConflict[] {
  const active = participants.filter(
    (participant) => participant.running && participant.paths.length > 0,
  );
  const conflicts: SessionConflict[] = [];
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const left = active[i];
      const right = active[j];
      if (left.cwd !== right.cwd) continue;
      const rightPaths = new Set(right.paths);
      for (const path of new Set(left.paths)) {
        if (!rightPaths.has(path)) continue;
        conflicts.push({
          cwd: left.cwd,
          path,
          sessionId: left.sessionId,
          sessionName: left.sessionName,
          otherSessionId: right.sessionId,
          otherSessionName: right.sessionName,
          at,
        });
      }
    }
  }
  return conflicts;
}
