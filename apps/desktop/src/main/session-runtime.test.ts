import { describe, expect, it, vi } from "vitest";
import { SessionRuntime } from "./session-runtime";

function fakeEngine(id: string, status: "idle" | "running" = "idle") {
  const state: { sessionId?: string; status: "booting" | "idle" | "running" | "error" } = {
    sessionId: id,
    status,
  };
  return {
    state,
    getState: () => state,
    dispose: vi.fn(async () => undefined),
  };
}

describe("session runtime", () => {
  it("keeps a background engine registered and streaming when another is activated", () => {
    const runtime = new SessionRuntime<ReturnType<typeof fakeEngine>>();
    const first = fakeEngine("a", "running");
    const second = fakeEngine("b");
    runtime.activate(first);
    runtime.activate(second);

    expect(runtime.current).toBe(second);
    expect(runtime.list()).toHaveLength(2);
    expect(first.getState().status).toBe("running");
    expect(runtime.runningIds()).toEqual(new Set(["a"]));
    expect(first.dispose).not.toHaveBeenCalled();
  });

  it("re-indexes an engine whose Pi session was replaced", () => {
    const runtime = new SessionRuntime<ReturnType<typeof fakeEngine>>();
    const engine = fakeEngine("a");
    runtime.activate(engine);

    engine.state.sessionId = "c";
    runtime.reindex(engine);

    expect(runtime.get("a")).toBeUndefined();
    expect(runtime.get("c")).toBe(engine);
    expect(runtime.list()).toEqual([engine]);
  });

  it("detaches a disposed engine without touching the active one", () => {
    const runtime = new SessionRuntime<ReturnType<typeof fakeEngine>>();
    const first = fakeEngine("a");
    const second = fakeEngine("b");
    runtime.activate(first);
    runtime.activate(second);

    runtime.detach(first);

    expect(runtime.get("a")).toBeUndefined();
    expect(runtime.current).toBe(second);
    expect(runtime.runningIds().size).toBe(0);
  });

  it("keeps attention for background turns until that session is opened", () => {
    const runtime = new SessionRuntime<ReturnType<typeof fakeEngine>>();
    const first = fakeEngine("a");
    const second = fakeEngine("b");
    runtime.activate(first);
    runtime.activate(second);

    runtime.markAttention("a", "done");
    expect(runtime.attentionFor("a")).toBe("done");

    first.state.sessionId = "c";
    runtime.reindex(first);
    expect(runtime.attentionFor("a")).toBeUndefined();
    expect(runtime.attentionFor("c")).toBeUndefined();

    runtime.markAttention("c", "error");
    expect(runtime.attentionFor("c")).toBe("error");
    expect(runtime.attentionCount()).toBe(1);
    runtime.activate(first);
    expect(runtime.attentionFor("c")).toBeUndefined();
    expect(runtime.attentionCount()).toBe(0);
  });
});
