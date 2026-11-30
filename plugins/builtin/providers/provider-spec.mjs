import { MODEL_CAPABILITIES, MODEL_CATALOGS } from "./model-caps.mjs";

/**
 * Pure provider-spec helpers shared by the plugin main process, the provider
 * page and unit tests. Keep this module free of Electron and Pi imports.
 */
import {
  isProviderIcon,
  matchProviderBrand,
} from "@wanderpilot/plugin-api/provider-brands";

export const PROTOCOLS = [
  {
    id: "openai-completions",
    label: "OpenAI Chat",
    hint: "Chat Completions wire format. Works with OpenAI, DeepSeek, Kimi, OpenRouter, relays and most local servers.",
  },
  {
    id: "openai-responses",
    label: "OpenAI Responses",
    hint: "The newer /responses API. Use this for endpoints that only expose Responses.",
  },
  {
    id: "anthropic-messages",
    label: "Anthropic Messages",
    hint: "Messages API with x-api-key authentication.",
  },
  {
    id: "google-generative-ai",
    label: "Google Gemini",
    hint: "Google Generative AI models endpoint.",
  },
];

const PROTOCOL_IDS = new Set(PROTOCOLS.map((protocol) => protocol.id));
const RESERVED_IDS = new Set(["workbench"]);
const ID_PATTERN = /^[a-z][a-z0-9._-]{0,63}$/;
const ORIGINS = new Set(["pi", "opencode", "manual"]);

const asString = (value) => (typeof value === "string" ? value.trim() : "");
const asPositiveInt = (value) => {
  const number = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : undefined;
};

/**
 * Token counts read better as "128k" / "1m" than as long digit strings, so the
 * form accepts both. Returns undefined for blank or malformed input, which lets
 * callers fall back to model metadata instead of inventing a number.
 */
export function parseTokenCount(value) {
  if (typeof value === "number") return asPositiveInt(value);
  const text = asString(value).replaceAll(",", "").replaceAll("_", "").replaceAll(" ", "");
  if (!text) return undefined;
  const match = /^(\d+(?:\.\d+)?)([km])?$/i.exec(text);
  if (!match) return undefined;
  const scale = match[2]?.toLowerCase() === "m" ? 1_000_000 : match[2] ? 1000 : 1;
  return asPositiveInt(Math.round(Number.parseFloat(match[1]) * scale));
}

/**
 * Renders a token count the way people quote them: 128k, 1m, 256k.
 *
 * Context windows are powers of two, not round decimals — 262144 and 202752 are
 * 256×1024 and 198×1024. Dividing by 1000 therefore produced a remainder, the
 * function fell through to the raw number, and the chip read "kimi-k2.5 262144"
 * next to "qwen3.5-plus 1m". Both are 262144 and 1000000; only the second happened
 * to be divisible by a thousand.
 *
 * So: scale by 1024 first, and accept the result when it lands close to a whole
 * number. `128k` is a claim about a round number of *kibi*-tokens, which is what
 * every provider actually ships.
 */
export function formatTokenCount(value) {
  const tokens = asPositiveInt(value);
  if (!tokens) return "";

  const round = (scaled) => {
    const nearest = Math.round(scaled);
    // 0.5% is inside the rounding noise of quoting a window in k or m; anything
    // looser starts inventing numbers.
    return Math.abs(scaled - nearest) / nearest < 0.005 ? nearest : undefined;
  };

  // Both conventions, because providers mix them: a context window is usually a
  // power of two (262144 = 256 × 1024) while a max-output limit is often a round
  // decimal (1000000 = 1 × 10⁶). Checking only one of them turned the other into a
  // raw integer, which is how one chip read "1m" and the next read "202752".
  const exact = (size) => {
    const whole = round(tokens / size);
    return whole !== undefined && whole >= 1 ? whole : undefined;
  };
  // Division test first: `128000 / 1000` is exactly 128, while `128000 / 1024` is
  // 125 — the same number quoted two ways, and only one of them is what the
  // provider meant. The tolerance check then picks up the powers of two that no
  // integer division produces (262144 / 1000 is 262.144).
  const pick = (number, size) => {
    if (tokens % number === 0 && tokens / number >= 1) return tokens / number;
    return exact(size);
  };
  // Million first, including fractions: 1.5m reads as a size, 1500k reads as a
  // count. The k branch would otherwise swallow it, since 1500000 divides by 1000.
  const millions = pick(1_000_000, 1024 * 1024);
  if (millions !== undefined) return `${millions}m`;
  if (tokens >= 1_000_000) {
    const fractional = Math.round((tokens / 1_000_000) * 10) / 10;
    if (fractional >= 1) return `${fractional}m`;
  }

  const thousands = pick(1000, 1024);
  if (thousands !== undefined) return `${thousands}k`;
  return String(tokens);
}

