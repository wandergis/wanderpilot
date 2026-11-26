import type { ChatItem, Locale } from "@wanderpilot/plugin-api";

function isVisibleAssistant(item: ChatItem): boolean {
  return item.kind === "assistant" && Boolean(item.text || item.thinking || item.error);
}

/**
 * Total wall-clock time for the turn that ends at `index`. Only the last
 * visible assistant message of a turn reports it, so tool-using turns show a
 * single duration instead of one per model call. Steer messages stay inside
 * the turn they interrupted, so the clock starts at the original prompt.
 */
export function turnElapsedMs(
  items: ChatItem[],
  index: number,
  running = false,
): number | undefined {
  const item = items[index];
  if (!item || item.kind !== "assistant" || item.streaming) return undefined;

  // The live turn keeps accumulating; its duration belongs to the footer that
  // appears once the turn settles.
  if (running) {
    let open = true;
    for (let cursor = index + 1; cursor < items.length; cursor += 1) {
      const candidate = items[cursor];
      if (candidate.kind === "user" && !candidate.steer && !candidate.pending) {
        open = false;
        break;
      }
    }
    if (open) return undefined;
  }

  let start = index;
  while (start > 0 && items[start - 1].kind !== "user") start -= 1;
  let end = index;
  while (end + 1 < items.length && items[end + 1].kind !== "user") end += 1;

  for (let cursor = end; cursor >= start; cursor -= 1) {
    if (isVisibleAssistant(items[cursor])) {
      if (cursor !== index) return undefined;
      break;
    }
  }

  const prompt = items[start - 1];
  if (!prompt || prompt.kind !== "user" || prompt.pending) return undefined;
  let origin = prompt;
  for (let cursor = start - 1; cursor >= 0; cursor -= 1) {
    const candidate = items[cursor];
    if (candidate.kind !== "user" || candidate.pending || candidate.steer) continue;
    origin = candidate;
    break;
  }

  const finishedAt = items[end]?.timestamp ?? item.timestamp;
  return Math.max(0, finishedAt - origin.timestamp);
}

/**
 * The instant the turn at `index` finished, for the footer's "at 14:32" half.
 *
 * "耗时 42s" answers "was that slow". It does not answer "was that just now,
 * or from before I walked away" — which is the question a transcript you came
 * back to actually raises. Same window as `turnElapsedMs`, so the two can never
 * disagree about which turn they describe.
 */
export function turnFinishedAt(items: ChatItem[], index: number): number | undefined {
  const item = items[index];
  if (!item || item.kind !== "assistant" || item.streaming) return undefined;

  let start = index;
  while (start > 0 && items[start - 1].kind !== "user") start -= 1;
  let end = index;
  while (end + 1 < items.length && items[end + 1].kind !== "user") end += 1;

  for (let cursor = end; cursor >= start; cursor -= 1) {
    if (isVisibleAssistant(items[cursor])) {
      if (cursor !== index) return undefined;
      break;
    }
  }

  const prompt = items[start - 1];
  if (!prompt || prompt.kind !== "user" || prompt.pending) return undefined;
  return items[end]?.timestamp ?? item.timestamp;
}

/** Compact duration for the turn footer: 820ms · 18s · 2m 7s · 1h 4m. */
export function formatWorkedDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

/** Short local timestamp shown when hovering a user message. */
export function formatMessageTime(timestamp: number, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(timestamp);
}
