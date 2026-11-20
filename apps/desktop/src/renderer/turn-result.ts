import type { ChatItem, TurnFileSummary } from "@pi-workbench/plugin-api";
import { referencedArtifacts } from "@pi-workbench/plugin-api/artifact-refs";

export type TurnArtifactKind = "web" | "image" | "video" | "audio" | "document" | "data" | "code";

export interface TurnArtifact {
  path: string;
  relativePath: string;
  name: string;
  kind: Extract<TurnArtifactKind, "web" | "image" | "video" | "audio">;
  additions?: number;
  deletions?: number;
}

export interface TurnResult {
  userId: string;
  /** Every file the turn changed, including the ones shown as artifact rows. */
  changed: TurnFileSummary[];
  /** Changed files that only need a row with diff stats. */
  rows: TurnFileSummary[];
  /** Previewable outputs: pages and images, with screenshots from tool calls. */
  artifacts: TurnArtifact[];
}

const WEB = /\.(?:html?|xhtml)$/i;
const IMAGE = /\.(?:png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;
/** Downloaded or generated media gets a card row, like an image does. */
const VIDEO = /\.(?:mp4|m4v|mov|webm|ogv|mkv|avi)$/i;
const AUDIO = /\.(?:mp3|wav|m4a|aac|flac|ogg|oga|opus)$/i;
const DOCUMENT = /\.(?:md|mdx|pdf|docx?|rtf|txt|pptx?|xlsx?)$/i;
const DATA = /\.(?:csv|tsv|json|jsonl|ya?ml|toml)$/i;

/** Artifact kind from an extension; unknown files stay code and get a plain row. */
export function artifactKind(path: string): TurnArtifactKind {
  const clean = path.split(/[?#]/, 1)[0];
  if (WEB.test(clean)) return "web";
  if (IMAGE.test(clean)) return "image";
  if (VIDEO.test(clean)) return "video";
  if (AUDIO.test(clean)) return "audio";
  if (DOCUMENT.test(clean)) return "document";
  if (DATA.test(clean)) return "data";
  return "code";
}

function absolutePath(cwd: string, path: string): string {
  if (path.startsWith("/")) return path;
  return `${cwd.replace(/\/+$/, "")}/${path.replace(/^\.\//, "")}`;
}

function baseName(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path;
}

export interface TurnOutcome {
  userId: string;
  /** Last assistant item that carried text; the card renders after it. */
  assistantId?: string;
  result: TurnResult;
}

/** Files the session knows exist; anything else a reply names is only talk. */
export type KnownPaths = (path: string) => boolean;

/**
 * Splits the transcript into turns and derives the end-of-turn summary: files
 * with diff stats, plus the web pages and images that deserve their own row.
 * Artifacts are the files the turn wrote or edited plus the local files its
 * final reply cites, which covers images produced by build scripts. Browser
 * captures and tool reads are working frames, never deliverables.
 *
 * `known` decides whether a path a reply merely mentions exists on disk. The
 * model routinely offers "shall I generate index.html?" long before that file
 * exists, and an artifact row pointing at nothing is worse than no row.
 */
export function turnOutcomes(
  items: ChatItem[],
  cwd: string,
  known?: KnownPaths,
): TurnOutcome[] {
  const outcomes: TurnOutcome[] = [];
  let current: TurnOutcome | undefined;
  let seen = new Set<string>();
  let replyText = "";

  const addArtifact = (file: TurnFileSummary) => {
    const kind = artifactKind(file.relativePath);
    if (kind !== "web" && kind !== "image" && kind !== "video" && kind !== "audio") return false;
    const path = absolutePath(cwd, file.relativePath);
    if (seen.has(path)) return false;
    seen.add(path);
    current!.result.artifacts.push({
      path,
      relativePath: file.relativePath,
      name: baseName(file.relativePath),
      kind,
      additions: file.additions,
      deletions: file.deletions,
    });
    return true;
  };

  const push = () => {
    if (!current) return;
    const reply = replyText;
    if (reply) {
      for (const reference of referencedArtifacts(reply, cwd)) {
        // Markdown images render in the message body; the card must not repeat them.
        if (reference.inlineImage) continue;
        if (seen.has(reference.path)) continue;
        // A cited path only becomes an artifact when the file is actually there:
        // "shall I create index.html?" must not produce a row for index.html.
        if (known && !known(reference.path)) continue;
        seen.add(reference.path);
        current.result.artifacts.push({
          path: reference.path,
          relativePath: reference.relativePath,
          name: baseName(reference.relativePath),
          kind: artifactKind(reference.relativePath) as "web" | "image" | "video" | "audio",
        });
      }
    }
    replyText = "";
    const files = current.result.changed;
    if (files.length === 0 && current.result.artifacts.length === 0) return;
    outcomes.push(current);
  };

  for (const item of items) {
    if (item.kind === "user") {
      if (item.pending) continue;
      push();
      const changed = item.filesUndone ? [] : (item.files ?? []);
      seen = new Set();
      replyText = "";
      current = {
        userId: item.id,
        result: { userId: item.id, changed, rows: [], artifacts: [] },
      };
      for (const file of changed) {
        if (!addArtifact(file)) current.result.rows.push(file);
      }
      continue;
    }
    if (!current) continue;
    if (item.kind === "assistant" && item.text && !item.streaming) {
      current.assistantId = item.id;
      replyText = item.text;
      continue;
    }
  }
  push();
  return outcomes;
}
