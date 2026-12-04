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
 * Three levels, in order of how much we know about what the person wanted:
 *
 *   1. **The preference resolves.** Use it. Nothing else can be more right.
 *   2. **The preference's provider is still here, but not that model.** The
 *      upstream renamed or dropped it. Stay inside that provider and take its
 *      first model — the person chose a provider for a reason (a local gateway,
 *      a plan they pay for), and silently moving them to a different one spends
 *      money at the wrong place and sends their prompts somewhere they never
 *      agreed to.
 *   3. **Nothing resolves.** `undefined`, so the caller leaves the session alone.
 *      Guessing here is how a machine with a local gateway ended up on an
 *      Amazon Bedrock model: Pi's bundled catalog starts with Bedrock, and the
 *      guess looked deliberate enough to be written back over the user's.
 *
 * Level 2 was missing until a gateway renamed one model id. The preference
 * stopped resolving, this returned `undefined`, and the session kept whatever
 * Pi had picked on its own — which was the first model of a *different*
 * provider. The picker showed a model the person had never chosen, and the
 * transcript was already being sent to it.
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
  if (real.length === 0) {
    return available.find((model) => Boolean(model.id) && model.id !== "unknown");
  }
  // Level 2：偏好还在，只是那个 id 没了 —— 留在同一个 provider 里。
  // 用 preference 的顺序（用户偏好优先于默认值）。
  for (const preference of real) {
    const sameProvider = available.find(
      (model) => model.provider === preference.provider && Boolean(model.id) && model.id !== "unknown",
    );
    if (sameProvider) return sameProvider;
  }
  return undefined;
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
