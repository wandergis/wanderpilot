/** Types for the session scanner (see `usage-scan.mjs`). */
import type { UsageSample } from "./usage-aggregate.d.mts";

export function scanSessionFile(file: string): Promise<UsageSample[]>;
export function listSessionFiles(dir: string): Promise<string[]>;
export function scanSessions(options: {
  sessionDir: string;
  indexPath?: string;
  now?: () => number;
}): Promise<{ samples: UsageSample[]; scanned: number; reused: number }>;
