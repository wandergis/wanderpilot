import type { DiffHunk } from "@pi-workbench/plugin-api";

export function splitTextLines(text: string): { lines: string[]; trailing: boolean } {
  const normalized = text.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const trailing = lines.length > 0 && lines[lines.length - 1] === "";
  if (trailing) lines.pop();
  return { lines, trailing };
}

/**
 * Applies the inverse of one hunk to the file's current text. The caller must
 * have verified that `current` is the `after` snapshot the hunk was built from;
 * line positions are only meaningful against that exact revision.
 */
export function revertHunkText(current: string, hunk: DiffHunk): string {
  const { lines, trailing } = splitTextLines(current);
  const from = hunk.newStart - 1;
  if (from < 0 || from + hunk.newLines > lines.length) {
    throw new Error("This hunk no longer matches the file.");
  }
  const replacement = hunk.lines
    .filter((line) => line.type !== "add")
    .map((line) => line.text);
  lines.splice(from, hunk.newLines, ...replacement);
  return `${lines.join("\n")}${trailing ? "\n" : ""}`;
}
