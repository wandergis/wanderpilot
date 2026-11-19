const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

function isTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith("|") || trimmed.endsWith("|");
}

/**
 * `marked` used `breaks: true`, while Words follows strict CommonMark, where a
 * single newline inside a paragraph stays a space. Model output relies on those
 * newlines for paragraphs and lists, so trailing two spaces (a CommonMark hard
 * break) restore the previous look without touching code or table rows.
 */
export function preserveHardBreaks(source: string): string {
  if (!source.includes("\n")) return source;
  const lines = source.split("\n");
  let fence: string | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const match = FENCE.exec(line);
    if (match) {
      const marker = match[1]?.[0] ?? "`";
      if (fence === null) fence = marker;
      else if (marker === fence) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const next = lines[index + 1];
    if (!line.trim() || next === undefined || !next.trim()) continue;
    if (/\s$/.test(line)) continue;
    if (/^(?: {4,}|\t)/.test(line)) continue;
    if (isTableRow(line) || isTableRow(next)) continue;
    lines[index] = `${line}  `;
  }
  return lines.join("\n");
}
