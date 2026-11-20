/**
 * File-kind predicates shared by the tab state and the preview body.
 *
 * These live in their own module so pure tab logic can ask "is this Markdown?"
 * without pulling in the renderer (`@pierre/words`, `pele`) that
 * `markdown.mjs` needs.
 */

/** `.md`, `.markdown` and `.mdx`, case-insensitively. */
export function isMarkdownFile(name) {
  return /\.(md|markdown|mdx)$/i.test(String(name ?? ""));
}