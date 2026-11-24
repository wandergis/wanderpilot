/**
 * A stand-in for `@deepseek-ai/dsh-client-ui-primitives`.
 *
 * Why not just bundle the real package? It is 464 KB of React components styled
 * entirely through `--dsw-*` tokens and dsh's layout assumptions. Shipping it
 * would mean carrying a second design system inside the workbench and letting a
 * third party own the look of our chrome — the one thing the plugin architecture
 * deliberately keeps control of.
 *
 * So this resolves the import and implements the surface plugins actually touch.
 * The list is short because the list is measured, not guessed: across the
 * community packages probed for this, the only primitive in use was
 * `MarkdownText`.
 *
 * Unknown members return an inert component rather than throwing. A plugin
 * rendering `<Pill>ok</Pill>` with a placeholder looks wrong; a plugin crashing
 * during `apply` never appears at all, which is worse and harder to diagnose.
 */

import type { ReactNode } from "react";

/** The primitive name a plugin asked for that we had to fake. */
export interface DshPrimitiveFallback {
  name: string;
}

/**
 * Renders plain markdown-ish text without pulling a parser in.
 *
 * Intentionally minimal: `MarkdownText` is used for short annotations and notes
 * in the plugins seen so far, not for rendering whole documents. Inline code and
 * bold cover what those notes contain.
 */
function MarkdownText(input: { children?: ReactNode; text?: string; className?: string }) {
  const raw = typeof input.text === "string" ? input.text : String(input.children ?? "");
  // Return a plain string with the markers stripped: this is rendered by React,
  // and building HTML here would mean trusting the plugin's text as markup.
  const plain = raw
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/^#+\s*/gm, "");
  return { type: "span", props: { className: input.className, children: plain } };
}

const IMPLEMENTED: Record<string, unknown> = {
  MarkdownText,
};

/**
 * Builds the module object a dsh plugin gets when it requires the primitives.
 *
 * `record` collects the names that were requested but not implemented, so the
 * compatibility report can say which primitive is missing instead of the vague
 * "some UI parts are placeholders".
 */
export function createDshPrimitives(record?: (name: string) => void): Record<string, unknown> {
  return new Proxy(IMPLEMENTED, {
    get(target, key) {
      if (typeof key === "symbol") return undefined;
      const name = String(key);
      if (name in target) return target[name];
      // `__esModule` and `default` are asked for by interop wrappers, not by
      // plugins; answering them with a stub component breaks destructuring.
      if (name === "__esModule") return true;
      if (name === "default") return target;
      if (name === "then") return undefined;
      record?.(name);
      // Has to satisfy two callers at once, which rules out both obvious forms:
      //
      //   class X extends Dialog   needs a prototype to extend
      //   <Dialog />               React calls it as a plain function, and a
      //                            class throws "cannot be invoked without new"
      //
      // A function with a prototype does both: React invokes it and gets null,
      // and `extends` finds something to chain from.
      function DshPrimitivePlaceholder(this: Record<string, unknown>) {
        return null;
      }
      DshPrimitivePlaceholder.prototype = Object.create(null);
      // Built once per name, so repeated `require`s see the same identity.
      const placeholder = DshPrimitivePlaceholder as unknown as {
        new (props?: Record<string, unknown>): { render: () => null };
      };
      target[name] = placeholder;
      return placeholder;
    },
  });
}

/** Names this shim actually implements, for the report. */
export function implementedDshPrimitives(): string[] {
  return Object.keys(IMPLEMENTED);
}