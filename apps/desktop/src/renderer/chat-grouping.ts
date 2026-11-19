import { resolveChatBlock, type ChatItem, type PluginSnapshot } from "@pi-workbench/plugin-api";
import { interruptedTurns } from "./turn-completion";

export type ToolItem = Extract<ChatItem, { kind: "tool" }>;
export type AssistantItem = Extract<ChatItem, { kind: "assistant" }>;

export type ThoughtStep = {
  kind: "thought";
  id: string;
  thinking: string;
  startedAt?: number;
  endedAt?: number;
  live: boolean;
  timestamp: number;
};

/**
 * Commentary the model wrote between tool batches. A finished turn folds it
 * into the execution group so the transcript ends on the real answer.
 */
export type NoteStep = {
  kind: "note";
  id: string;
  text: string;
  timestamp: number;
  item: AssistantItem;
};

export type RunStep = { kind: "tool"; id: string; item: ToolItem } | ThoughtStep | NoteStep;

export type ConversationEntry =
  | ChatItem
  | { kind: "tool-run"; id: string; steps: RunStep[] }
  | ThoughtStep
  | { kind: "interrupted"; id: string; prompt: Extract<ChatItem, { kind: "user" }> };

/**
 * Tools that rewrite one shared document on every call (`todo` updates the same
 * task list) should render once per turn. Keeping every historical revision
 * repeats the same list; the latest call already contains the whole state.
 */
const STATE_TOOLS = new Set(["todo"]);

export function collapseStateTools(items: ChatItem[]): ChatItem[] {
  const last = new Map<string, string>();
  const turnOf = new Map<ChatItem, number>();
  let turn = 0;
  for (const item of items) {
    if (item.kind === "user" && !item.pending) turn += 1;
    turnOf.set(item, turn);
    if (item.kind === "tool" && STATE_TOOLS.has(item.name)) {
      last.set(`${turn}:${item.name}`, item.id);
    }
  }
  return items.filter((item) => {
    if (item.kind !== "tool" || !STATE_TOOLS.has(item.name)) return true;
    return last.get(`${turnOf.get(item)}:${item.name}`) === item.id;
  });
}

/** Collapses thinking and tool calls into one compact execution group. */
export function groupConversation(
  items: ChatItem[],
  plugins: PluginSnapshot[],
  running: boolean,
  readOnly: boolean,
): ConversationEntry[] {
  const entries: ConversationEntry[] = [];
  // A detached transcript is not a resumable turn: it must never offer the
  // retry affordance that an interrupted main-conversation turn shows.
  const gaps = readOnly ? new Set<string>() : interruptedTurns(items, running);
  // Turn membership and the reply that closes each turn decide which text is
  // final. Everything else is commentary and folds into the execution group.
  const turnOf = new Map<string, number>();
  const finalText = new Map<number, string>();
  let turn = 0;
  for (const item of items) {
    if (item.kind === "user" && !item.pending && !item.steer) turn += 1;
    turnOf.set(item.id, turn);
    if (item.kind === "assistant" && item.text) finalText.set(turn, item.id);
  }
  const lastTurn = items.length > 0 ? (turnOf.get(items[items.length - 1].id) ?? 0) : 0;
  // The live turn has no final reply yet: keeping its text outside the group
  // preserves the streaming view until the turn settles.
  const settled = (id: string) => {
    const value = turnOf.get(id) ?? 0;
    return value < lastTurn || !running;
  };
  let buffer: RunStep[] = [];
  let prompt: Extract<ChatItem, { kind: "user" }> | undefined;
  const flush = () => {
    if (buffer.length === 1) {
      const only = buffer[0];
      const previous = entries[entries.length - 1];
      // A lone thought right after an execution group belongs to that group:
      // rendering it as its own row adds visual noise without new context.
      if (only.kind === "thought" && previous?.kind === "tool-run") {
        previous.steps.push(only);
        buffer = [];
        return;
      }
      if (only.kind === "thought" && previous?.kind === "tool") {
        entries[entries.length - 1] = {
          kind: "tool-run",
          id: `run-${previous.id}`,
          steps: [{ kind: "tool", id: previous.id, item: previous }, only],
        };
        buffer = [];
        return;
      }
      entries.push(only.kind === "tool" ? only.item : only.kind === "note" ? only.item : only);
    }
    if (buffer.length > 1) {
      entries.push({ kind: "tool-run", id: `run-${buffer[0].id}`, steps: buffer });
    }
    buffer = [];
  };
  const closeTurn = () => {
    flush();
    if (prompt && gaps.has(prompt.id)) {
      entries.push({ kind: "interrupted", id: `interrupted-${prompt.id}`, prompt });
    }
    prompt = undefined;
  };
  for (const item of items) {
    if (item.kind === "user") {
      // Queued and steer prompts are not turn boundaries: one belongs to the
      // next send, the other lands inside the turn that is still running.
      if (item.pending || item.steer) {
        flush();
        entries.push(item);
        continue;
      }
      closeTurn();
      prompt = item;
      entries.push(item);
      continue;
    }
    if (item.kind === "tool") {
      // Blocks that render their own artifact stay visible outside the group.
      if (resolveChatBlock(item, plugins)?.contribution.standalone) {
        flush();
        entries.push(item);
        continue;
      }
      buffer.push({ kind: "tool", id: item.id, item });
      continue;
    }
    // A compaction boundary splits the run it interrupted: the steps before it
    // belong to the summarized context, the steps after it are new work.
    if (item.kind === "compaction") {
      flush();
      entries.push(item);
      continue;
    }
    if (item.kind === "assistant" && !item.text && item.thinking) {
      buffer.push({
        kind: "thought",
        id: item.id,
        thinking: item.thinking,
        startedAt: item.thinkingStartedAt,
        endedAt: item.thinkingEndedAt,
        live: item.streaming,
        timestamp: item.timestamp,
      });
      continue;
    }
    // Commentary before the final reply folds into the run instead of holding
    // the user's attention after the turn is over.
    if (
      item.kind === "assistant" &&
      item.text &&
      !item.error &&
      !item.streaming &&
      settled(item.id) &&
      finalText.get(turnOf.get(item.id) ?? 0) !== item.id
    ) {
      if (item.thinking) {
        buffer.push({
          kind: "thought",
          id: item.id,
          thinking: item.thinking,
          startedAt: item.thinkingStartedAt,
          endedAt: item.thinkingEndedAt,
          live: false,
          timestamp: item.timestamp,
        });
      }
      buffer.push({
        kind: "note",
        id: item.id,
        text: item.text,
        timestamp: item.timestamp,
        item,
      });
      continue;
    }
    // Pi opens a fresh assistant item between tool batches; it renders nothing,
    // so it must not split the run that is already on screen.
    if (
      item.kind === "assistant" &&
      !item.text &&
      !item.thinking &&
      !item.streaming &&
      !item.error
    ) {
      continue;
    }
    flush();
    entries.push(item);
  }
  closeTurn();
  return entries;
}
