import type { ApprovalDecision } from "@pi-workbench/plugin-api";
import { classifyDangerousCommand, type DangerousCommandMatch } from "./dangerous-command";

export interface ApprovalResolution {
  remember: boolean;
  block?: { block: true; reason: string };
}

/** Returns the match that still needs a user decision, or undefined. */
export function approvalFor(
  command: string,
  allowedRules: ReadonlySet<string>,
): DangerousCommandMatch | undefined {
  const match = classifyDangerousCommand(command);
  if (!match) return undefined;
  if (allowedRules.has(match.rule)) return undefined;
  return match;
}

/** Maps a decision to the hook result and whether the rule is remembered. */
export function resolveApproval(
  decision: ApprovalDecision,
  match: DangerousCommandMatch,
): ApprovalResolution {
  return {
    remember: decision === "allow-session",
    block:
      decision === "deny"
        ? { block: true, reason: `Blocked by Workbench guard: ${match.title}` }
        : undefined,
  };
}