const VISION_PATTERNS = [
  /gpt-4o/,
  /gpt-4\.1/,
  /gpt-4-vision/,
  /gpt-5/,
  /^o[34]/,
  /claude-(3|4|sonnet|opus|haiku)/,
  /gemini/,
  /qwen.*vl/,
  /qwen2\.5-vl/,
  /llava/,
  /pixtral/,
  /internvl/,
  /glm-4v/,
  /grok.*vision/,
  /deepseek.*vl/,
  /vision/,
  /^vl-/,
];

const REASONING_PATTERNS = [
  /^o[134]/,
  /o3-/,
  /o4-/,
  /reasoner/,
  /reasoning/,
  /thinking/,
  /deepseek-r1/,
  /qwq/,
  /glm-z1/,
  /magistral/,
];

/**
 * Best-effort capability inference for providers that do not publish model
 * metadata. Explicit API metadata always wins in `normalizeModel`.
 */
export function inferModelCapabilities(id) {
  const lower = String(id ?? "").toLowerCase();
  // The catalogue names the model, so it is right about models whose id says
  // nothing — and it is the only source that is right about `deepseek-v4-pro`,
  // which accepts an image part and then reports that it cannot see one.
  // Providers prefix the same model differently (`qwen-token-plan/glm-5.3`,
  // `z-ai/glm-5.3`), so the lookup uses the last segment.
  const known = MODEL_CAPABILITIES[lower.split("/").pop() ?? lower];
  if (known) {
    return { input: known.v ? ["text", "image"] : ["text"], reasoning: known.r };
  }
  const vision = VISION_PATTERNS.some((pattern) => pattern.test(lower));
  const reasoning = REASONING_PATTERNS.some((pattern) => pattern.test(lower));
  return {
    input: vision ? ["text", "image"] : ["text"],
    reasoning,
  };
}

/**
 * The context window the catalogue knows for this model id, if any.
 *
 * Separate from `inferModelCapabilities` because it answers a different question
 * and has a different kind of answer — a number rather than two booleans — so the
 * call sites need to decide independently whether unknown is acceptable.
 *
 * This is the last resort before a hardcoded default. A provider's `/models`
 * response usually omits the window entirely; without this, a 1M model inherits
 * 128k and the context meter reports "full" at 12%, which also makes compaction
 * fire early on every long conversation.
 */
export function catalogContextWindow(id) {
  const lower = String(id ?? "").toLowerCase();
  const known = MODEL_CAPABILITIES[lower.split("/").pop() ?? lower];
  return typeof known?.c === "number" ? known.c : undefined;
}

/** The output cap the catalogue knows for this model id, if any. */
export function catalogMaxTokens(id) {
  const lower = String(id ?? "").toLowerCase();
  const known = MODEL_CAPABILITIES[lower.split("/").pop() ?? lower];
  return typeof known?.o === "number" ? known.o : undefined;
}

/**
 * The models a plan serves, according to the bundled catalogue.
 *
 * This is the answer for a plan whose endpoint will not list its own models —
 * Alibaba's Token Plan answers 401 to `/models` even with a valid key, so without
 * this the only way to add it was to type 27 ids by hand.
 *
 * Returns a fresh copy so a caller filling in a form cannot mutate the frozen
 * snapshot for every other caller in the process.
 */
