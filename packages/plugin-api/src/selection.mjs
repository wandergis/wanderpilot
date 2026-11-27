/**
 * Select-all that means "select this panel's content", not "select the whole app".
 *
 * Panels are containers of DOM, not focusable widgets. A reader clicks the
 * rendered Markdown, focus stays on `<body>`, and `Cmd+A` falls through to the
 * document default — which selects the sidebar, the header and the chat behind the
 * panel. That is what shipped: selecting all in the file preview grabbed the whole
 * window.
 *
 * The fix is not per panel. Any plugin showing text a user might want to copy has
 * the same hole, so the behaviour lives here and a panel opts in with one call:
 *
 *     import { selectPanelContent } from "@wanderpilot/plugin-api/selection";
 *     const stop = selectPanelContent(root, [".f-md", ".f-editor diffs-container", ".f-code"]);
 *     // ...later, in the cleanup function:
 *     stop();
 *
 * Scope rules, in order:
 *   - a real text field keeps its own behaviour (the browser selects inside it)
 *   - the panel must be on screen
 *   - the panel must be the surface in use: focus inside it, pointer over it, or
 *     nothing focused at all (the click-on-rendered-content case)
 */

/** Elements that own `Cmd+A` themselves. */
const FIELD = "input, textarea, select, [contenteditable='true']";

/**
 * Makes `Cmd/Ctrl+A` select the first matching element inside `root`.
 *
 * @param root      the panel's mount point
 * @param selectors candidates in priority order; the first one found in the DOM wins
 * @returns a disposer that removes the listener
 */
export function selectPanelContent(root, selectors) {
  const onKeyDown = (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
    if (event.key.toLowerCase() !== "a") return;
    if (event.defaultPrevented) return;

    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest(FIELD)) return;
    if (!root.isConnected) return;
    const box = root.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;

    const focusHere = root.contains(active) && active !== root;
    const idle = !active || active === document.body || active === root;
    if (!focusHere && !root.matches(":hover") && !idle) return;

    let target;
    for (const selector of selectors) {
      target = root.querySelector(selector);
      if (target) break;
    }
    if (!target) return;

    event.preventDefault();
    event.stopPropagation();
    const range = document.createRange();
    range.selectNodeContents(target);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  };

  // On the document, not on `root`. With no focusable element inside the panel the
  // keydown target is `<body>`, so a listener attached to the panel never fires —
  // that is why the first attempt at this did nothing.
  document.addEventListener("keydown", onKeyDown, true);
  return () => document.removeEventListener("keydown", onKeyDown, true);
}