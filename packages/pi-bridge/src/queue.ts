import type { PromptInput } from "./context";

export interface QueuedPrompt {
  id: string;
  input: PromptInput;
}

/** FIFO for prompts submitted while a turn is still streaming. */
export class PromptQueue {
  private items: QueuedPrompt[] = [];
  private sequence = 0;

  push(input: PromptInput): QueuedPrompt {
    this.sequence += 1;
    const item = { id: `queued-${Date.now()}-${this.sequence}`, input };
    this.items.push(item);
    return item;
  }

  shift(): QueuedPrompt | undefined {
    return this.items.shift();
  }

  clear(): number {
    const count = this.items.length;
    this.items = [];
    return count;
  }

  remove(id: string): boolean {
    const index = this.items.findIndex((item) => item.id === id);
    if (index < 0) return false;
    this.items.splice(index, 1);
    return true;
  }

  /** Moves one queued prompt to a new position in the FIFO. */
  move(id: string, index: number): boolean {
    const from = this.items.findIndex((item) => item.id === id);
    if (from < 0) return false;
    const [moved] = this.items.splice(from, 1);
    const target = Math.max(0, Math.min(index, this.items.length));
    this.items.splice(target, 0, moved);
    return true;
  }

  get size(): number {
    return this.items.length;
  }

  get all(): readonly QueuedPrompt[] {
    return this.items;
  }
}
