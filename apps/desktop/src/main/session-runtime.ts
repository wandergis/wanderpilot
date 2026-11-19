/**
 * Tracks one Pi engine per live conversation so switching sessions never has to
 * dispose the engine that is streaming. Engines are keyed by their current Pi
 * session id; an engine can be re-keyed when Pi swaps sessions inside it
 * (`/new`, fork, rewind).
 */
export interface SessionEngine {
  getState(): { sessionId?: string; status: "booting" | "idle" | "running" | "error" };
  dispose(): Promise<void> | void;
}

export class SessionRuntime<E extends SessionEngine = SessionEngine> {
  private readonly engines = new Map<string, E>();
  private readonly attention = new Map<string, "done" | "error">();
  private active?: E;

  get current(): E | undefined {
    return this.active;
  }

  get(id: string | undefined): E | undefined {
    return id ? this.engines.get(id) : undefined;
  }

  list(): E[] {
    return [...new Set(this.engines.values())];
  }

  isActive(engine: E): boolean {
    return engine === this.active;
  }

  activate(engine: E): void {
    this.active = engine;
    this.reindex(engine);
  }

  /** Keeps the id index in sync after Pi replaces the session inside an engine. */
  reindex(engine: E): string | undefined {
    const id = engine.getState().sessionId;
    for (const [key, value] of this.engines) {
      if (value === engine && key !== id) {
        this.engines.delete(key);
        this.attention.delete(key);
      }
    }
    if (id) this.engines.set(id, engine);
    if (this.active === engine && id) this.attention.delete(id);
    return id;
  }

  runningIds(): Set<string> {
    const ids = new Set<string>();
    for (const engine of this.list()) {
      const state = engine.getState();
      if (state.status === "running" && state.sessionId) ids.add(state.sessionId);
    }
    return ids;
  }

  /** Marks a turn that finished while its conversation was in the background. */
  markAttention(id: string | undefined, kind: "done" | "error"): void {
    if (id) this.attention.set(id, kind);
  }

  attentionFor(id: string | undefined): "done" | "error" | undefined {
    return id ? this.attention.get(id) : undefined;
  }

  attentionCount(): number {
    return this.attention.size;
  }

  clearAttention(id: string | undefined): void {
    if (id) this.attention.delete(id);
  }

  detach(engine: E): void {
    for (const [key, value] of this.engines) {
      if (value === engine) this.engines.delete(key);
    }
    if (this.active === engine) this.active = undefined;
  }
}