export function catalogModels(catalogId) {
  const rows = MODEL_CATALOGS[String(catalogId ?? "")];
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => ({ ...row }));
}

/** Whether a preset's catalogue is bundled, i.e. it can be offered without the endpoint. */
export function hasCatalog(catalogId) {
  return Array.isArray(MODEL_CATALOGS[String(catalogId ?? "")]);
}

export { isProviderIcon };

/** Picks a brand mark from the name / id first, then the endpoint. */
export function defaultProviderIcon(name, api, baseUrl, id) {
  return matchProviderBrand({ name, api, baseUrl, id }) ?? "generic";
}

export function slugify(value) {
  const slug = asString(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "provider";
}

export function parseModelIds(value) {
  const list = Array.isArray(value) ? value : String(value ?? "").split(/[\n,]+/);
  const seen = new Set();
  const ids = [];
  for (const item of list) {
    const id = asString(item);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

/**
 * Reads one field from a `/models` entry, accepting every spelling in the wild.
 *
 * The OpenAI shape is `{ id }`; gateways in front of it publish capabilities under
 * their own names and no two agree. Reading only one spelling meant a gateway that
 * said `modalities.input: ["text","image","video"]` and `reasoning: true` arrived
 * as a bare id, and every capability was guessed from the model's name.
 */
const pick = (raw, ...keys) => {
  for (const key of keys) {
    const value = key.split(".").reduce((node, part) => node?.[part], raw);
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
};

/** Input modalities under either spelling, as the app's `input` array. */
function readModalities(raw) {
  const declared = pick(raw, "input", "modalities.input");
  if (!Array.isArray(declared)) return undefined;
  const kept = declared.filter((item) => item === "text" || item === "image");
  return kept.length ? [...new Set(["text", ...kept])] : undefined;
}

function normalizeModel(raw, defaults) {
  if (typeof raw === "string") {
    const id = raw.trim();
    if (!id) return undefined;
    const inferred = inferModelCapabilities(id);
    return {
      id,
      name: id,
      reasoning: defaults.reasoning || inferred.reasoning,
      input:
        defaults.input.includes("image") || inferred.input.includes("image")
          ? ["text", "image"]
          : ["text"],
      // A bare id carries no metadata at all, so the catalogue is the only thing
      // that can say how large this model's window is — or how long an answer it
      // can give. Leaving the output cap to the form's default meant every
      // hand-typed id inherited 8192, including models that answer 384k.
      contextWindow: defaults.contextWindow ?? catalogContextWindow(id),
      maxTokens: defaults.maxTokens ?? catalogMaxTokens(id),
    };
  }
  if (!raw || typeof raw !== "object") return undefined;
  const id = asString(raw.id);
  if (!id) return undefined;
  const inferred = inferModelCapabilities(id);
  // Only what the endpoint actually said. A stored `input: ["text"]` used to be
  // read back as an explicit answer, which froze a guess: five Alibaba models kept
  // "text only, no reasoning" long after the catalogue knew better, because the
  // saved value shadowed the inference on every load.
  // A stored value only wins when it claims *more* than the inference does.
  //
  // The old rule was "stored wins", which froze the first guess forever: five
  // Alibaba models were saved as text-only before the catalogue existed and kept
  // that even once it knew better. A stored value that is identical to, or weaker
  // than, the inference carries no information — it is that earlier guess, written
  // down. One that claims an extra modality, or reasoning when the inference says
  // none, is a real observation and is kept.
  const storedInput = readModalities(raw);
  const explicitInput = storedInput?.includes("image") && !inferred.input.includes("image") ? storedInput : undefined;
  const rawReasoning = pick(raw, "reasoning", "capabilities.reasoning");
  const explicitReasoning = rawReasoning === true && !inferred.reasoning ? true : undefined;
  return {
    id,
    name: asString(pick(raw, "display_name", "name")) || id,
    // The inference is re-derived on every read, so improving the catalogue
    // reaches providers that were added months ago without a re-probe.
    reasoning: explicitReasoning ?? (inferred.reasoning || defaults.reasoning),
    input: explicitInput ?? (inferred.input.includes("image") || defaults.input.includes("image")
      ? ["text", "image"]
      : ["text"]),
    // Three sources, in order of authority: what the endpoint said, what the
    // provider entry declares, then the bundled catalogue. The catalogue matters
    // here because the endpoint that most needs help — Alibaba's Token Plan —
    // answers `/models` with nothing but `{id, object, created, owned_by}`.
    contextWindow:
      parseTokenCount(pick(raw, "context_length", "context_window", "contextWindow")) ??
      defaults.contextWindow ??
      catalogContextWindow(id),
    maxTokens:
      parseTokenCount(pick(raw, "max_output_tokens", "maxTokens")) ?? defaults.maxTokens,
    // Dropped here would mean pricing parsed from a probe never reaches the
    // engine, and every turn bills as zero.
    // `pricing` is what a gateway publishes (per-token, named prompt/completion);
    // `cost` is what we store (per-million, named input/output). Reading only the
    // stored name meant the price arrived with every /models answer and was dropped
    // on the floor, so every turn billed as zero.
    ...(normalizeCost(toCost(raw.pricing) ?? raw.cost)
      ? { cost: normalizeCost(toCost(raw.pricing) ?? raw.cost) }
      : {}),
  };
}

/**
 * Normalizes one provider as stored by the plugin. Returns errors instead of
 * throwing so the UI can point at the exact field.
 */
export function normalizeProvider(raw, { requireModels = true } = {}) {
  const errors = [];
  if (!raw || typeof raw !== "object") {
    return { errors: ["Provider must be an object."] };
  }
  const id = asString(raw.id) || slugify(raw.name);
  const name = asString(raw.name) || id;
  const api = asString(raw.api) || "openai-completions";
  const baseUrl = asString(raw.baseUrl).replace(/\/+$/, "");
  const apiKey = asString(raw.apiKey);
  const origin = ORIGINS.has(raw.origin) ? raw.origin : undefined;
  const icon = isProviderIcon(raw.icon)
    ? raw.icon
    : defaultProviderIcon(name || id, api, baseUrl, id);

  if (!ID_PATTERN.test(id)) {
    errors.push("Provider id must start with a letter and use lowercase letters, digits, dots, dashes or underscores.");
  }
  if (RESERVED_IDS.has(id)) {
    errors.push(`Provider id "${id}" is reserved by the system gateway.`);
  }
  if (!PROTOCOL_IDS.has(api)) {
    errors.push("Choose one of the supported protocols.");
  }
  if (!name) errors.push("Name is required.");
  if (!baseUrl) {
    errors.push("Base URL is required.");
  } else {
    try {
      const url = new URL(baseUrl);
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        errors.push("Base URL must use http or https.");
      }
    } catch {
      errors.push("Base URL is not a valid URL.");
    }
  }

  const defaults = {
    reasoning: raw.reasoning === true,
    input: raw.supportsImages === true ? ["text", "image"] : ["text"],
    // Left undefined on purpose: the engine prefers the context length a known
    // model already declares and only falls back to 128k/8k for ids it cannot
    // resolve, so a blank default never clobbers real model metadata.
    contextWindow: parseTokenCount(raw.contextWindow),
    maxTokens: parseTokenCount(raw.maxTokens),
  };
  const rawModels = Array.isArray(raw.models) ? raw.models : parseModelIds(raw.modelIds);
  const seen = new Set();
  const models = [];
  for (const item of rawModels) {
    const model = normalizeModel(item, defaults);
    if (!model || seen.has(model.id)) continue;
    seen.add(model.id);
    models.push(model);
  }
  if (requireModels && models.length === 0) errors.push("Add at least one model id.");

  if (errors.length > 0) return { errors };
  return {
    errors: [],
    provider: {
      id,
      name,
      api,
      baseUrl,
      apiKey,
      icon,
      models,
      enabled: raw.enabled !== false,
      ...(origin ? { origin } : {}),
      // Kept so a preset list stays marked as a fallback after a round trip
      // through the store. Dropping it made the flag meaningless past the first
      // save: the list then read as hand-written and a probe stopped replacing
      // it, leaving retired model ids in the picker for good.
      ...(raw.modelsFromPreset === true ? { modelsFromPreset: true } : {}),
    },
  };
}

/** Reads a store value and returns valid providers, dropping broken entries. */
/**
 * Reads the stored list.
 *
 * `requireModels: false` on purpose. A provider whose list comes from its endpoint
 * is saved with none until the endpoint answers, and storing one is not the same
 * as asking for a valid one — the validation belongs on the write path, where a
 * user typed something. With the default, every model-less provider was dropped
 * on the way *out* of the store: saving returned `ok`, the row never appeared, and
 * the only trace was a record nobody could see.
 */
export function normalizeProviders(value) {
  const rawList = Array.isArray(value)
    ? value
    : Array.isArray(value?.providers)
      ? value.providers
      : [];
  const seen = new Set();
  const providers = [];
  for (const raw of rawList) {
    const result = normalizeProvider(raw, { requireModels: false });
    if (!result.provider || seen.has(result.provider.id)) continue;
    seen.add(result.provider.id);
    providers.push(result.provider);
  }
  return providers;
}

export function providerToContribution(provider) {
  const contribution = {
    id: provider.id,
    name: provider.name,
    baseUrl: provider.baseUrl,
    api: provider.api,
    models: provider.models.map((model) => ({
      id: model.id,
      name: model.name,
      reasoning: model.reasoning,
      input: model.input,
      contextWindow: model.contextWindow,
      maxTokens: model.maxTokens,
      // The engine reads cost off the contribution; leaving it out here means
      // the pricing a probe just discovered is silently discarded.
      ...(model.cost ? { cost: model.cost } : {}),
    })),
  };
  if (provider.apiKey) contribution.apiKey = provider.apiKey;
  return contribution;
}

export function modelsEndpoint(provider) {
  const base = provider.baseUrl.replace(/\/+$/, "");
  return `${base}/models`;
}

function probeHeaders(provider) {
  const key = asString(provider.apiKey);
  if (provider.api === "anthropic-messages") {
    return {
      "anthropic-version": "2023-06-01",
      ...(key ? { "x-api-key": key } : {}),
    };
  }
  if (provider.api === "google-generative-ai") {
    return key ? { "x-goog-api-key": key } : {};
  }
  return key ? { Authorization: `Bearer ${key}` } : {};
}

const asStringList = (value) =>
  Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];

/**
 * Converts a gateway's per-token `pricing` block into the engine's cost shape.
 *
 * Exported for tests. Returns undefined when nothing usable is present, so the
 * caller omits `cost` rather than reporting every turn as free.
 */
export function toCost(pricing) {
  if (!pricing || typeof pricing !== "object") return undefined;
  // Gateways serialize these either way — magpie sends strings, other endpoints
  // send numbers — and rejecting strings silently drops every price.
  const rate = (value) => {
    const n = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""));
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  };
  const input = rate(pricing.prompt);
  const output = rate(pricing.completion);
  const cacheRead = rate(pricing.input_cache_read);
  const cacheWrite = rate(pricing.input_cache_write);
  if (input === undefined && output === undefined) return undefined;
  // Per token → per million, which is what the engine expects. Rounded to six
  // decimals: 0.0000004 * 1e6 is 0.39999999999999997 in binary floating point, and
  // that is the string the settings form would have shown.
  const perMillion = (value) =>
    value === undefined ? 0 : Math.round(value * 1_000_000 * 1e6) / 1e6;
  return {
    input: perMillion(input),
    output: perMillion(output),
    cacheRead: perMillion(cacheRead),
    cacheWrite: perMillion(cacheWrite),
  };
}

