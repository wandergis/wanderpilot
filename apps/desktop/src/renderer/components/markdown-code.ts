import { createHighlightsPlugin } from "@pierre/words/highlights";
import { createMermaidPlugin } from "@pierre/words/mermaid";
import type { Theme } from "@pierre/highlights";
import { render as renderMermaid } from "pele";
import type { TextMeasurer } from "pele";

/**
 * Token colors resolve through `--wb-hl-*`, which `styles.css` maps onto the
 * workbench theme tokens. That keeps chat code identical to the diff cards and
 * lets every appearance (light, GitHub, custom) tint syntax without a rebuild.
 */
export const CODE_THEME: Theme = {
  name: "workbench",
  appearance: "dark",
  style: {
    foreground: "fg",
    background: "bg",
    syntax: {
      comment: { color: "comment", font_style: "italic" },
      "comment.doc": { color: "comment", font_style: "italic" },
      string: { color: "string" },
      "string.escape": { color: "constant" },
      "string.regex": { color: "string" },
      "string.special": { color: "string" },
      "string.special.symbol": { color: "constant" },
      number: { color: "constant" },
      boolean: { color: "constant" },
      constant: { color: "constant" },
      "constant.builtin": { color: "constant" },
      keyword: { color: "keyword" },
      "keyword.control": { color: "keyword" },
      "keyword.declaration": { color: "keyword" },
      "keyword.import": { color: "keyword" },
      "keyword.operator": { color: "keyword" },
      "keyword.jsdoc": { color: "comment" },
      function: { color: "function" },
      "function.method": { color: "function" },
      "function.definition": { color: "function" },
      constructor: { color: "function" },
      type: { color: "type" },
      "type.builtin": { color: "type" },
      "type.class": { color: "type" },
      "variable.parameter": { color: "parameter" },
      "variable.special": { color: "parameter" },
      attribute: { color: "constant" },
      "attribute.jsx": { color: "constant" },
      title: { color: "fg", font_weight: 600 },
      tag: { color: "keyword" },
      "tag.jsx": { color: "keyword" },
      "tag.component.jsx": { color: "keyword" },
      "tag.doctype": { color: "comment" },
      punctuation: { color: "punctuation" },
      "punctuation.bracket": { color: "punctuation" },
      "punctuation.delimiter": { color: "punctuation" },
      "punctuation.special": { color: "punctuation" },
      "punctuation.list_marker": { color: "punctuation" },
      operator: { color: "punctuation" },
      label: { color: "punctuation" },
      preproc: { color: "keyword" },
      selector: { color: "keyword" },
      "selector.class": { color: "function" },
      "selector.id": { color: "function" },
      "selector.pseudo": { color: "parameter" },
      link_text: { color: "fg" },
      link_uri: { color: "link" },
      "diff.plus": { color: "inserted" },
      "diff.minus": { color: "deleted" },
    },
  },
  cssVariables: { prefix: "--wb-hl-" },
};

/** One highlighter plugin shared by every message renderer. */
export const CODE_PLUGIN = createHighlightsPlugin({ theme: CODE_THEME });

/**
 * Pele estimates glyph widths by default, which squeezes rotated CJK axis
 * labels. A canvas measurer uses the real UI font; without a DOM (unit tests)
 * it returns undefined and Pele falls back to its estimator.
 */
function createMeasurer(): TextMeasurer | undefined {
  if (typeof document === "undefined") return undefined;
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return undefined;
  return {
    width(text: string, size: number, style: number) {
      const mono = (style & 4) !== 0;
      const weight = (style & 1) !== 0 ? 600 : 400;
      const italic = (style & 2) !== 0 ? "italic " : "";
      const family = mono ? '"IBM Plex Mono", monospace' : '"IBM Plex Sans", sans-serif';
      context.font = `${italic}${weight} ${size}px ${family}`;
      return context.measureText(text).width;
    },
  };
}

/**
 * Pele renders Mermaid synchronously, which is what the Words plugin contract
 * needs. Its SVG reads `--pele-*`, so the diagram follows the workbench theme
 * instead of shipping a fixed light palette.
 */
export const MERMAID_PLUGIN = createMermaidPlugin({ render: renderMermaid }, {
  measurer: createMeasurer(),
  fontSize: 13,
  fontFamily: '"IBM Plex Sans", sans-serif',
  fontFamilyMono: '"IBM Plex Mono", monospace',
});

export const MARKDOWN_OPTIONS = {
  controls: false,
  lineNumbers: false,
  cjk: true,
  math: true,
  plugins: { code: CODE_PLUGIN, mermaid: MERMAID_PLUGIN },
};
