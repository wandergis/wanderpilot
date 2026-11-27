import { describe, expect, it } from "vitest";
import { shouldAbortTurn, type AbortKeyContext, type AbortKeyPress } from "./abort-keys";

/** Nothing in the way: running, idle UI, no selection, no modifiers pressed yet. */
const clear: AbortKeyContext = {
  running: true,
  overlayOpen: false,
  pluginPanelOpen: false,
  findOpen: false,
  editableTarget: false,
  defaultPrevented: false,
  composing: false,
  selectionLength: 0,
};

const key = (press: Partial<AbortKeyPress> & { key: string }): AbortKeyPress => ({
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...press,
});

describe("shouldAbortTurn — the shortcuts", () => {
  it("aborts on mod+. (Cmd+. on macOS, Ctrl+. elsewhere)", () => {
    expect(shouldAbortTurn(key({ key: ".", metaKey: true }), clear)).toBe(true);
    expect(shouldAbortTurn(key({ key: ".", ctrlKey: true }), clear)).toBe(true);
  });

  it("aborts on Ctrl+C when nothing is selected", () => {
    expect(shouldAbortTurn(key({ key: "c", ctrlKey: true }), clear)).toBe(true);
  });

  it("does not abort on Cmd+C — that is copy", () => {
    expect(shouldAbortTurn(key({ key: "c", metaKey: true }), clear)).toBe(false);
  });

  it("does not abort on Ctrl+C when text is selected", () => {
    expect(shouldAbortTurn(key({ key: "c", ctrlKey: true }), { ...clear, selectionLength: 12 })).toBe(
      false,
    );
  });

  it("ignores the modifiers it was not asked for", () => {
    expect(shouldAbortTurn(key({ key: ".", metaKey: true, shiftKey: true }), clear)).toBe(false);
    expect(shouldAbortTurn(key({ key: ".", ctrlKey: true, altKey: true }), clear)).toBe(false);
    expect(shouldAbortTurn(key({ key: "c", ctrlKey: true, shiftKey: true }), clear)).toBe(false);
  });
});

describe("shouldAbortTurn — Escape", () => {
  it("never aborts, with or without a selection", () => {
    // The bug: Escape aborted whenever nothing had called preventDefault, so
    // dismissing a panel that does not (git, memory, palette, processes,
    // quick-open, search) killed the running turn too.
    expect(shouldAbortTurn(key({ key: "Escape" }), clear)).toBe(false);
    expect(shouldAbortTurn(key({ key: "Escape" }), { ...clear, selectionLength: 40 })).toBe(false);
  });
});

describe("shouldAbortTurn — the guards", () => {
  const dot = key({ key: ".", metaKey: true });

  it("does nothing while idle", () => {
    expect(shouldAbortTurn(dot, { ...clear, running: false })).toBe(false);
  });

  it("does nothing when an overlay is open", () => {
    expect(shouldAbortTurn(dot, { ...clear, overlayOpen: true })).toBe(false);
  });

  it("does nothing when a plugin panel is open", () => {
    // This is the case that bit: a panel dismisses on Escape without preventing
    // default, and the turn died with it.
    expect(shouldAbortTurn(dot, { ...clear, pluginPanelOpen: true })).toBe(false);
  });

  it("does nothing while the find bar is open", () => {
    expect(shouldAbortTurn(dot, { ...clear, findOpen: true })).toBe(false);
  });

  it("does nothing while typing in the composer", () => {
    expect(shouldAbortTurn(dot, { ...clear, editableTarget: true })).toBe(false);
    expect(
      shouldAbortTurn(key({ key: "c", ctrlKey: true }), { ...clear, editableTarget: true }),
    ).toBe(false);
  });

  it("does nothing when another handler already took the key", () => {
    expect(shouldAbortTurn(dot, { ...clear, defaultPrevented: true })).toBe(false);
  });

  it("does nothing while an IME is composing", () => {
    expect(shouldAbortTurn(dot, { ...clear, composing: true })).toBe(false);
  });
});