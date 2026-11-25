/**
 * Repairs session transcripts that were written with unusable content blocks.
 *
 * pi's token estimator runs on every request and reads `block.text.length` for
 * text blocks (`estimate.js`). A text block without a `text` field makes it
 * throw `Cannot read properties of undefined (reading 'length')` — before the
 * request is even built, so every later turn fails, switching models fails, and
 * restarting the app fails. The record is in the history; nothing recovers it.
 *
 * One way to produce such a block was a plugin tool returning `{ content }`
 * where the host read `{ text }`. That is fixed at the source, but sessions
 * written before the fix are still poisoned, so this repairs them on open.
 *
 * The rewrite is conservative: a block is only touched when it is a text block
 * whose `text` is not a string. Everything else is left byte-for-byte alone.
 */

import { readFile, rename, writeFile } from "node:fs/promises";

/** Placeholder used when a block has nothing usable in it. */
export const REPAIR_PLACEHOLDER = "(no tool output)";

interface ContentBlock {
  type?: unknown;
  text?: unknown;
  [key: string]: unknown;
}

export interface RepairResult {
  /** True when at least one block needed changing. */
  changed: boolean;
  /** How many blocks were rewritten. */
  repaired: number;
  /** Lines that could not be parsed and were left as they were. */
  unparsable: number;
}

/** True when this block would make pi's estimator throw. */
export function isPoisonedBlock(block: unknown): boolean {
  if (!block || typeof block !== "object") return false;
  const candidate = block as ContentBlock;
  return candidate.type === "text" && typeof candidate.text !== "string";
}

/**
 * Replaces every poisoned text block in one parsed record.
 *
 * Mutates in place and returns how many it touched. Arrays are walked even
 * though today's blocks sit directly under `content`, because an older or
 * newer record shape is not worth crashing over.
 */
export function repairRecord(record: unknown): number {
  if (!record || typeof record !== "object") return 0;

  let repaired = 0;
  // A session line wraps the message: `{ type: "message", message: {...} }`.
  // Repairing only the top level would miss exactly the case this exists for.
  const message = (record as { message?: unknown }).message;
  if (message && typeof message === "object") repaired += repairRecord(message);

  const content = (record as { content?: unknown }).content;
  if (!Array.isArray(content)) return repaired;
  const walk = (blocks: unknown[]): void => {
    for (const block of blocks) {
      if (isPoisonedBlock(block)) {
        const target = block as ContentBlock;
        // An image-only result legitimately carries no text; give it something
        // readable rather than deleting it, which would change the turn's shape.
        target.text = typeof target.text === "string" ? target.text : REPAIR_PLACEHOLDER;
        repaired += 1;
        continue;
      }
      // Nested content happens in some providers' shapes.
      const nested = (block as { content?: unknown } | undefined)?.content;
      if (Array.isArray(nested)) walk(nested);
    }
  };
  walk(content);
  return repaired;
}

/**
 * Cleans a whole jsonl session file.
 *
 * Returns what it did without writing; call `repairSessionFile` to persist.
 * Unparsable lines are preserved verbatim — losing a conversation to a repair
 * would be worse than the bug.
 */
export function repairSessionText(raw: string): { text: string; result: RepairResult } {
  const lines = raw.split("\n");
  let repaired = 0;
  let unparsable = 0;
  const output = lines.map((line) => {
    if (line.trim().length === 0) return line;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      unparsable += 1;
      return line;
    }
    const touched = repairRecord(parsed);
    if (touched === 0) return line;
    repaired += touched;
    return JSON.stringify(parsed);
  });
  return {
    text: output.join("\n"),
    result: { changed: repaired > 0, repaired, unparsable },
  };
}

/**
 * Repairs a session file in place, keeping the original next to it.
 *
 * The backup is written before the replacement and only the first one is kept:
 * a second repair has nothing left to fix, so the `.bak` file is always the
 * state before the first fix.
 */
export async function repairSessionFile(path: string): Promise<RepairResult> {
  const raw = await readFile(path, "utf8");
  const { text, result } = repairSessionText(raw);
  if (!result.changed) return result;

  await writeFile(`${path}.pre-repair`, raw, "utf8");
  // Write beside the target then rename, so an interrupted run cannot leave a
  // half-written transcript.
  const temporary = `${path}.repairing`;
  await writeFile(temporary, text, "utf8");
  await rename(temporary, path);
  return result;
}