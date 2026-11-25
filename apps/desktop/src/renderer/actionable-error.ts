/**
 * Recognises the "no model configured" failure so the chat can answer it with an
 * action instead of a diagnostic.
 *
 * The message itself comes from Pi's model registry and is not ours to change:
 * it is a sentence followed by absolute paths into the installed bundle
 * (`…/app.asar/node_modules/@earendil-works/pi-coding-agent/docs/*.md`). Those
 * paths are unreadable in a packaged app, so as user-facing copy it fails twice —
 * it cannot be acted on, and it reads as a crash.
 *
 * Matching on text is brittle, so this stays deliberately narrow: only the
 * provider-missing shapes are recognised, and anything unrecognised is returned
 * unchanged rather than hidden.
 */

/** Shapes Pi uses when a model has no credentials behind it. */
const AUTH_PATTERNS = [
  /^No API key found for /i,
  /^No API key found$/i,
  /Use \/login to log in/i,
];

export interface ActionableError {
  /** Short sentence to show in place of the raw diagnostic. */
  summary: string;
  /** The original text, kept for a details disclosure. */
  detail: string;
}

/**
 * Returns an actionable summary when `text` is a missing-credentials failure,
 * or `undefined` when it should be shown as-is.
 */
export function actionableError(text: string | undefined): ActionableError | undefined {
  if (!text) return undefined;
  if (!AUTH_PATTERNS.some((re) => re.test(text.trim()))) return undefined;
  return { summary: "chat.noProvider", detail: text.trim() };
}
/**
 * A configured model that the provider no longer serves.
 *
 * The raw text is a JSON body from the provider, and magpie's version appends
 * every model it does serve — in the reported case about four thousand
 * characters of `provider/model` names, rendered inline in the conversation. The
 * `404:` prefix is the transport's; the useful part is one sentence.
 *
 * Recognised shapes:
 *   magpie knows no model "x"; …
 *   404: {"code":null,"message":"magpie knows no model \"x\"…"}
 *   model_not_found / "does not exist" with a quoted id
 */
// The id may sit inside a JSON string, where the quotes arrive escaped
// (`\"x\"`), so every pattern allows an optional backslash before the quote.
const Q = String.raw`\\?"`;
const MODEL_MISSING_PATTERNS = [
  new RegExp(`knows no model ${Q}([^"\\\\]+)${Q}`, "i"),
  new RegExp(`model[^"]{0,40}${Q}([^"\\\\]+)${Q}[^.]{0,60}(?:not found|does not exist|no longer)`, "i"),
  new RegExp(`${Q}(?:model|model_id)${Q}\\s*:\\s*${Q}([^"\\\\]+)${Q}[^}]{0,80}(?:not_found|not found)`, "i"),
];

/**
 * Pulls the model id out of a model-missing failure, or returns undefined.
 *
 * Separate from `actionableError` because the caller needs the id: the useful
 * action is "open the provider settings pointed at this model", not a generic
 * message.
 */
export function missingModelId(text: string | undefined): string | undefined {
  if (!text) return undefined;
  for (const pattern of MODEL_MISSING_PATTERNS) {
    const match = pattern.exec(text);
    if (match?.[1]) return match[1];
  }
  return undefined;
}
