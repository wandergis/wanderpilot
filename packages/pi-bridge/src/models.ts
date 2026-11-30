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

/**
 * Which model a fresh session should land on, given what is available.
 *
 * Returns `undefined` when the session should be left alone. The important case
 * is the last one: a saved preference that is *not* in the available list means
 * the provider has not registered yet (or is genuinely gone). Picking the first
 * catalog entry there is how a machine with a local gateway ended up on an
 * Amazon Bedrock model — Pi's bundled catalog starts with Bedrock, and the
 * choice then looked deliberate enough to be written back over the user's.
 *
 * So: follow the preference when it resolves; otherwise only guess when there
 * was no preference to begin with.
 */
export function pickStartupModel<T extends ModelIdentity>(
  available: readonly T[],
  preferences: readonly (ModelIdentity | undefined)[],
): T | undefined {
  const byKey = new Map(available.map((model) => [`${model.provider}/${model.id}`, model]));
  const real = preferences.filter(
    (item): item is ModelIdentity => Boolean(item) && !isPlaceholderModel(item),
  );
  for (const preference of real) {
    const hit = byKey.get(`${preference.provider}/${preference.id}`);
    if (hit) return hit;
  }
  if (real.length > 0) return undefined;
  return available.find((model) => Boolean(model.id) && model.id !== "unknown");
}

/**
 * Whether a model list is worth remembering.
 *
 * An empty list is almost never an answer — it is a lookup that ran before the
 * provider plugins had registered, and `getAvailable()` failing is
 * indistinguishable from it returning nothing. Caching that for fifteen seconds
 * is what made a startup race outlive its cause: the providers were ready a
 * second later, but every caller kept reading the empty snapshot.
 *
 * So only a non-empty result is cached. A wrong-but-empty answer costs one more
 * lookup; a cached one costs the person their model list until it expires.
 */
export function shouldCacheModels(models: readonly unknown[]): boolean {
  return models.length > 0;
}
