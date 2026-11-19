import { readFile, readdir, stat } from "node:fs/promises";
import { basename, join, relative } from "node:path";

export interface SearchHit {
  kind: "session" | "file";
  id: string;
  title: string;
  detail: string;
  path?: string;
  line?: number;
  cwd?: string;
}

export interface SearchResults {
  sessions: SearchHit[];
  files: SearchHit[];
}

const IGNORED_DIRS = new Set(["node_modules", ".git", "out", "dist", "release", ".deploy"]);
const MAX_FILES = 6000;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_SESSION_FILES = 250;
const SNIPPET_RADIUS = 52;

function snippet(text: string, index: number, length: number): string {
  const start = Math.max(0, index - SNIPPET_RADIUS);
  const end = Math.min(text.length, index + length + SNIPPET_RADIUS);
  const body = text.slice(start, end).replaceAll(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${body}${end < text.length ? "…" : ""}`;
}

function textOfContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) => {
      if (typeof block === "string") return block;
      const value = block as { type?: string; text?: string };
      return value?.type === "text" && typeof value.text === "string" ? value.text : "";
    })
    .filter(Boolean)
    .join("\n");
}

interface SessionRecord {
  id: string;
  cwd?: string;
  name?: string;
  firstUser?: string;
  messages: Array<{ role: string; text: string }>;
}

function parseSession(raw: string): SessionRecord | undefined {
  let record: SessionRecord | undefined;
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let entry: Record<string, unknown>;
    try {
      entry = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (entry.type === "session") {
      record = {
        id: String(entry.id ?? ""),
        cwd: typeof entry.cwd === "string" ? entry.cwd : undefined,
        messages: [],
      };
      continue;
    }
    if (!record) continue;
    if (entry.type === "session_info" && typeof entry.name === "string") {
      record.name = entry.name;
      continue;
    }
    if (entry.type !== "message") continue;
    const message = entry.message as { role?: string; content?: unknown } | undefined;
    const role = message?.role ?? "";
    if (role !== "user" && role !== "assistant") continue;
    const text = textOfContent(message?.content);
    if (!text.trim()) continue;
    record.messages.push({ role, text });
    if (role === "user" && !record.firstUser) record.firstUser = text;
  }
  return record;
}

const USER_ENVELOPE = /<workbench-context>[\s\S]*?<\/workbench-context>/g;

function cleanUserText(text: string): string {
  return text.replaceAll(USER_ENVELOPE, "").trim();
}

export async function searchSessions(
  sessionDir: string,
  query: string,
  limit = 8,
): Promise<SearchHit[]> {
  const needle = query.toLowerCase();
  let names: string[];
  try {
    names = (await readdir(sessionDir)).filter((name) => name.endsWith(".jsonl"));
  } catch {
    return [];
  }
  const dated = await Promise.all(
    names.slice(0, MAX_SESSION_FILES).map(async (name) => {
      const path = join(sessionDir, name);
      const info = await stat(path).catch(() => undefined);
      return { path, name, modified: info?.mtimeMs ?? 0 };
    }),
  );
  dated.sort((a, b) => b.modified - a.modified);

  const hits: SearchHit[] = [];
  for (const file of dated) {
    if (hits.length >= limit) break;
    const raw = await readFile(file.path, "utf8").catch(() => "");
    if (!raw) continue;
    const record = parseSession(raw);
    if (!record) continue;
    const name = record.name ?? cleanUserText(record.firstUser ?? "").slice(0, 72);
    const fallback = name || basename(file.name, ".jsonl");
    const nameIndex = fallback.toLowerCase().indexOf(needle);
    if (nameIndex >= 0) {
      hits.push({
        kind: "session",
        id: record.id || file.name,
        title: fallback,
        detail: "Session title match",
        path: file.path,
        cwd: record.cwd,
      });
      continue;
    }
    let matched: { role: string; text: string; index: number } | undefined;
    for (const message of record.messages) {
      const index = message.text.toLowerCase().indexOf(needle);
      if (index < 0) continue;
      if (!matched || (matched.role !== "user" && message.role === "user")) {
        matched = { role: message.role, text: message.text, index };
      }
    }
    if (matched) {
      hits.push({
        kind: "session",
        id: record.id || file.name,
        title: fallback,
        detail: snippet(matched.text, matched.index, needle.length),
        path: file.path,
        cwd: record.cwd,
      });
    }
  }
  return hits;
}

function looksBinary(buffer: Buffer): boolean {
  return buffer.subarray(0, 4096).includes(0);
}

async function walk(root: string, limit: number): Promise<string[]> {
  const files: string[] = [];
  const visit = async (dir: string, depth: number): Promise<void> => {
    if (files.length >= limit || depth > 8) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (files.length >= limit) return;
      if (entry.name.startsWith(".") && entry.name !== ".gitignore") continue;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        await visit(join(dir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        files.push(join(dir, entry.name));
      }
    }
  };
  await visit(root, 0);
  return files;
}

export async function searchFiles(
  root: string,
  query: string,
  limit = 20,
): Promise<SearchHit[]> {
  const needle = query.toLowerCase();
  const paths = await walk(root, MAX_FILES);
  const scored: Array<{ hit: SearchHit; score: number }> = [];
  for (const path of paths) {
    const info = await stat(path).catch(() => undefined);
    if (!info || info.size > MAX_FILE_BYTES) continue;
    const buffer = await readFile(path).catch(() => undefined);
    if (!buffer || looksBinary(buffer)) continue;
    const content = buffer.toString("utf8");
    const relativePath = relative(root, path);
    const nameIndex = basename(path).toLowerCase().indexOf(needle);
    const lines = content.split("\n");
    let lineIndex = -1;
    let lineText = "";
    for (const [index, line] of lines.entries()) {
      if (line.toLowerCase().includes(needle)) {
        lineIndex = index;
        lineText = line;
        break;
      }
    }
    if (nameIndex < 0 && lineIndex < 0) continue;
    const body =
      lineIndex >= 0
        ? snippet(lineText, lineText.toLowerCase().indexOf(needle), needle.length)
        : `${lines.length} lines`;
    scored.push({
      score: (nameIndex >= 0 ? 0 : 100) + Math.min(lineIndex < 0 ? 50 : lineIndex, 40),
      hit: {
        kind: "file",
        id: path,
        title: relativePath,
        detail: body,
        path,
        line: lineIndex >= 0 ? lineIndex + 1 : undefined,
      },
    });
  }
  scored.sort((a, b) => a.score - b.score || a.hit.title.localeCompare(b.hit.title));
  return scored.slice(0, limit).map((entry) => entry.hit);
}
