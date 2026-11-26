/**
 * Reads Pi's session files and turns them into usage samples.
 *
 * Every assistant message in a `.jsonl` carries its own `usage` block, so the
 * entire billing history is already on disk. Reading all of it on every open
 * would get slower the longer the app is used, so the result is cached per file
 * and only the files whose mtime/size changed are re-read.
 *
 * Kept free of Electron imports so it can be tested directly.
 */
import { toSample } from "./usage-aggregate.mjs";
import { createReadStream } from "node:fs";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Bumped when the sample shape changes, so an old cache is discarded. */
/**
 * Bumped when the cached sample shape changes, because a stale index is silently
 * used as-is.
 *
 * 2 added `userText`. Without the bump, an existing index kept the old samples and
 * the top-sessions table stayed labelled with timestamps.
 */
/**
 * Bumped when the cached sample shape changes, because a stale index is silently
 * used as-is.
 *
 * 2 added `userText`. 3 added `sessionName` — without a bump, an existing index
 * kept labelling rows by the opening line while the sidebar used the real name.
 */
const INDEX_VERSION = 3;

/**
 * Parses one session file into samples.
 *
 * Streamed rather than read whole: a long session is tens of megabytes of JSONL
 * and only the `message` lines matter.
 */
/**
 * The visible text of a message, joined across parts and collapsed to one line.
 *
 * Content is an array of typed parts; a user turn can carry images or nothing at
 * all, and only the text parts name the conversation.
 */
function textOf(message) {
  const content = message.content;
  if (typeof content === "string") return content.replace(/\s+/g, " ").trim() || undefined;
  if (!Array.isArray(content)) return undefined;
  const parts = [];
  for (const part of content) {
    if (part && part.type === "text" && typeof part.text === "string") parts.push(part.text);
  }
  const joined = parts.join(" ").replace(/\s+/g, " ").trim();
  return joined || undefined;
}

export async function scanSessionFile(file) {
  const samples = [];
  let sessionCwd;
  let provider;
  let model;
  let thinking;
  /**
   * The first thing the user said, which is the name the session list shows.
   *
   * The usage page used to label these rows with the file's timestamp, because the
   * scan only kept assistant messages and a session file records no title. The
   * timestamp is a legitimate identifier and a useless name: it tells you when a
   * conversation happened, not what it was about.
   */
  let firstUserText;
  /**
   * The name Pi stores for the session, which the application sets from the first
   * exchange.
   *
   * This is the same value the sidebar shows, so reading it here keeps the two
   * views in agreement. The scan used to fall back to the first user message
   * because no name existed; once naming was added, a page that kept labelling
   * sessions by their opening line was describing a different session than the
   * one the user just clicked.
   *
   * Pi appends a `session_info` entry every time the name changes, so the last
   * one wins.
   */
  let sessionName;

  let buffer = "";
  const handle = (line) => {
    const text = line.trim();
    if (!text) return;
    let entry;
    try {
      entry = JSON.parse(text);
    } catch {
      // A truncated last line (the app was killed mid-write) must not lose the
      // rest of the file.
      return;
    }
    if (!entry || typeof entry !== "object") return;

    if (entry.type === "session") {
      // Later entries carry no cwd, so the session header is the only place it
      // appears; every sample from this file inherits it.
      if (typeof entry.cwd === "string") sessionCwd = entry.cwd;
      return;
    }
    if (entry.type === "model_change") {
      if (typeof entry.provider === "string") provider = entry.provider;
      if (typeof entry.modelId === "string") model = entry.modelId;
      return;
    }
    if (entry.type === "session_info") {
      if (typeof entry.name === "string" && entry.name.trim()) sessionName = entry.name.trim();
      return;
    }
    if (entry.type === "thinking_level_change") {
      if (typeof entry.level === "string") thinking = entry.level;
      return;
    }
    if (entry.type !== "message") return;

    const message = entry.message;
    if (!message || typeof message !== "object") return;
    if (message.role === "user" && firstUserText === undefined) {
      const text = textOf(message);
      if (text) firstUserText = text;
    }
    if (message.role !== "assistant" || !message.usage) return;
    if (typeof message.provider === "string") provider = message.provider;
    if (typeof message.model === "string") model = message.model;

    const at = Date.parse(entry.timestamp);
    if (!Number.isFinite(at)) return;

    // Flattened here so the aggregator never has to know about the file format.
    const sample = toSample(message.usage, {
      at,
      provider: message.provider ?? provider,
      model: message.model ?? model,
      cwd: message.cwd ?? sessionCwd,
      session: file,
      requestId: message.responseId,
      thinking: message.thinkingLevel ?? thinking,
      userText: firstUserText,
      sessionName,
      durationMs: typeof message.durationMs === "number" ? message.durationMs : undefined,
    });
    if (sample) samples.push(sample);
  };

  const stream = createReadStream(file, { encoding: "utf8" });
  for await (const chunk of stream) {
    buffer += chunk;
    let index = buffer.indexOf("\n");
    while (index !== -1) {
      handle(buffer.slice(0, index));
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf("\n");
    }
  }
  if (buffer.trim()) handle(buffer);

  // The name is appended after the turn that produced it, so it is usually the last
  // entry in the file — later than every sample. Stamping it on the samples while
  // they were built would always read `undefined`; the backfill is what makes a
  // renamed session show its name on the usage page.
  if (sessionName) {
    for (const sample of samples) sample.sessionName = sessionName;
  }
  return samples;
}

/** Lists every `.jsonl` under the session directory tree. */
export async function listSessionFiles(dir) {
  const found = [];
  const walk = async (current) => {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.name.endsWith(".jsonl")) found.push(path);
    }
  };
  await walk(dir);
  return found.sort();
}

async function readIndex(indexPath) {
  try {
    const parsed = JSON.parse(await readFile(indexPath, "utf8"));
    if (parsed?.version !== INDEX_VERSION || typeof parsed.files !== "object") return {};
    return parsed.files;
  } catch {
    return {};
  }
}

/**
 * Returns one sample list per session file, reusing the cache for files whose
 * mtime and size are unchanged.
 *
 * A session file only ever grows (Pi appends), so a changed size is the normal
 * signal to re-read. The cache stores parsed samples, not the raw text, which is
 * what keeps the second open instant on a large history.
 */
export async function scanSessions({ sessionDir, indexPath, now = Date.now } = {}) {
  const files = await listSessionFiles(sessionDir);
  const cached = indexPath ? await readIndex(indexPath) : {};
  const next = {};
  const all = [];
  let scanned = 0;
  let reused = 0;

  for (const file of files) {
    let info;
    try {
      info = await stat(file);
    } catch {
      continue;
    }
    const stamp = `${info.mtimeMs}:${info.size}`;
    const hit = cached[file];
    if (hit && hit.stamp === stamp && Array.isArray(hit.samples)) {
      next[file] = hit;
      all.push(...hit.samples);
      reused += 1;
      continue;
    }
    const parsed = await scanSessionFile(file);
    const record = { stamp, samples: parsed };
    next[file] = record;
    all.push(...parsed);
    scanned += 1;
  }

  if (indexPath) {
    // Persisting is a convenience, never a correctness requirement: a failed
    // write only costs a re-scan next time.
    await writeFile(
      indexPath,
      JSON.stringify({ version: INDEX_VERSION, savedAt: now(), files: next }),
      "utf8",
    ).catch(() => {});
  }

  return { samples: all, scanned, reused };
}