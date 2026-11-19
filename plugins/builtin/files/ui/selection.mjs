/**
 * Builds the prompt fragment for a code selection. The path is relative to the
 * workspace so the model can resolve it without leaking absolute paths.
 */
export function formatSelectionSnippet({ path, language, text }) {
  const body = String(text ?? "").replace(/\n+$/, "");
  if (!body.trim()) return "";
  const fence = language && language !== "text" ? String(language) : "";
  return `\`${path}\`\n\n\`\`\`${fence}\n${body}\n\`\`\``;
}

/**
 * Diffs renders file contents into a shadow root, so `root.contains(node)`
 * fails for selection nodes inside it. Walk to the host instead.
 */
export function selectionInside(root, range) {
  if (!range) return false;
  const node = range.commonAncestorContainer;
  const element = node?.nodeType === 3 ? node.parentElement : node;
  if (!(element instanceof Element)) return false;
  if (root.contains(element)) return true;
  const scope = element.getRootNode();
  return scope instanceof ShadowRoot && root.contains(scope.host);
}

/**
 * Diffs keeps its editable text inside a shadow root. Chrome retargets
 * `document.getSelection()` to a collapsed range at the host, so a real mouse
 * drag can only be read back through `shadowRoot.getSelection()`.
 */
export function shadowSelection(host) {
  const shadow = host?.shadowRoot;
  if (!shadow || typeof shadow.getSelection !== "function" || !shadow.activeElement) return null;
  const selection = shadow.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  return { selection, range: selection.getRangeAt(0) };
}

/**
 * True when the selection sits in code or rendered markdown, not in the tab
 * strip or the preview header.
 */
export function selectionInCode(root, range) {
  if (!selectionInside(root, range)) return false;
  const node = range.commonAncestorContainer;
  const element = node?.nodeType === 3 ? node.parentElement : node;
  if (!(element instanceof Element)) return false;
  if (element.closest(".f-code, .f-md, .f-editor")) return true;
  const scope = element.getRootNode();
  return scope instanceof ShadowRoot && Boolean(scope.host.closest?.(".f-code, .f-md, .f-editor"));
}

/** One-based line range for the selection, when the line rows expose it. */
export function selectionLines(range) {
  const lineOf = (node) => {
    const element = node?.nodeType === 3 ? node.parentElement : node;
    if (!(element instanceof Element)) return undefined;
    const row = element.closest?.("[data-line]");
    const raw = row?.getAttribute("data-line");
    if (raw === null || raw === undefined) return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
  };
  const start = lineOf(range?.startContainer);
  let end = lineOf(range?.endContainer);
  if (start === undefined || end === undefined) return undefined;
  // A caret sitting before the first character of a line still reports that
  // line; the selection really ends on the previous one.
  if (range.endOffset === 0 && end > start) end -= 1;
  return start === end ? `${start}` : `${start}-${end}`;
}