/** Keeps a stored cost only when it is shaped like one. */
function normalizeCost(value) {
  if (!value || typeof value !== "object") return undefined;
  const rate = (n) => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : undefined);
  const input = rate(value.input);
  const output = rate(value.output);
  if (input === undefined && output === undefined) return undefined;
  return {
    input: input ?? 0,
    output: output ?? 0,
    cacheRead: rate(value.cacheRead) ?? 0,
    cacheWrite: rate(value.cacheWrite) ?? 0,
  };
}

function extractModelDetails(body, api) {
  if (!body || typeof body !== "object") return [];
  const data =
    api === "google-generative-ai" && Array.isArray(body.models)
      ? body.models
      : Array.isArray(body.data)
        ? body.data
        : Array.isArray(body.models)
          ? body.models
          : [];
  const details = [];
  for (const model of data) {
    if (!model || typeof model !== "object") continue;
    const rawId =
      api === "google-generative-ai"
        ? typeof model.name === "string"
          ? model.name.replace(/^models\//, "")
          : ""
        : typeof model.id === "string"
          ? model.id
          : typeof model.name === "string"
            ? model.name
            : "";
    const id = rawId.trim();
    if (!id) continue;
    const modalities = [
      ...asStringList(model.architecture?.input_modalities),
      ...asStringList(model.input_modalities),
      ...asStringList(model.capabilities?.input_modalities),
      ...asStringList(model.modalities?.input),
    ];
    const vision = modalities.includes("image");
    const reasoning =
      model.reasoning === true ||
      model.capabilities?.reasoning === true ||
      asStringList(model.supported_parameters).some(
        (item) => item === "reasoning" || item === "reasoning_effort",
      );
    const detail = {
      id,
      name:
        typeof model.display_name === "string"
          ? model.display_name
          : typeof model.displayName === "string"
            ? model.displayName
            : typeof model.name === "string" && api !== "google-generative-ai"
              ? model.name
              : id,
    };
    if (vision) detail.input = ["text", "image"];
    if (reasoning) detail.reasoning = true;
    const contextWindow = asPositiveInt(
      model.context_length ?? model.contextWindow ?? model.inputTokenLimit,
    );
    if (contextWindow) detail.contextWindow = contextWindow;
    const maxTokens = asPositiveInt(
      model.top_provider?.max_completion_tokens ??
        model.max_output_tokens ??
        model.outputTokenLimit ??
        model.maxTokens,
    );
    if (maxTokens) detail.maxTokens = maxTokens;
    // Pricing comes from gateways that publish it (magpie does, per token). The
    // engine's cost fields are per *million* tokens — pi divides by 1e6 when it
    // bills — so a value passed through unchanged undercounts by six orders of
    // magnitude. Only emitted when at least one rate is usable: a provider with
    // no pricing must not look free.
    const cost = toCost(model.pricing);
    if (cost) detail.cost = cost;
    details.push(detail);
  }
  return details;
}

/**
 * Probes the provider's model catalog. Never includes the key in the result.
 * `fetchImpl` is injectable so tests can assert request shape without network.
 */
/**
 * Compares each saved model list against what the endpoint reported.
 *
 * Kept separate from the command so the rule has a name and a test: a probe
 * reports, it does not decide. `probeProvider` returns bare model ids, not
 * records — reading `.id` off a string yields undefined, which is how this
 * first went wrong.
 */
export function modelDrift(providers, liveById) {
  return providers
    .filter((provider) => liveById.has(provider.id))
    .map((provider) => {
      const saved = new Set((provider.models ?? []).map((model) => model.id));
      const liveIds = new Set(liveById.get(provider.id) ?? []);
      return {
        id: provider.id,
        added: [...liveIds].filter((id) => !saved.has(id)),
        removed: [...saved].filter((id) => !liveIds.has(id)),
      };
    });
}

export async function probeProvider(provider, fetchImpl = fetch) {
  let response;
  try {
    response = await fetchImpl(modelsEndpoint(provider), {
      headers: probeHeaders(provider),
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      models: [],
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: `Endpoint answered ${response.status} ${response.statusText}`.trim(),
      models: [],
    };
  }
  let body;
  try {
    body = await response.json();
  } catch {
    return { ok: false, status: response.status, message: "Response is not JSON.", models: [] };
  }
  const details = extractModelDetails(body, provider.api);
  const models = parseModelIds(details.map((model) => model.id));
  return {
    ok: true,
    status: response.status,
    message: models.length ? `${models.length} models` : "Connected, but no models were listed.",
    models,
    details,
  };
}
