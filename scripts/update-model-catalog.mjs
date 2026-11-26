#!/usr/bin/env node
/**
 * Refreshes the embedded model-capability catalogue from models.dev.
 *
 * Run before a release. The file it writes is bundled into the app, so it has to
 * work with no network: a provider's own `/models` answer often carries no
 * capabilities at all, and this is the fallback for exactly that case.
 *
 * The full catalogue is 6.9 MB. Only two booleans per model are kept, which is
 * 120 KB and answers the only questions the UI asks.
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
    const entry = {
      v: Boolean(model?.attachment) || modalities.includes("image") || modalities.includes("video"),
      r: Boolean(model?.reasoning),
    };
    // Keyed by the bare name: the same model appears as `qwen3.7-plus`,
    // `cline-pass/qwen3.7-plus` and with other prefixes.
    const key = String(id).split("/").pop().toLowerCase();
    const tally = votes.get(key) ?? { v: 0, n: 0, r: 0 };
    tally.v += entry.v ? 1 : 0;
    tally.r += entry.r ? 1 : 0;
    tally.n += 1;
    if (tally.n === 2) collisions += 1;
    votes.set(key, tally);
  }
}

const caps = {};
for (const [key, tally] of votes) {
  // Strict majority, and a tie counts as "no": a wrong yes draws a glyph that
  // lies about what the model does, a wrong no only leaves it out.
  caps[key] = { v: tally.v * 2 > tally.n, r: tally.r * 2 > tally.n };
}

const items = Object.keys(caps)
  .sort()
  .map((key) => `  "${key}":${JSON.stringify(caps[key])}`)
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
 *
 * @type {{readonly [model: string]: {{v: boolean, r: boolean}}}}
 */
export const MODEL_CAPABILITIES = Object.freeze({
${items}
});

/** Source and size, so a stale copy is visible rather than silent. */
export const MODEL_CAPABILITIES_SOURCE = {
  catalog: "${SOURCE}",
  models: ${Object.keys(caps).length},
};
`;

await writeFile(TARGET, body, "utf8");
console.log(`model catalog: ${Object.keys(caps).length} models (${collisions} prefix collisions merged)`);
console.log(`written: ${TARGET}`);