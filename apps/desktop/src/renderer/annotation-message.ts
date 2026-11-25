/**
 * Recognises the browser panel's annotation prompt so the transcript can show it
 * as one compact chip instead of twenty lines of instruction.
 *
 * The prompt is generated in `plugins/builtin/browser/ui/browser.mjs` and sent as
 * ordinary text — there is no structured field to key off, so this parses the
 * shape it produces. That is a deliberate trade: the alternative was changing the
 * prompt pipeline for one surface, and the panel's own interaction works fine as
 * it is.
 *
 * Parsing is strict about the opening line and lenient about everything after it.
 * Anything that does not match returns `undefined`, and the message renders as
 * plain text exactly as before — a message this module fails to recognise must
 * never lose content.
 */

/** The first line the browser panel always emits. */
export const ANNOTATION_HEADER = "The user annotated elements in the built-in browser.";

export interface AnnotationEntry {
  selector: string;
  /** Quoted page text, when the element had any. */
  elementText?: string;
  comment: string;
}

export interface AnnotationMessage {
  /** Page the annotations were taken on, when the prompt recorded one. */
  page?: string;
  entries: AnnotationEntry[];
  /** Path of the screenshot that rode along, if any. */
  screenshot?: string;
}

/** True when this text is a browser annotation prompt. */
export function isAnnotationPrompt(text: string): boolean {
  return text.startsWith(ANNOTATION_HEADER);
}

/**
 * Pulls the structure back out of an annotation prompt.
 *
 * Returns `undefined` when the text is not one, or when it is one but carries no
 * annotations — in that case there is nothing to summarise and the raw text is
 * more honest than an empty chip.
 */
export function parseAnnotationMessage(text: string): AnnotationMessage | undefined {
  if (!isAnnotationPrompt(text)) return undefined;

  const lines = text.split("\n");
  let page: string | undefined;
  let screenshot: string | undefined;
  const entries: AnnotationEntry[] = [];
  let current: AnnotationEntry | undefined;

  for (const line of lines.slice(1)) {
    if (line.startsWith("Page: ")) {
      page = line.slice("Page: ".length).trim();
      continue;
    }
    if (line.startsWith("Screenshot: ")) {
      screenshot = line.slice("Screenshot: ".length).trim();
      continue;
    }
    // `1. main > h1` — a numbered selector starts a new entry.
    const head = /^\s*(\d+)\.\s+(.+)$/.exec(line);
    if (head) {
      current = { selector: head[2].trim(), comment: "" };
      entries.push(current);
      continue;
    }
    if (!current) continue;
    const elementText = /^\s+element text:\s*(.*)$/.exec(line);
    if (elementText) {
      // The prompt stores this JSON-quoted; a malformed value stays as-is rather
      // than dropping the line.
      const raw = elementText[1].trim();
      try {
        current.elementText = JSON.parse(raw);
      } catch {
        current.elementText = raw.replace(/^"|"$/g, "");
      }
      continue;
    }
    const comment = /^\s+comment:\s*(.*)$/.exec(line);
    if (comment) current.comment = comment[1];
  }

  if (entries.length === 0) return undefined;
  return { ...(page ? { page } : {}), entries, ...(screenshot ? { screenshot } : {}) };
}

/** A short, human label for the chip: the count plus the page's host. */
export function annotationSummary(message: AnnotationMessage): string {
  const host = hostOf(message.page);
  return host ? `${host}` : "";
}

/** Bare host, without scheme or path. Returns "" for local files. */
function hostOf(url: string | undefined): string {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "file:") return "";
    return parsed.host;
  } catch {
    return "";
  }
}