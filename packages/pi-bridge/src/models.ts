export interface ModelIdentity {
  provider: string;
  id: string;
}

/**
 * Pi falls back to an `unknown/unknown` placeholder when nothing is configured.
 * It must never become the active model, be offered in the picker or be saved
 * as the user's preferred model.
 */
export function isPlaceholderModel(model: ModelIdentity | undefined): boolean {
  return !model || model.provider === "unknown" || model.id === "unknown";
}

/**
 * The model an engine should start on: whatever the user picked last, or
 * `undefined` when there is no real choice yet.
 *
 * This exists because `undefined` is not a neutral value. Handing it to the
 * engine makes `selectModel` fall back to the first entry of the catalog, which
 * is whatever provider sorts first — on a machine with a local gateway that was
 * `openai/chat-latest`, a model the gateway does not serve. The saved choice has
 * to be passed through; a placeholder is what "nothing chosen" actually means.
 */
export function startupModel(
  saved: ModelIdentity | undefined,
): ModelIdentity | undefined {
  return isPlaceholderModel(saved) ? undefined : saved;
}
