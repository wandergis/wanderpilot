import type { ContextDocument, PromptImage } from "@pi-workbench/plugin-api";

const CONTEXT_OPEN = "<workbench-context>";
const CONTEXT_CLOSE = "</workbench-context>";
const MEMORY_OPEN = "<workbench-memory";
const MAX_DOCUMENT_CHARS = 40_000;
const MAX_TOTAL_CHARS = 120_000;

export interface PromptInput {
  text: string;
  context?: ContextDocument[];
  images?: PromptImage[];
  /** Pre-composed `<workbench-memory>` envelope for global/project facts. */
  memory?: string;
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Appends attached documents to the prompt in one machine-readable envelope.
 * The renderer only sends what the user typed; the envelope is added here so a
 * replayed transcript can strip it back to the visible message.
 */
export function buildPrompt(input: string | PromptInput): string {
  const text = typeof input === "string" ? input : input.text;
  const memory = typeof input === "string" ? "" : (input.memory ?? "").trim();
  const documents = (typeof input === "string" ? [] : input.context ?? []).filter(
    (document) => document.text.length > 0,
  );
  if (documents.length === 0 && !memory) return text;

  let budget = MAX_TOTAL_CHARS;
  const tail: string[] = [];
  if (memory) tail.push(memory);
  const blocks: string[] = [];
  for (const document of documents) {
    if (budget <= 0) break;
    const clipped = document.text.slice(0, Math.min(MAX_DOCUMENT_CHARS, budget));
    budget -= clipped.length;
    const note = clipped.length < document.text.length ? "\n[truncated]" : "";
    blocks.push(`<document label="${escapeAttribute(document.label)}">\n${clipped}${note}\n</document>`);
  }

  if (blocks.length > 0) tail.push(`${CONTEXT_OPEN}\n${blocks.join("\n")}\n${CONTEXT_CLOSE}`);
  return `${text}\n\n${tail.join("\n\n")}`;
}

/** Removes the trailing memory/context envelopes so replayed user turns stay readable. */
export function stripPromptContext(prompt: string): string {
  const markers = [`\n\n${MEMORY_OPEN}`, `\n\n${CONTEXT_OPEN}`]
    .map((marker) => prompt.indexOf(marker))
    .filter((index) => index !== -1);
  if (markers.length === 0) return prompt;
  return prompt.slice(0, Math.min(...markers));
}

export { CONTEXT_CLOSE, CONTEXT_OPEN };
