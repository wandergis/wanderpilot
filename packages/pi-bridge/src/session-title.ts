/**
 * Names a conversation by what it is about, not by what was typed first.
 *
 * Until now every thread was labelled with its first user message. That is honest
 * but useless once a conversation is longer than one sentence: "aa你可以做些啥"
 * stays the name of a session that spent an hour on plugin icons. Pi already
 * prefers a stored name over the first message when it lists sessions — nothing
 * ever set one.
 *
 * The name is generated once, right after the first exchange, from what the
 * assistant ended up doing. Later turns do not rename: a session that has been
 * sitting in the sidebar for two days acquiring a new title underneath the reader
 * is worse than a slightly stale one.
 */

/** Kept short enough to survive the sidebar's single-line row. */
export const TITLE_MAX_LENGTH = 24;

/**
 * A reasoning model spends tokens before it answers.
 *
 * At 60 the budget went entirely to the model's thinking and the reply came back
 * with `stopReason: "length"` and no text at all — the title silently did not
 * happen. 300 leaves room for the reasoning plus a short answer while still being
 * far too small to cost anything real.
 */
export const TITLE_MAX_TOKENS = 300;

export const TITLE_SYSTEM_PROMPT = [
  "You name conversations for a coding assistant's sidebar.",
  "Reply with the title only — no quotes, no punctuation at the end, no explanation.",
  `At most ${TITLE_MAX_LENGTH} characters.`,
  "Write it in the language the user is writing in.",
  "Name the task, not the greeting: prefer \"修复登录崩溃\" over \"用户提到了登录问题\".",
].join(" ");

/**
 * The material the title is drawn from.
 *
 * The first user turn carries the intent; the first assistant turn says what the
 * work turned out to be. Anything longer than this is truncated rather than
 * summarized — a title generator that costs a second model call to prepare its own
 * input is not worth having.
 */
export function titlePrompt(input: { userText: string; assistantText: string }): string {
  const clip = (text: string, limit: number) => {
    const flat = text.replace(/\s+/g, " ").trim();
    return flat.length > limit ? `${flat.slice(0, limit)}…` : flat;
  };
  return [
    "First message from the user:",
    clip(input.userText, 600),
    "",
    "What the assistant did in reply:",
    clip(input.assistantText, 900),
  ].join("\n");
}

/**
 * Turns a model reply into something safe to put in a sidebar row.
 *
 * Models ignore "title only" often enough that the cleanup is not optional: quotes,
 * a leading "Title:", markdown emphasis and a trailing full stop all show up, and
 * each one makes the row look broken rather than mislabelled.
 */
export function cleanTitle(raw: string, maxLength = TITLE_MAX_LENGTH): string {
  let text = (raw ?? "").trim();

  // Drop a fenced block or a leading label if the model wrapped its answer.
  text = text.replace(/^```[a-z]*\s*/i, "").replace(/```$/, "");
  text = text.replace(/^(title|标题|会话名称|名称)\s*[:：]\s*/i, "");

  // One line only.
  text = text.split(/\r?\n/).find((line) => line.trim()) ?? "";
  text = text.trim();

  // Wrapping punctuation, outside-in: markdown emphasis can sit inside quotes and
  // a full stop can sit outside the emphasis, so one pass is not enough. Quotes are
  // stripped in pairs so an apostrophe inside a word survives.
  for (let pass = 0; pass < 3; pass += 1) {
    const before = text;
    text = text.replace(/^["'“”‘’「『《]+/, "").replace(/["'“”‘’」』》]+$/, "");
    text = text.replace(/^[*_]+/, "").replace(/[*_]+$/, "");
    text = text.replace(/[。．.,，;；:：!！?？\s]+$/, "");
    text = text.trim();
    if (text === before) break;
  }

  // A model that answered with a paragraph gets cut at a word boundary where the
  // language has them, and by character count where it does not.
  if (text.length > maxLength) {
    const cut = text.slice(0, maxLength);
    const space = cut.lastIndexOf(" ");
    text = space > maxLength * 0.6 ? cut.slice(0, space) : cut;
    text = `${text.trimEnd()}…`;
  }

  return text;
}

/**
 * Whether a name is worth asking the model for.
 *
 * A conversation that said nothing (an image with no text, an immediate abort)
 * cannot be named, and asking would only produce an invented title.
 */
export function hasNamingMaterial(input: {
  userText?: string;
  assistantText?: string;
}): boolean {
  return Boolean(input.userText?.trim() && input.assistantText?.trim());
}