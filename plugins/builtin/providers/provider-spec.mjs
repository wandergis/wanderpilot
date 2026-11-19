/**
 * Pure provider-spec helpers shared by the plugin main process, the provider
 * page and unit tests. Keep this module free of Electron and Pi imports.
 */
import {
  isProviderIcon,
  matchProviderBrand,
} from "@pi-workbench/plugin-api/provider-brands";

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

/** Renders tokens the way people type them: 128k, 1m, or a raw count. */
export function formatTokenCount(value) {
  const tokens = asPositiveInt(value);
  if (!tokens) return "";
  if (tokens % 1_000_000 === 0) return `${tokens / 1_000_000}m`;
  if (tokens >= 1_000_000 && tokens % 100_000 === 0) return `${(tokens / 1_000_000).toFixed(1)}m`;
  if (tokens % 1000 === 0) return `${tokens / 1000}k`;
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
  const vision = VISION_PATTERNS.some((pattern) => pattern.test(lower));
  const reasoning = REASONING_PATTERNS.some((pattern) => pattern.test(lower));
  return {
    input: vision ? ["text", "image"] : ["text"],
    reasoning,
  };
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
      contextWindow: defaults.contextWindow,
      maxTokens: defaults.maxTokens,
    };
  }
  if (!raw || typeof raw !== "object") return undefined;
  const id = asString(raw.id);
  if (!id) return undefined;
  const inferred = inferModelCapabilities(id);
  const explicitInput = Array.isArray(raw.input)
    ? raw.input.filter((item) => item === "text" || item === "image")
    : undefined;
  const inferredInput = inferred.input.includes("image") || defaults.input.includes("image");
  return {
    id,
    name: asString(raw.name) || id,
    reasoning:
      typeof raw.reasoning === "boolean"
        ? raw.reasoning
        : inferred.reasoning || defaults.reasoning,
    input: explicitInput ?? (inferredInput ? ["text", "image"] : ["text"]),
    contextWindow: parseTokenCount(raw.contextWindow) ?? defaults.contextWindow,
    maxTokens: parseTokenCount(raw.maxTokens) ?? defaults.maxTokens,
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
    },
  };
}

/** Reads a store value and returns valid providers, dropping broken entries. */
export function normalizeProviders(value) {
  const rawList = Array.isArray(value)
    ? value
    : Array.isArray(value?.providers)
      ? value.providers
      : [];
  const seen = new Set();
  const providers = [];
  for (const raw of rawList) {
    const result = normalizeProvider(raw);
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
    details.push(detail);
  }
  return details;
}

/**
 * Probes the provider's model catalog. Never includes the key in the result.
 * `fetchImpl` is injectable so tests can assert request shape without network.
 */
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
