import { describe, expect, it, vi } from "vitest";
import { createDshPrimitives, implementedDshPrimitives } from "./dsh-primitives";

describe("dsh primitives shim", () => {
  it("implements MarkdownText, the one primitive the market uses", () => {
    const primitives = createDshPrimitives();
    expect(typeof primitives.MarkdownText).toBe("function");
    expect(implementedDshPrimitives()).toContain("MarkdownText");
  });

  it("strips inline markers instead of emitting HTML", () => {
    // The plugin's text must never become markup: it is rendered by React from
    // a plain string, not injected.
    const primitives = createDshPrimitives();
    const MarkdownText = primitives.MarkdownText as (input: { text: string }) => {
      props: { children: string };
    };
    const out = MarkdownText({ text: "**粗** 和 `code`" });
    expect(out.props.children).toBe("粗 和 code");
  });

  it("returns an extendable class for an unknown primitive", () => {
    // dsh-plan-note does `class X extends Dialog`; an arrow function has no
    // prototype and throws "Class extends value undefined".
    const primitives = createDshPrimitives();
    const Dialog = primitives.Dialog as new () => object;
    expect(() => {
      class Mine extends Dialog {}
      return Mine;
    }).not.toThrow();
  });

  it("records which names it had to fake", () => {
    const seen: string[] = [];
    const primitives = createDshPrimitives((name) => seen.push(name));
    void primitives.SomeWidget;
    expect(seen).toContain("SomeWidget");
  });

  it("gives the same placeholder back twice", () => {
    // Identity has to be stable or a plugin comparing two requires sees a change.
    const primitives = createDshPrimitives();
    expect(primitives.Button).toBe(primitives.Button);
  });

  it("answers interop helpers without recording them as missing", () => {
    const record = vi.fn();
    const primitives = createDshPrimitives(record);
    expect(primitives.__esModule).toBe(true);
    expect(primitives.default).toBeDefined();
    expect(primitives.then).toBeUndefined();
    expect(record).not.toHaveBeenCalled();
  });
});
