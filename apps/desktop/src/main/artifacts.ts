import { basename, dirname, extname, relative } from "node:path";
import type { ArtifactEntry, ArtifactKind, ArtifactSource } from "@pi-workbench/plugin-api";

const IMAGE = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".avif"]);
/** Downloaded or generated media belongs in the gallery, not under "other". */
const VIDEO = new Set([".mp4", ".m4v", ".mov", ".webm", ".mkv", ".avi", ".ogv"]);
const AUDIO = new Set([".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".opus", ".oga"]);
const DOCUMENT = new Set([
  ".md",
  ".mdx",
  ".txt",
  ".pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".rtf",
  ".tex",
]);
const WEB = new Set([".html", ".htm"]);
const DATA = new Set([".json", ".jsonl", ".yaml", ".yml", ".csv", ".tsv", ".sql", ".db", ".sqlite"]);
const CODE = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".swift",
  ".c",
  ".cc",
  ".cpp",
  ".h",
  ".hpp",
  ".sh",
  ".zsh",
  ".css",
  ".scss",
  ".less",
  ".vue",
  ".svelte",
  ".toml",
  ".ini",
]);

export function artifactKind(path: string): ArtifactKind {
  const extension = extname(path).toLowerCase();
  if (IMAGE.has(extension)) return "image";
  if (VIDEO.has(extension)) return "video";
  if (AUDIO.has(extension)) return "audio";
  if (DOCUMENT.has(extension)) return "document";
  if (WEB.has(extension)) return "web";
  if (DATA.has(extension)) return "data";
  if (CODE.has(extension)) return "code";
  return "other";
}

/** The gallery only needs enough context to tell same-named files apart. */
export function artifactFolder(cwd: string, path: string): string {
  const rel = relative(cwd, path);
  if (!rel.startsWith("..") && !rel.includes(":")) {
    const folder = dirname(rel);
    return folder === "." ? "Workspace" : folder;
  }
  return dirname(path);
}

export function artifactEntry(input: {
  cwd: string;
  path: string;
  source: ArtifactSource;
  size: number;
  modified: string;
  exists: boolean;
}): ArtifactEntry {
  const extension = extname(input.path).toLowerCase();
  return {
    path: input.path,
    name: basename(input.path),
    relativePath: relative(input.cwd, input.path),
    folder: artifactFolder(input.cwd, input.path),
    kind: artifactKind(input.path),
    extension: extension.replace(".", ""),
    size: input.size,
    modified: input.modified,
    source: input.source,
    exists: input.exists,
  };
}

/** Output beats read beats opened when the same path arrives from several tools. */
export function mergeArtifactSource(current: ArtifactSource, next: ArtifactSource): ArtifactSource {
  const rank: Record<ArtifactSource, number> = { output: 3, read: 2, opened: 1 };
  return rank[next] > rank[current] ? next : current;
}

export type ArtifactBucket = "produced" | "changed" | "read" | "opened";

/**
 * Edited existing files are changes, not produced artifacts. A write that is
 * not tracked (outside the workspace or over the snapshot limit) still counts
 * as produced because nothing else can represent it.
 */
export function artifactBucket(
  entry: Pick<ArtifactEntry, "source"> & {
    change?: Pick<NonNullable<ArtifactEntry["change"]>, "status">;
  },
): ArtifactBucket {
  if (entry.change?.status === "modified") return "changed";
  if (entry.change?.status === "created") return "produced";
  if (entry.source === "output") return "produced";
  return entry.source;
}
