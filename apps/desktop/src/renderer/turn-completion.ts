import type { ChatItem } from "@pi-workbench/plugin-api";

type UserItem = Extract<ChatItem, { kind: "user" }>;

/**
 * Turns that never produced assistant text: the user stopped the model, the
 * provider returned nothing, or the app closed mid-turn. The prompt is the
 * only way back in, so the transcript offers Retry there. Provider errors keep
 * their own assistant item (and inline error card), so they are not gaps.
 *
 * Steer messages stay inside the turn they interrupted, and queued prompts
 * belong to the next turn, so neither starts a new prompt slot.
 */
export function interruptedTurns(items: ChatItem[], running: boolean): Map<string, UserItem> {
  const gaps = new Map<string, UserItem>();
  let prompt: UserItem | undefined;
  let answered = false;
  let failed = false;

  const settle = (open: boolean) => {
    if (prompt && !answered && !failed && !open) gaps.set(prompt.id, prompt);
    prompt = undefined;
    answered = false;
    failed = false;
  };

  for (const item of items) {
    if (item.kind === "user" && !item.pending && !item.steer) {
      settle(false);
      prompt = item;
      continue;
    }
    if (item.kind === "assistant" && item.text) answered = true;
    if (item.kind === "assistant" && item.error) failed = true;
  }

  settle(running);
  return gaps;
}
