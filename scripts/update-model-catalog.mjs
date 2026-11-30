#!/usr/bin/env node
/**
 * Refreshes the embedded model-capability catalogue from models.dev.
 *
 * Run before a release. The file it writes is bundled into the app, so it has to
 * work with no network: a provider's own `/models` answer often carries no
 * capabilities at all, and this is the fallback for exactly that case.
 *
 * The full catalogue is 6.9 MB. Two booleans and one integer per model are kept,
 * which is ~200 KB and answers the only questions the UI asks.
 *
 *   node scripts/update-model-catalog.mjs
 */
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const TARGET = join(root, "plugins/builtin/providers/model-caps.mjs");
const SOURCE = "https://models.dev/api.json?type=all";

async function fetchCatalog() {
  // Direct connections here are hijacked by a fake-ip DNS range, so the proxy is
  // the working path; it is optional so a machine without Clash still works.
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy || "http://127.0.0.1:7897";
  const attempts = [proxy, undefined];
  let lastError;
  for (const agent of attempts) {
    try {
      const { ProxyAgent, fetch: undiciFetch } = await import("undici").catch(() => ({}));
      const options = agent && ProxyAgent ? { dispatcher: new ProxyAgent(agent) } : {};
      const doFetch = undiciFetch ?? fetch;
      const response = await doFetch(SOURCE, { signal: AbortSignal.timeout(60_000), ...options });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

const catalog = await fetchCatalog();

// Votes, not an OR. The same model name appears under many providers, and they do
// not agree — a reseller that only sells text routes it as text-only while the
// vendor's own listing says it reads images. OR-ing the votes made almost every
// entry `true`, which is worse than having no catalogue at all: it claims a
// capability instead of admitting it does not know.
const votes = new Map();
let collisions = 0;
for (const provider of Object.values(catalog)) {
  for (const [id, model] of Object.entries(provider?.models ?? {})) {
    const modalities = model?.modalities?.input ?? [];
    const context = Number(model?.limit?.context);
    const output = Number(model?.limit?.output);
    const entry = {
      v: Boolean(model?.attachment) || modalities.includes("image") || modalities.includes("video"),
      r: Boolean(model?.reasoning),
      c: Number.isFinite(context) && context > 0 ? Math.round(context) : undefined,
      // The output cap is the other half of "how big is this model". A form that
      // knows the window but not the cap has to invent one, and the default it
      // invents (8192) silently truncates a model that can answer far longer.
      o: Number.isFinite(output) && output > 0 ? Math.round(output) : undefined,
    };
    // Keyed by the bare name: the same model appears as `qwen3.7-plus`,
    // `cline-pass/qwen3.7-plus` and with other prefixes.
    const key = String(id).split("/").pop().toLowerCase();
    const tally = votes.get(key) ?? { v: 0, n: 0, r: 0, contexts: new Map(), outputs: new Map() };
    tally.v += entry.v ? 1 : 0;
    tally.r += entry.r ? 1 : 0;
    if (entry.c !== undefined) {
      tally.contexts.set(entry.c, (tally.contexts.get(entry.c) ?? 0) + 1);
    }
    if (entry.o !== undefined) {
      tally.outputs.set(entry.o, (tally.outputs.get(entry.o) ?? 0) + 1);
    }
    tally.n += 1;
    if (tally.n === 2) collisions += 1;
    votes.set(key, tally);
  }
}

/**
 * The value the most providers agree on.
 *
 * Booleans can be averaged; a context window cannot. The same model is listed
 * with windows from `256000` to `1048576` depending on who is reselling it —
 * resellers trim or round, the vendor states the real size. The vendor's own
 * figure is also the one repeated by everyone who passes the model through
 * unchanged, so the most common value is the honest answer, not the largest.
 *
 * Ties go to the smaller number: a window claimed too large makes a turn fail
 * once at the limit, while one claimed too small compacts early and wastes
 * capacity on every message.
 */
function mostCommon(contexts) {
  let best;
  let bestCount = 0;
  for (const [value, count] of contexts) {
    if (count > bestCount || (count === bestCount && value < best)) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

const caps = {};
for (const [key, tally] of votes) {
  // Strict majority, and a tie counts as "no": a wrong yes draws a glyph that
  // lies about what the model does, a wrong no only leaves it out.
  const entry = { v: tally.v * 2 > tally.n, r: tally.r * 2 > tally.n };
  const context = mostCommon(tally.contexts);
  // Omitted rather than zero when nobody published a window, so a reader can
  // tell "unknown" from a real number.
  if (context !== undefined) entry.c = context;
  const output = mostCommon(tally.outputs);
  if (output !== undefined) entry.o = output;
  caps[key] = entry;
}

const items = Object.keys(caps)
  .sort()
  .map((key) => `  "${key}":${JSON.stringify(caps[key])}`)
  .join(",\n");

/**
 * Whole model lists, per upstream catalogue.
 *
 * `MODEL_CAPABILITIES` answers "what is this one model like"; this answers "what
 * does this plan serve". A plan endpoint is often the one place you cannot ask:
 * Alibaba's Token Plan answers 401 to `/models` with a perfectly good key, so
 * before this the only way to add it was to type every id by hand and let the
 * capability guess fill in the rest.
 *
 * Kept only for the plans a preset points at (`catalog:`), not all 327 upstream
 * entries — the full dump is 720 KB and would ship models nobody here can reach.
 */
const PRESET_CATALOGS = [
  // Region matters: the `-cn` variants are the mainland endpoints our presets
  // point at, and they serve a different set of models from the .com ones.
  "alibaba-coding-plan-cn",
  "alibaba-token-plan-cn",
  "alibaba-cn",
  "zhipuai-coding-plan",
  "zhipuai",
  "zai",
  "deepseek",
];

const catalogs = {};
for (const key of PRESET_CATALOGS) {
  const provider = catalog[key];
  if (!provider) continue;
  const rows = [];
  for (const [id, model] of Object.entries(provider.models ?? {})) {
    const modalities = model?.modalities?.input ?? [];
    const context = Number(model?.limit?.context);
    const output = Number(model?.limit?.output);
    rows.push({
      id,
      name: model?.name || id,
      ...(Number.isFinite(context) && context > 0 ? { contextWindow: Math.round(context) } : {}),
      ...(Number.isFinite(output) && output > 0 ? { maxTokens: Math.round(output) } : {}),
      ...(Boolean(model?.attachment) || modalities.includes("image") || modalities.includes("video")
        ? { vision: true }
        : {}),
      ...(model?.reasoning ? { reasoning: true } : {}),
    });
  }
  rows.sort((a, b) => a.id.localeCompare(b.id));
  catalogs[key] = rows;
}

const catalogItems = Object.entries(catalogs)
  .map(([key, rows]) => `  ${JSON.stringify(key)}: ${JSON.stringify(rows)}`)
  .join(",\n");

const body = `/**
 * Model capabilities, from the models.dev catalogue.
 *
 * Generated — do not edit by hand. Refresh with \`node scripts/update-model-catalog.mjs\`.
 *
 * Why this file exists: a provider's own \`/models\` answer is often only
 * \`{id, object, created, owned_by}\`. Alibaba's Token Plan endpoint is one, and it
 * serves models that read images and models that do not, with nothing in the answer
 * to tell them apart. Guessing from the id gets it wrong in both directions —
 * \`deepseek-v4-pro\` accepts the image part and then says it cannot see one, while
 * \`qwen3.7-plus\` sees it perfectly.
 *
 * Keyed by the bare model name with any provider prefix stripped, so
 * \`qwen-token-plan/qwen3.7-plus\`, \`cline-pass/qwen3.7-plus\` and \`qwen3.7-plus\` all
 * resolve to the same entry.
 *
 *   v  accepts image input
 *   r  accepts a reasoning/thinking mode
 *   c  context window in tokens, when any provider published one
 *
 * \`c\` exists because a provider's \`/models\` answer usually omits it too, and
 * without it the engine falls back to a hardcoded 128k — which is wrong for every
 * 1M model, and quietly makes compaction fire at 12% of the real window.
 *
 * @type {{readonly [model: string]: {{v: boolean, r: boolean}}}}
 */
export const MODEL_CAPABILITIES = Object.freeze({
${items}
});

/**
 * Model lists for the plans a preset points at.
 *
 * Used when the plan's own endpoint will not answer. The list is a snapshot from
 * the same build date as the capabilities above, so it can be stale — but stale
 * ids the user can delete are better than a form with nothing in it and no way to
 * find out what the plan actually serves.
 *
 * @type {{readonly [catalogId: string]: ReadonlyArray<{id: string, name: string, contextWindow?: number, maxTokens?: number, vision?: boolean, reasoning?: boolean}>}}
 */
export const MODEL_CATALOGS = Object.freeze({
${catalogItems}
});

/** Source and size, so a stale copy is visible rather than silent. */
export const MODEL_CAPABILITIES_SOURCE = {
  catalog: "${SOURCE}",
  models: ${Object.keys(caps).length},
  plans: ${Object.keys(catalogs).length},
};
`;

await writeFile(TARGET, body, "utf8");
console.log(`model catalog: ${Object.keys(caps).length} models (${collisions} prefix collisions merged)`);
console.log(`plan catalogs: ${Object.keys(catalogs).map((k) => `${k}(${catalogs[k].length})`).join(", ")}`);
console.log(`written: ${TARGET}`);