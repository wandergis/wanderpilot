import type { ChatItem, TurnFileSummary } from "@pi-workbench/plugin-api";
import { createFileDiff } from "./diff";

export interface TurnFileSnapshot {
  path: string;
  relativePath: string;
  before?: string;
  after?: string;
  status: TurnFileSummary["status"];
  additions: number;
  deletions: number;
}

export interface TurnDraft {
  id: string;
  text: string;
  createdAt: number;
  files: Map<string, TurnFileSnapshot>;
}

export interface StoredTurnCheckpoint {
  id: string;
  text: string;
  createdAt: number;
  files: TurnFileSnapshot[];
}

export function createTurnDraft(id: string, text: string, createdAt = Date.now()): TurnDraft {
  return { id, text, createdAt, files: new Map() };
}

/**
 * Records the net effect of one turn on one file. A turn can edit the same
 * file twice, so the snapshot keeps the first `before` and the latest `after`;
 * the summary therefore always describes the whole turn, not the last call.
 */
export function recordTurnFile(
  draft: TurnDraft,
  path: string,
  relativePath: string,
  before: string | undefined,
  after: string | undefined,
): boolean {
  const existing = draft.files.get(path);
  const base = existing ? existing.before : before;
  const diff = createFileDiff(relativePath, base, after);
  if (!diff) return false;
  draft.files.set(path, {
    path,
    relativePath,
    before: base,
    after,
    status: diff.status,
    additions: diff.additions,
    deletions: diff.deletions,
  });
  return true;
}

export function summarizeTurn(files: Iterable<TurnFileSnapshot>): TurnFileSummary[] {
  return [...files]
    .map((file) => ({
      relativePath: file.relativePath,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
    }))
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath));
}

export function toStoredCheckpoint(draft: TurnDraft): StoredTurnCheckpoint {
  return {
    id: draft.id,
    text: draft.text,
    createdAt: draft.createdAt,
    files: [...draft.files.values()].sort((left, right) =>
      left.relativePath.localeCompare(right.relativePath),
    ),
  };
}

/**
 * Replayed transcripts lose the runtime ids the checkpoints were recorded
 * under, so a restored session matches them back by prompt text and time.
 * The window is generous because the persisted timestamp is written when the
 * turn starts, while Pi records the user message a few milliseconds later.
 */
export function attachCheckpoints(
  items: ChatItem[],
  checkpoints: StoredTurnCheckpoint[],
): ChatItem[] {
  if (checkpoints.length === 0) return items;
  const used = new Set<string>();
  const ordered = [...checkpoints].sort((left, right) => left.createdAt - right.createdAt);
  return items.map((item) => {
    if (item.kind !== "user" || item.pending || !item.text) return item;
    const match = ordered.find(
      (checkpoint) =>
        !used.has(checkpoint.id) &&
        checkpoint.text === item.text &&
        Math.abs(checkpoint.createdAt - item.timestamp) < 120_000,
    );
    if (!match || match.files.length === 0) return item;
    used.add(match.id);
    return { ...item, files: summarizeTurn(match.files) };
  });
}
