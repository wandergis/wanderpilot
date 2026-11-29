/**
 * Splits a model id into the model and the upstream account it comes from.
 *
 * A gateway like magpie serves several upstream plans behind one provider, and it
 * says so in the id: `qwen-token-plan/glm-5.3`. The picker used to show that whole
 * string as the name and repeat the provider on the right of every row, so twelve
 * rows read "magpie / magpie / magpie" and the one fact worth knowing — which plan
 * a model is billed to — was buried inside an id.
 *
 *     "qwen-token-plan/glm-5.3"  → { model: "glm-5.3", source: "qwen-token-plan" }
 *     "gpt-4o"                   → { model: "gpt-4o",  source: undefined }
 *
 * Only the first segment is treated as the source: `a/b/c` is a model under a
 * nested route, not two levels of billing.
 *
 * Kept out of Composer.tsx so it can be imported by a test without a DOM.
 */
export function splitModelId(id: string): { model: string; source?: string } {
  const cut = id.indexOf("/");
  if (cut <= 0 || cut === id.length - 1) return { model: id };
  return { model: id.slice(cut + 1), source: id.slice(0, cut) };
}

/** The minimum a row needs for `modelLabel` to work. */
export interface LabelledModel {
  id: string;
  name?: string;
  provider?: string;
}

/**
 * A name that says more than the id does, or undefined.
 *
 * Endpoints differ on whether they publish one. Alibaba's token-plan compatible
 * mode echoes the id back as the name, so `name === id` is the signal that no
 * display name was supplied — not that the name happens to match.
 */
function usable(model: LabelledModel | undefined): string | undefined {
  const name = model?.name?.trim();
  if (!name || name === model?.id) return undefined;
  // A gateway often appends the upstream plan to the display name:
  // `Qwen3.7 Plus · 百炼 codingplan`. The row already shows the plan in its own
  // column, so keeping it here printed the same fact twice and pushed the actual
  // model name into an ellipsis. Anything after the first `·` is that tail.
  const cut = name.indexOf("·");
  const bare = (cut > 0 ? name.slice(0, cut) : name).trim();
  return bare || undefined;
}

/**
 * What to print for a model, in priority order.
 *
 *   1. its own display name
 *   2. a display name another provider published for the same model
 *   3. the id, without the gateway's plan prefix
 *
 * The middle step matters because the same model is often served twice — once by
 * a bare endpoint that has no display name (alibaba-token-plan) and once by a
 * gateway that does (magpie). Whichever one the user selected, they should read
 * "DeepSeek V4.1 Flash 1017", not "deepseek-v4.1-flash-1017".
 */
export function modelLabel(
  active: LabelledModel | undefined,
  all: readonly LabelledModel[] = [],
): string | undefined {
  if (!active) return undefined;
  const own = usable(active);
  if (own) return own;
  const bare = splitModelId(active.id).model;
  const elsewhere = all.find((model) => usable(model) && splitModelId(model.id).model === bare);
  return usable(elsewhere) ?? bare;
}
