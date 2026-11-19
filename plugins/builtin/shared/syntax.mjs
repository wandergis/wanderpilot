import {
  getSharedHighlighter,
  registerCustomCSSVariableTheme,
  registerCustomTheme,
} from "@pierre/diffs";

/**
 * One syntax palette for every code surface in the workbench. The diff cards
 * publish these values inside their shadow root; the file preview declares the
 * same custom properties on its scroll container so both look identical.
 */
export const SYNTAX_THEME = "workbench";

export const SYNTAX_VARIABLES = {
  foreground: "var(--color-text)",
  background: "var(--color-code-bg)",
  selection: "var(--color-selection)",
  "token-comment": "#8a8177",
  "token-string": "#a8bd8c",
  "token-string-expression": "#a8bd8c",
  "token-constant": "#d3a271",
  "token-keyword": "#dd8a5c",
  "token-parameter": "#c8b18f",
  "token-function": "#e2b183",
  "token-punctuation": "#a49b8c",
  "token-link": "#7fa3c0",
  "token-inserted": "#7fa463",
  "token-deleted": "#c9705f",
};

/**
 * Mirrors the palette of the previous CSS-variable theme. Highlights only
 * accepts hex colors outside the palette mode, so every entry stays a palette
 * key that the theme turns into `var(--diffs-<key>)`.
 */
const SYNTAX_TOKENS = {
  comment: "token-comment",
  string: "token-string-expression",
  "string.escape": "token-constant",
  "text.literal": "token-string",
  keyword: "token-keyword",
  operator: "token-keyword",
  preproc: "token-keyword",
  boolean: "token-constant",
  number: "token-constant",
  constant: "token-constant",
  property: "token-constant",
  "property.json_key": "token-keyword",
  "variable.special": "token-constant",
  "variable.parameter": "token-parameter",
  function: "token-function",
  constructor: "token-function",
  type: "token-function",
  attribute: "token-function",
  tag: "token-string-expression",
  punctuation: "token-punctuation",
  link_text: "token-link",
  link_uri: "token-link",
  "diff.plus": "token-inserted",
  "diff.minus": "token-deleted",
  emphasis: { font_style: "italic" },
  "emphasis.strong": { font_weight: 700 },
  title: { font_weight: 700 },
};

let registered = false;

export function ensureSyntaxTheme() {
  if (registered) return;
  /*
   * A Zed theme is the only shape whose style reaches the editor's own colour
   * map. Registering the CSS palette alone yields no
   * `editor.lineHighlightBackground`, and the editor then draws the active line
   * as an inset 1px frame instead of a full-row tint.
   */
  const theme = {
    name: SYNTAX_THEME,
    appearance: "dark",
    style: {
      "editor.foreground": "foreground",
      "editor.background": "background",
      "editor.selectionBackground": "selection",
      "editor.active_line.background": "selection",
      syntax: SYNTAX_TOKENS,
    },
    cssVariables: { prefix: "--diffs-", defaults: SYNTAX_VARIABLES },
  };
  // Keep the TextMate palette as the Shiki fallback; Highlights and the editor
  // read the Zed shape, which carries the active-line colours.
  registerCustomCSSVariableTheme(SYNTAX_THEME, SYNTAX_VARIABLES);
  registerCustomTheme(SYNTAX_THEME, () => Promise.resolve(theme), "zed");
  registered = true;
}

const LANGUAGES = {
  bash: "bash",
  c: "c",
  cc: "cpp",
  cjs: "javascript",
  cpp: "cpp",
  css: "css",
  diff: "diff",
  go: "go",
  h: "c",
  hpp: "cpp",
  html: "html",
  java: "java",
  js: "javascript",
  json: "json",
  jsonc: "jsonc",
  jsx: "jsx",
  less: "less",
  md: "markdown",
  mdx: "mdx",
  mjs: "javascript",
  py: "python",
  rb: "ruby",
  rs: "rust",
  scss: "scss",
  sh: "bash",
  sql: "sql",
  svelte: "svelte",
  swift: "swift",
  toml: "toml",
  ts: "typescript",
  tsx: "tsx",
  vue: "vue",
  xml: "xml",
  yaml: "yaml",
  yml: "yaml",
  zsh: "bash",
};

const FILENAMES = {
  ".bashrc": "bash",
  ".gitignore": "text",
  ".npmrc": "text",
  ".zshrc": "bash",
  dockerfile: "docker",
  makefile: "make",
};

/** Maps a file name to the grammar the highlighter should use. */
export function languageForFile(name) {
  const lower = String(name ?? "").toLowerCase();
  const known = FILENAMES[lower];
  if (known) return known;
  const dot = lower.lastIndexOf(".");
  if (dot < 0) return "text";
  return LANGUAGES[lower.slice(dot + 1)] ?? "text";
}

/**
 * Tokenizes one file. Returns `null` for files without a grammar or when the
 * highlighter cannot load, so callers can keep their plain-text fallback.
 */
export async function highlightFile(content, name) {
  const lang = languageForFile(name);
  if (lang === "text") return null;
  ensureSyntaxTheme();
  const highlighter = await getSharedHighlighter({
    themes: [SYNTAX_THEME],
    langs: [lang],
    preferredHighlighter: "highlights",
  });
  return highlighter.codeToTokens(content, { theme: SYNTAX_THEME, lang }).tokens;
}
