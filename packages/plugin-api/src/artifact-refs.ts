/**
 * Deliverables produced by a shell command (charts, rendered pages, exports)
 * never pass through `write`/`edit`, so they have no checkpoint. The final
 * reply naming them is the only reliable signal that they are outputs rather
 * than working frames; temporary files are never cited there.
 */
const REFERENCE =
  /(?<![\w./-])((?:\.{1,2}\/|\/)?[^\s()`"'<>[\]，。、；：！？（）【】「」《》]+\.(?:png|jpe?g|gif|webp|avif|bmp|ico|svg|html?|xhtml))(?=$|[^\w/-])/gim;
const DELIVERABLE = /\.(?:png|jpe?g|gif|webp|avif|bmp|ico|svg|html?|xhtml)$/i;
const IMAGE = /\.(?:png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;
const TRANSIENT_DIR = ".workbench/";

export interface ArtifactReference {
  path: string;
  relativePath: string;
  /** Referenced through markdown image syntax, so the message renders it inline. */
  inlineImage: boolean;
}

/** Collapses `.` and `..` in an absolute POSIX path without touching the disk. */
export function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `/${parts.join("/")}`;
}

/**
 * Local deliverables cited by reply text. URLs, temp directories, files
 * outside the workspace and non-previewable extensions are skipped.
 */
export function referencedArtifacts(text: string, cwd: string): ArtifactReference[] {
  const root = normalizePath(cwd);
  const found = new Map<string, ArtifactReference>();
  const withoutUrls = text.replace(/https?:\/\/\S+/gi, " ");
  for (const match of withoutUrls.matchAll(REFERENCE)) {
    let reference = match[1];
    try {
      reference = decodeURIComponent(reference);
    } catch {
      // Keep the raw form when the escape sequence is malformed.
    }
    reference = reference.split(/[?#]/, 1)[0];
    if (!reference || reference.startsWith("~")) continue;
    const absolute = normalizePath(
      reference.startsWith("/") ? reference : `${root}/${reference.replace(/^\.\//, "")}`,
    );
    if (!absolute.startsWith(`${root}/`)) continue;
    const relativePath = absolute.slice(root.length + 1);
    if (relativePath.startsWith(TRANSIENT_DIR) || relativePath.includes("node_modules/")) continue;
    if (!DELIVERABLE.test(relativePath)) continue;
    const inlineImage =
      IMAGE.test(relativePath) &&
      /!\[[^\]]*\]\(\s*<?$/.test(withoutUrls.slice(0, match.index ?? 0));
    const existing = found.get(absolute);
    if (existing) {
      existing.inlineImage ||= inlineImage;
      continue;
    }
    found.set(absolute, { path: absolute, relativePath, inlineImage });
  }
  return [...found.values()];
}
