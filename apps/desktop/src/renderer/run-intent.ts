const EDIT_TOOLS = new Set(["edit", "write", "apply_patch", "patch"]);
const EXPLORE_TOOLS = new Set([
  "read",
  "grep",
  "find",
  "ls",
  "glob",
  "search",
  "web_search",
  "web_fetch",
]);

export type RunIntentKind =
  | "reasoning"
  | "exploring"
  | "commands"
  | "editing"
  | "implementing"
  | "tools";

/**
 * Reads the mix of tools in one execution group as a phase label. The first
 * tool batch of a turn is usually exploration, a later batch that writes is
 * implementation, and a bash-only batch is command execution.
 */
export function runIntentKind(tools: string[]): RunIntentKind {
  if (tools.length === 0) return "reasoning";
  let edits = 0;
  let explores = 0;
  let commands = 0;
  for (const tool of tools) {
    if (EDIT_TOOLS.has(tool)) edits += 1;
    else if (EXPLORE_TOOLS.has(tool)) explores += 1;
    else if (tool === "bash" || tool === "shell") commands += 1;
  }
  if (edits > 0) return explores === 0 && commands === 0 ? "editing" : "implementing";
  if (explores > 0) return "exploring";
  if (commands > 0) return "commands";
  return "tools";
}

/**
 * A finished tool group folds away as soon as the model starts its next text
 * segment, unless the user opened it manually.
 */
export function hasLaterAssistantText(
  entries: ReadonlyArray<{ kind: string; text?: string }>,
  index: number,
): boolean {
  for (let cursor = index + 1; cursor < entries.length; cursor += 1) {
    const entry = entries[cursor];
    if (entry.kind === "user") return false;
    if (entry.kind === "assistant" && Boolean(entry.text)) return true;
  }
  return false;
}
