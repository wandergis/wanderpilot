import type { DiffHunk, FileDiff } from "@pi-workbench/plugin-api";

const CONTEXT_LINES = 3;
const MAX_LCS_CELLS = 4_000_000;
const MAX_FILE_CHARS = 400_000;
const MAX_SNAPSHOT_CHARS = 300_000;

type Op = { type: "ctx" | "add" | "del"; text: string };

/**
 * Builds a structured, line-based diff between two file states.
 *
 * `before` and `after` are `undefined` when the file did not exist. Returning
 * `undefined` means "nothing to show" — identical content, or an oversized or
 * binary file that is not worth diffing.
 */
export function createFileDiff(
  relativePath: string,
  before: string | undefined,
  after: string | undefined,
): FileDiff | undefined {
  if (before === undefined && after === undefined) return undefined;
  if (before === after) return undefined;
  if (before === null || after === null) return undefined;

  const base = {
    path: relativePath,
    relativePath,
    status: (before === undefined
      ? "created"
      : after === undefined
        ? "deleted"
        : "modified") as FileDiff["status"],
  };

  if (isBinary(before) || isBinary(after) || isOversized(before) || isOversized(after)) {
    return {
      ...base,
      additions: 0,
      deletions: 0,
      binary: isBinary(before) || isBinary(after) || undefined,
      truncated: true,
      hunks: [],
    };
  }

  const ops = diffLines(toLines(before), toLines(after));
  const hunks = toHunks(ops);
  const additions = ops.filter((op) => op.type === "add").length;
  const deletions = ops.filter((op) => op.type === "del").length;

  return {
    ...base,
    additions,
    deletions,
    hunks,
    before: withinSnapshotLimit(before) ? before : undefined,
    after: withinSnapshotLimit(after) ? after : undefined,
    truncated: withinSnapshotLimit(before) && withinSnapshotLimit(after) ? undefined : true,
  };
}

export function toLines(text: string | undefined): string[] {
  if (!text) return [];
  const normalized = text.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export function diffLines(a: string[], b: string[]): Op[] {
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;

  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const ops: Op[] = a.slice(0, prefix).map((text): Op => ({ type: "ctx", text }));
  ops.push(...diffMiddle(a.slice(prefix, a.length - suffix), b.slice(prefix, b.length - suffix)));
  ops.push(...a.slice(a.length - suffix).map((text): Op => ({ type: "ctx", text })));
  return ops;
}

function diffMiddle(a: string[], b: string[]): Op[] {
  if (a.length === 0) return b.map((text) => ({ type: "add", text }) as Op);
  if (b.length === 0) return a.map((text) => ({ type: "del", text }) as Op);
  if (a.length * b.length > MAX_LCS_CELLS) {
    return [
      ...a.map((text) => ({ type: "del", text }) as Op),
      ...b.map((text) => ({ type: "add", text }) as Op),
    ];
  }

  const rows = a.length + 1;
  const cols = b.length + 1;
  const table = new Uint16Array(rows * cols);
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      table[i * cols + j] =
        a[i - 1] === b[j - 1]
          ? table[(i - 1) * cols + (j - 1)] + 1
          : Math.max(table[(i - 1) * cols + j], table[i * cols + (j - 1)]);
    }
  }

  const reversed: Op[] = [];
  let i = a.length;
  let j = b.length;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      reversed.push({ type: "ctx", text: a[i - 1] });
      i -= 1;
      j -= 1;
    } else if (table[(i - 1) * cols + j] > table[i * cols + (j - 1)]) {
      reversed.push({ type: "del", text: a[i - 1] });
      i -= 1;
    } else {
      reversed.push({ type: "add", text: b[j - 1] });
      j -= 1;
    }
  }
  while (i > 0) {
    reversed.push({ type: "del", text: a[i - 1] });
    i -= 1;
  }
  while (j > 0) {
    reversed.push({ type: "add", text: b[j - 1] });
    j -= 1;
  }
  return reversed.reverse();
}

function toHunks(ops: Op[]): DiffHunk[] {
  if (ops.length === 0) return [];

  const annotated: Array<{
    type: Op["type"];
    text: string;
    oldLine?: number;
    newLine?: number;
  }> = [];
  let oldNo = 1;
  let newNo = 1;
  for (const op of ops) {
    if (op.type === "ctx") {
      annotated.push({ ...op, oldLine: oldNo, newLine: newNo });
      oldNo += 1;
      newNo += 1;
    } else if (op.type === "del") {
      annotated.push({ ...op, oldLine: oldNo });
      oldNo += 1;
    } else {
      annotated.push({ ...op, newLine: newNo });
      newNo += 1;
    }
  }

  const changed = annotated
    .map((line, index) => (line.type === "ctx" ? -1 : index))
    .filter((index) => index >= 0);
  if (changed.length === 0) return [];

  const ranges: Array<[number, number]> = [];
  for (const index of changed) {
    const start = Math.max(0, index - CONTEXT_LINES);
    const end = Math.min(annotated.length, index + CONTEXT_LINES + 1);
    const previous = ranges[ranges.length - 1];
    if (previous && start <= previous[1]) {
      previous[1] = Math.max(previous[1], end);
    } else {
      ranges.push([start, end]);
    }
  }

  return ranges.map(([start, end]) => {
    const lines = annotated.slice(start, end);
    const oldLines = lines.filter((line) => line.type !== "add");
    const newLines = lines.filter((line) => line.type !== "del");
    const previous = annotated[start - 1];
    return {
      oldStart: oldLines[0]?.oldLine ?? (previous?.oldLine ?? 0) + 1,
      oldLines: oldLines.length,
      newStart: newLines[0]?.newLine ?? (previous?.newLine ?? 0) + 1,
      newLines: newLines.length,
      lines,
    };
  });
}

function isBinary(text: string | undefined): boolean {
  return text !== undefined && text.includes("\u0000");
}

function isOversized(text: string | undefined): boolean {
  return text !== undefined && text.length > MAX_FILE_CHARS;
}

function withinSnapshotLimit(text: string | undefined): boolean {
  return text === undefined || text.length <= MAX_SNAPSHOT_CHARS;
}
