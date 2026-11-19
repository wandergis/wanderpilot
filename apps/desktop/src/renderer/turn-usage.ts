import type { ChatItem, TokenUsage } from "@pi-workbench/plugin-api";

/**
 * True for the last written assistant reply of a turn. Intermediate replies
 * between tool calls stay chrome-free: no copy button and no footer gap.
 *
 * While a turn is still running there is no final reply yet: the trailing text
 * may be followed by more calls and another answer, so a live turn reports no
 * footer until it settles.
 */
export function isFinalAssistantText(
  items: ChatItem[],
  index: number,
  running = false,
): boolean {
  const item = items[index];
  if (!item || item.kind !== "assistant" || !item.text) return false;
  for (let cursor = index + 1; cursor < items.length; cursor += 1) {
    const candidate = items[cursor];
    // Steer and queued prompts stay inside the open turn.
    if (candidate.kind === "user" && !candidate.steer && !candidate.pending) return true;
    if (candidate.kind === "assistant" && candidate.text) return false;
  }
  return !running;
}

/**
 * Pi emits one assistant message per model call, so a tool-using turn carries
 * several usage records. The transcript reports one aggregate on the last
 * written message of the turn: input/output are summed, while totalTokens stays
 * the final context size instead of double-counting overlapping calls.
 */
export function turnUsage(
  items: ChatItem[],
  index: number,
  running = false,
): TokenUsage | undefined {
  if (!isFinalAssistantText(items, index, running)) return undefined;
  let start = index;
  while (start > 0 && items[start - 1].kind !== "user") start -= 1;
  let end = index;
  while (end + 1 < items.length && items[end + 1].kind !== "user") end += 1;

  let input = 0;
  let output = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let cost = 0;
  let totalTokens = 0;
  for (let cursor = start; cursor <= end; cursor += 1) {
    const candidate = items[cursor];
    if (candidate.kind !== "assistant" || !candidate.usage) continue;
    input += candidate.usage.input;
    output += candidate.usage.output;
    cacheRead += candidate.usage.cacheRead;
    cacheWrite += candidate.usage.cacheWrite;
    cost += candidate.usage.cost;
    totalTokens = Math.max(totalTokens, candidate.usage.totalTokens);
  }
  if (!totalTokens && !input && !output) return undefined;
  return { input, output, cacheRead, cacheWrite, totalTokens, cost };
}
