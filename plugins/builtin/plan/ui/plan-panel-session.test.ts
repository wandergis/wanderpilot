import { describe, expect, it } from "vitest";
// @ts-expect-error plugin UI ships as plain ESM, outside the workspace tsconfig
import { gateSnapshot, mount } from "./plan-panel.mjs";

/**
 * Drives the real panel with a fake event bus.
 *
 * The bug was an ordering problem, not a rendering one, so a test that only
 * calls `paint` would miss it. This mounts the panel and replays the two event
 * streams in the order they actually arrive.
 */
function harness() {
  const listeners = { chat: [], session: [] };
  const root = {
    children: [],
    append(child) { this.children.push(child); },
    replaceChildren() { this.children.length = 0; },
  };
  const makeNode = () => ({
    className: "",
    dataset: {},
    style: {},
    children: [],
    textContent: "",
    innerHTML: "",
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren() { this.children.length = 0; },
    setAttribute() {},
    addEventListener() {},
  });
  globalThis.document = { createElement: makeNode };

  const api = {
    i18n: { scope: () => (key) => key, onChange: () => () => {} },
    events: {
      on: (name, handler) => {
        listeners[name]?.push(handler);
        return () => {};
      },
    },
    format: { time: () => "" },
  };
  const dispose = mount(root, api);

  const todoSnapshot = (sessionId) => ({
    sessionId,
    items: [
      {
        kind: "tool",
        name: "todo",
        timestamp: "2026-11-23T00:00:00Z",
        args: {
          tasks: [
            { subject: "first", status: "completed" },
            { subject: "second", status: "in_progress" },
          ],
        },
      },
    ],
  });
  const emptySnapshot = (sessionId) => ({ sessionId, items: [] });

  return {
    send: (name, payload) => listeners[name].forEach((fn) => fn(payload)),
    sessionEvent: (id) => [{ id, active: true }],
    todoSnapshot,
    emptySnapshot,
    dispose,
    /** The rendered plan text, flattened. */
    text() {
      const out = [];
      const walk = (node) => {
        if (typeof node === "string") return out.push(node);
        out.push(node.textContent ?? "");
        (node.children ?? []).forEach(walk);
      };
      root.children.forEach(walk);
      return out.join(" ");
    },
  };
}

describe("plan panel across sessions", () => {
  it("shows a plan and then clears it when the session switches", () => {
    const h = harness();
    h.send("chat", h.todoSnapshot("s1"));
    expect(h.text()).toContain("first");

    // Switch to a session that has no plan. The old plan must not survive.
    h.send("session", h.sessionEvent("s2"));
    expect(h.text()).not.toContain("first");
    h.dispose();
  });

  it("adopts a snapshot from a new session even if the switch event was missed", () => {
    // Event ordering is not guaranteed; a chat snapshot naming a different
    // session is itself proof that the session changed.
    const h = harness();
    h.send("chat", h.todoSnapshot("s1"));
    expect(h.text()).toContain("first");

    h.send("chat", h.emptySnapshot("s2"));
    expect(h.text()).not.toContain("first");
    h.dispose();
  });

  it("keeps the plan when the same session streams again", () => {
    const h = harness();
    h.send("chat", h.todoSnapshot("s1"));
    h.send("chat", h.todoSnapshot("s1"));
    expect(h.text()).toContain("first");
    h.dispose();
  });
});

describe("gateSnapshot ordering", () => {
  it("reports a reset only for a genuine session change", () => {
    expect(gateSnapshot({ sessionId: "s1" }, "s1").reset).toBe(false);
    expect(gateSnapshot({ sessionId: "s1" }, "s2").reset).toBe(true);
  });
});
