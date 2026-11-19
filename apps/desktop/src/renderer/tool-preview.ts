export interface StreamedToolPreview {
  path?: string;
  content?: string;
  edits?: number;
}

/**
 * Reads a JSON string value while the model is still generating arguments.
 * The value is usually incomplete, so this decodes escapes until the closing
 * quote (or the end of the buffer) instead of waiting for JSON.parse.
 */
export function partialJsonString(text: string, key: string): string | undefined {
  const match = new RegExp(`"${key}"\\s*:\\s*"`).exec(text);
  if (!match) return undefined;
  const rest = text.slice(match.index + match[0].length);
  let value = "";
  for (let index = 0; index < rest.length; index += 1) {
    const char = rest[index];
    if (char === '"') return value;
    if (char !== "\\") {
      value += char;
      continue;
    }
    const next = rest[index + 1];
    if (next === undefined) break;
    if (next === "n") value += "\n";
    else if (next === "t") value += "\t";
    else if (next === "r") value += "\r";
    else if (next === "u") {
      const hex = rest.slice(index + 2, index + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
      value += String.fromCharCode(Number.parseInt(hex, 16));
      index += 4;
    } else {
      value += next;
    }
    index += 1;
  }
  return value;
}

/** Preview of the arguments a write/edit call is still generating. */
export function streamedToolPreview(name: string, argsText: string): StreamedToolPreview {
  if (!argsText) return {};
  return {
    path: partialJsonString(argsText, "path"),
    content: name === "write" ? partialJsonString(argsText, "content") : undefined,
    edits:
      name === "edit" ? (argsText.match(/"oldText"\s*:/g) ?? []).length || undefined : undefined,
  };
}
