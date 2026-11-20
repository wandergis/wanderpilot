import { createHtmlRenderer } from "@pierre/words/html";
import { createMermaidPlugin } from "@pierre/words/mermaid";
import { render as renderDiagram } from "pele";

/**
 * Pele estimates glyph widths by default, which squeezes rotated CJK labels.
 * Measure with the same UI font the preview uses; node tests have no DOM and
 * fall back to the estimator.
 */
function createMeasurer() {
  if (typeof document === "undefined") return undefined;
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return undefined;
  return {
    width(text, size, style) {
      const mono = (style & 4) !== 0;
      const weight = (style & 1) !== 0 ? 600 : 400;
      const italic = (style & 2) !== 0 ? "italic " : "";
      const family = mono ? '"IBM Plex Mono", monospace' : '"IBM Plex Sans", sans-serif';
      context.font = `${italic}${weight} ${size}px ${family}`;
      return context.measureText(text).width;
    },
  };
}

// Diagram labels use the same size and family as preview body copy, so a
// Mermaid card never looks like a different document pasted into the file.
const mermaid = createMermaidPlugin({ render: renderDiagram }, {
  measurer: createMeasurer(),
  // Same size as chat diagrams, so a previewed README matches its message.
  fontSize: 13,
  fontFamily: '"IBM Plex Sans", sans-serif',
  fontFamilyMono: '"IBM Plex Mono", monospace',
});

/**
 * The file preview renders through the same Words pipeline as chat, so math,
 * Mermaid and CJK emphasis behave identically. Code highlighting stays with
 * the files panel's own highlighter, which reuses the diff-card theme.
 */
const renderer = createHtmlRenderer({
  cjk: true,
  controls: false,
  lineNumbers: false,
  math: true,
  plugins: { mermaid },
});

const isExternal = (url) => /^(https?:|mailto:)/i.test(url);
const isRemoteImage = (url) => /^(https?:|data:image\/)/i.test(url);

/**
 * Relative images are hydrated from the file service, so the preview keeps
 * them in `data-src` instead of letting the renderer request a bogus URL.
 */
function deferImages(html) {
  return html.replace(/<img\b[^>]*>/gi, (tag) => {
    const match = /\bsrc="([^"]*)"/i.exec(tag);
    if (!match || !match[1] || isRemoteImage(match[1])) return tag;
    return tag.replace(/\bsrc="[^"]*"/i, `data-src="${match[1]}"`);
  });
}

/** External links open outside the workbench; internal links stay in-panel. */
function markExternalLinks(html) {
  return html.replace(/<a\b([^>]*)>/gi, (tag, attrs) => {
    const match = /\bhref="([^"]*)"/i.exec(attrs);
    if (!match || !isExternal(match[1])) return tag;
    return `<a${attrs} target="_blank" rel="noreferrer">`;
  });
}

/** Renders one Markdown document to sanitized HTML. */
export function renderMarkdown(content) {
  const html = renderer.render(String(content ?? ""), false, false).html;
  return markExternalLinks(deferImages(html));
}

// Re-exported so existing imports from this module keep working; the predicate
// itself lives in `file-kind.mjs` where the DOM-free tab state can use it.
export { isMarkdownFile } from "./file-kind.mjs";
