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
