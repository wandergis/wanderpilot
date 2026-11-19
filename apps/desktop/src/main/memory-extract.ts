import {
  MEMORY_CATEGORIES,
  type ChatItem,
  type MemoryCandidate,
  type MemoryCategory,
  type MemorySnapshot,
} from "@pi-workbench/plugin-api";

const MAX_CANDIDATES = 3;
const MAX_FACT_CHARS = 400;
const MAX_TITLE_CHARS = 80;
const DEFAULT_BUDGET = 12_000;

const SECRET_PATTERNS = [
  /\bsk-[a-z0-9_-]{16,}\b/i,
  /\bgh[pousr]_[a-z0-9]{20,}\b/i,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret)\s*[:=]\s*\S{8,}/i,
];

export const MEMORY_EXTRACTION_SYSTEM = [
  "You maintain a small, durable memory store for a coding workbench.",
  "Extract at most three facts worth remembering in future sessions.",
  "Return ONLY a JSON array. No prose, no code fence.",
  'Each item: {"scope":"global"|"project","title":"short heading","text":"one self-contained fact","category":"preference"|"convention"|"command"|"context"}.',
  "Rules:",
  "- global: cross-project user preferences (language, tooling, review style).",
  "- project: conventions, commands or constraints specific to this workspace.",
  "- Skip task progress, one-off requests, code snippets, tool output and anything already stored.",
  "- Never store secrets, tokens, API keys, passwords, email addresses or personal data.",
  "- Prefer an empty array over weak guesses.",
].join("\n");

function collapse(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
}

function sanitizeFact(value: string): string {
  return collapse(value.replace(/<!--|-->/g, "")).slice(0, MAX_FACT_CHARS);
}

function sanitizeTitle(value: string): string {
  return collapse(value.replace(/<!--|-->/g, "")).slice(0, MAX_TITLE_CHARS);
}

function hasSecret(value: string): boolean {
  return SECRET_PATTERNS.some((pattern) => pattern.test(value));
}

function normalizeCategory(value: unknown): MemoryCategory | undefined {
  if (typeof value !== "string") return undefined;
  const token = value.trim().toLowerCase();
  return (MEMORY_CATEGORIES as readonly string[]).includes(token)
    ? (token as MemoryCategory)
    : undefined;
}

/**
 * The digest is user/assistant prose only. Tool output is deliberately excluded:
 * it is long, noisy and the most likely place for secrets to leak into memory.
 */
export function buildMemoryDigest(items: ChatItem[], budget = DEFAULT_BUDGET): string {
  let start = -1;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (items[index]?.kind === "user") {
      start = index;
      break;
    }
  }
  if (start < 0) return "";
  const lines: string[] = [];
  for (const item of items.slice(start)) {
    if (item.kind === "user") {
      const text = collapse(item.text);
      if (text) lines.push(`User: ${text}`);
    } else if (item.kind === "assistant") {
      const text = collapse(item.text);
      if (text) lines.push(`Assistant: ${text}`);
    }
  }
  const digest = lines.join("\n\n");
  return digest.length > budget ? digest.slice(-budget) : digest;
}

/** Identifies the turn already extracted, so a later idle event stays cheap. */
export function lastAssistantId(items: ChatItem[]): string | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item?.kind === "assistant") return item.id;
  }
  return undefined;
}

export function buildExtractionPrompt(input: {
  workspace: string;
  digest: string;
  existing: Pick<MemorySnapshot, "global" | "project">;
}): string {
  const known = [
    ...input.existing.global.map((entry) => `- [global] ${entry.text}`),
    ...input.existing.project.map((entry) => `- [project] ${entry.text}`),
  ].slice(-40);
  return [
    `Workspace: ${input.workspace}`,
    known.length > 0 ? `Already stored:\n${known.join("\n")}` : "Already stored: none",
    "Conversation excerpt:",
    input.digest,
    "Return the JSON array now.",
  ].join("\n\n");
}

/** Tolerates fenced output, wrapper objects and stray prose around the array. */
export function parseMemoryCandidates(raw: string): MemoryCandidate[] {
  const text = raw.replace(/```[a-z]*\n?/gi, "").replace(/```/g, "").trim();
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(data)) {
    const wrapped = data as { memories?: unknown; items?: unknown } | null;
    data = Array.isArray(wrapped?.memories)
      ? wrapped.memories
      : Array.isArray(wrapped?.items)
        ? wrapped.items
        : undefined;
  }
  if (!Array.isArray(data)) return [];

  const candidates: MemoryCandidate[] = [];
  const seen = new Set<string>();
  for (const item of data) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const fact = typeof record.text === "string" ? sanitizeFact(record.text) : "";
    if (fact.length < 8 || fact.length > MAX_FACT_CHARS) continue;
    if (hasSecret(fact)) continue;
    const scope = record.scope === "global" ? "global" : record.scope === "project" ? "project" : undefined;
    if (!scope) continue;
    const key = `${scope}:${fact.toLowerCase().replace(/[.!?;:,]+$/g, "")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const title = typeof record.title === "string" ? sanitizeTitle(record.title) : "";
    candidates.push({
      scope,
      text: fact,
      title: title || undefined,
      category: normalizeCategory(record.category),
    });
    if (candidates.length >= MAX_CANDIDATES) break;
  }
  return candidates;
}
