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