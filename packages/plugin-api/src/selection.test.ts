// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error - the runtime half is plain ESM with no separate declaration,
// same arrangement as icons.mjs / icons.ts in this package.
import { selectPanelContent } from "./selection.mjs";

/**
 * The bug: Cmd+A in a panel selected the whole app.
 *
 * Panels are containers of DOM, not focusable widgets — clicking rendered content
 * leaves focus on <body>, so the shortcut fell through to the document default and
 * took the sidebar, the header and the chat with it.
 */

let root: HTMLElement;
let dispose: (() => void) | undefined;

function press(init: Partial<KeyboardEventInit> = {}) {
  const event = new KeyboardEvent("keydown", {
    key: "a",
    metaKey: true,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  document.body.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  document.body.innerHTML = "";
  root = document.createElement("div");
  root.innerHTML = `<div class="content">first paragraph</div><input id="field" />`;
  document.body.appendChild(root);
  // jsdom does not lay out, so a real panel's non-zero box has to be faked.
  root.getBoundingClientRect = () =>
    ({ width: 300, height: 200, top: 0, left: 0, right: 300, bottom: 200, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

describe("selectPanelContent", () => {
  it("selects the panel's content when nothing is focused", () => {
    // Focus on <body> is what a click on rendered content leaves behind.
    dispose = selectPanelContent(root, [".content"]);
    const event = press();

    expect(event.defaultPrevented).toBe(true);
    expect(document.getSelection()?.toString()).toBe("first paragraph");
  });

  it("leaves a real text field alone", () => {
    dispose = selectPanelContent(root, [".content"]);
    const field = document.getElementById("field") as HTMLInputElement;
    field.focus();
    const event = press();

    expect(event.defaultPrevented).toBe(false);
  });

  it("does nothing when the panel is off screen", () => {
    root.getBoundingClientRect = () =>
      ({ width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    dispose = selectPanelContent(root, [".content"]);

    expect(press().defaultPrevented).toBe(false);
  });

  it("does nothing when another surface has focus", () => {
    dispose = selectPanelContent(root, [".content"]);
    const outside = document.createElement("textarea");
    document.body.appendChild(outside);
    outside.focus();

    expect(press().defaultPrevented).toBe(false);
  });

  it("uses the first selector that matches", () => {
    root.innerHTML = `<div class="second">second</div>`;
    dispose = selectPanelContent(root, [".first", ".second"]);

    press();
    expect(document.getSelection()?.toString()).toBe("second");
  });

  it("does nothing when no listed selector is present", () => {
    root.innerHTML = `<div class="other">x</div>`;
    dispose = selectPanelContent(root, [".content"]);

    expect(press().defaultPrevented).toBe(false);
  });

  it("ignores a bare Ctrl+A with Shift or Alt held", () => {
    dispose = selectPanelContent(root, [".content"]);

    expect(press({ shiftKey: true }).defaultPrevented).toBe(false);
    expect(press({ altKey: true }).defaultPrevented).toBe(false);
  });

  it("stops handling after dispose", () => {
    const stop = selectPanelContent(root, [".content"]);
    stop();

    expect(press().defaultPrevented).toBe(false);
  });
});