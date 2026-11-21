import { FileDiff, parseDiffFromFile } from "@pierre/diffs";
import { ensureSyntaxTheme, SYNTAX_THEME } from "../../shared/syntax.mjs";

function appearance() {
  return document.documentElement.dataset.appearance === "light" ? "light" : "dark";
}

/**
 * Renders one file diff with @pierre/diffs. Colors come from `--diffs-*`
 * variables declared on `.wander-diff-host`, so the surface follows the active
 * workbench theme without re-registering a theme per switch.
 */
export function mountDiff(host, diff, options = {}) {
  ensureSyntaxTheme();
  host.classList.add("wander-diff-host");
  if (diff.binary || diff.truncated || (!diff.after && !diff.before)) {
    const note = document.createElement("div");
    note.className = "dc-note";
    note.textContent = diff.binary
      ? "Binary file. Capture a diff in a text format to review it here."
      : "This file is too large to diff inline.";
    host.append(note);
    return () => host.replaceChildren();
  }

  const view = new FileDiff({
    theme: SYNTAX_THEME,
    themeType: appearance(),
    diffStyle: "unified",
    disableFileHeader: true,
    overflow: "wrap",
    hunkSeparators: "line-info",
    preferredHighlighter: "highlights",
    enableLineSelection: typeof options.onSelect === "function",
    onLineSelectionEnd: (range) => options.onSelect?.(range),
    renderAnnotation: (annotation) => {
      const element = document.createElement("div");
      element.className = "cr-annotation";
      element.textContent = annotation.metadata?.text ?? "";
      return element;
    },
  });
  const fileDiff = parseDiffFromFile(
    { name: diff.relativePath, contents: diff.before ?? "" },
    { name: diff.relativePath, contents: diff.after ?? "" },
  );
  // The base stylesheet lives on the `diffs-container` custom element, so the
  // container has to be that element rather than the plain wrapper.
  const container = document.createElement("diffs-container");
  host.append(container);
  view.render({
    fileContainer: container,
    fileDiff,
    lineAnnotations: Array.isArray(options.annotations) ? options.annotations : [],
  });

  const dispose = () => {
    view.cleanUp();
    host.replaceChildren();
  };
  dispose.update = (annotations) => {
    view.render({
      fileContainer: container,
      fileDiff,
      lineAnnotations: Array.isArray(annotations) ? annotations : [],
    });
  };
  dispose.select = (range) => view.setSelectedLines(range ?? null);
  return dispose;
}
