/**
 * Which keystrokes may abort a running turn.
 *
 * Kept as a pure function and out of App.tsx so every branch can be tested: the
 * thing that went wrong before was not a wrong key, it was a guard that only
 * looked at two of the five conditions.
 */

/** What the caller knows about the moment the key was pressed. */
export interface AbortKeyContext {
  /** False while idle — the handler is not installed then either. */
  running: boolean;
  /** Any modal page or overlay is open. */
  overlayOpen: boolean;
  /** A plugin panel is open in the inspector. */
  pluginPanelOpen: boolean;
  /** The find bar is open. */
  findOpen: boolean;
  /** Focus is in an input, textarea, select or contenteditable. */
  editableTarget: boolean;
  /** An earlier listener already handled this key. */
  defaultPrevented: boolean;
  /** An IME is composing — Enter and Escape belong to the IME. */
  composing: boolean;
  /** Length of the current text selection. */
  selectionLength: number;
}

/** The subset of KeyboardEvent this decision needs. */
export interface AbortKeyPress {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * True when this keypress should abort the turn.
 *
 * Escape is deliberately absent. Every panel in this app uses Escape for
 * close/cancel — seven of them without calling preventDefault — so binding it to
 * abort meant dismissing a panel also killed the running turn, silently.
 *
 * What is bound instead:
 *
 *   mod+.    the platform's own stop gesture (Cmd+. on macOS, Ctrl+. elsewhere)
 *   ctrl+c   terminal habit, but only where it cannot mean copy: no selection,
 *            and never Cmd+C, which is copy on macOS and must stay untouched
 */
export function shouldAbortTurn(keys: AbortKeyPress, context: AbortKeyContext): boolean {
  if (!context.running) return false;
  if (context.defaultPrevented || context.composing) return false;
  if (context.overlayOpen || context.pluginPanelOpen || context.findOpen) return false;
  if (context.editableTarget) return false;

  const bare = !keys.shiftKey && !keys.altKey;
  if (!bare) return false;

  if ((keys.metaKey || keys.ctrlKey) && keys.key === ".") return true;

  // A plain Control press. `metaKey` must be false: on macOS Cmd+C is copy, and
  // treating it as abort would break the most-used shortcut in the app.
  return (
    !keys.metaKey && keys.ctrlKey && keys.key.toLowerCase() === "c" && context.selectionLength === 0
  );
}
