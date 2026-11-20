const SECRET_KEY = "apiKey";
/** The local gateway accepts any bearer token, so a fresh install still works. */
const LOCAL_DEFAULT_KEY = "magpie";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "0.0.0.0", "[::1]", "::1"]);

const gatewayUrl = () =>
  process.env.WANDERPILOT_GATEWAY_URL ||
  process.env.OPENAI_BASE_URL ||
  "http://127.0.0.1:3425/v1";

const envKey = () =>
  (process.env.WANDERPILOT_GATEWAY_KEY || process.env.OPENAI_API_KEY || "").trim();

/** A slow gateway may not delay the rest of startup past this. */
const REGISTER_DEADLINE_MS = 4000;

/**
 * Resolves with `promise`, or rejects after `ms`. Registration that misses the
 * deadline is not retried: the provider stays unregistered rather than landing
 * after the engine's snapshot, where it would be dropped anyway.
 */
function withDeadline(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

const perToken = (value) => {
  const n = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/**
 * Maps the gateway's `pricing` block onto the engine's cost shape.
 *
 * **The engine's `cost` fields are per million tokens, not per token.** Pi
 * divides by 1e6 internally (`(rates.input / 1000000) * usage.input`), so
 * passing the gateway's per-token price straight through undercounts by six
 * orders of magnitude — a $0.003 turn records as $3e-9. The payload's
 * `0.00000015` is therefore multiplied back up to `0.15`.
 *
 * Returns undefined when no field is usable, so the caller can omit `cost`
 * entirely rather than registering the provider as free.
 */
export function toCost(pricing) {
  if (!pricing || typeof pricing !== "object") return undefined;
  const input = perToken(pricing.prompt);
  const output = perToken(pricing.completion);
  const cacheRead = perToken(pricing.input_cache_read);
  const cacheWrite = perToken(pricing.input_cache_write);
  if (input === undefined && output === undefined) return undefined;
  /** Per-token → per-million, which is what the engine expects. */
  const perMillion = (value) => (value === undefined ? 0 : value * 1_000_000);
  return {
    input: perMillion(input),
    output: perMillion(output),
    cacheRead: perMillion(cacheRead),
    cacheWrite: perMillion(cacheWrite),
  };
}

const isLoopback = (url) => {
  try {
    return LOOPBACK_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
};

/**
 * Credential precedence: environment → saved key → local default. A remote
 * gateway without any of them stays `missing` and the UI offers the entry.
 */
export function resolveGatewayCredentials({ environment, saved, baseUrl }) {
  const env = (environment ?? "").trim();
  if (env) return { apiKey: env, source: "env", configured: true };
  const stored = (saved ?? "").trim();
  if (stored) return { apiKey: stored, source: "stored", configured: true };
  if (isLoopback(baseUrl)) {
    return { apiKey: LOCAL_DEFAULT_KEY, source: "local", configured: true };
  }
  return { apiKey: "", source: "missing", configured: false };
}

/**
 * The bundled gateway is the developer endpoint (127.0.0.1:3425): a shipped
 * install does not run it and must start with no providers at all so the
 * onboarding guide can ask for a real one. An explicit gateway URL keeps it
 * available for advanced users and CI.
 */
export function shouldRegisterBundledGateway({ packaged, explicitUrl }) {
  return !packaged || Boolean(explicitUrl);
}

export async function activate(ctx) {
  const baseUrl = gatewayUrl();
  const bundledGateway = shouldRegisterBundledGateway({
    packaged: process.defaultApp !== true,
    explicitUrl: Boolean(
      process.env.WANDERPILOT_GATEWAY_URL || process.env.OPENAI_BASE_URL,
    ),
  });
  let saved = "";
  try {
    saved = (await ctx.secrets.get(SECRET_KEY)) ?? "";
  } catch {
    // A locked keychain must not break model registration; treat it as unset.
    saved = "";
  }

  /**
   * Dynamically fetch models from the magpie gateway's /models endpoint.
   * Returns an empty array if the gateway is not available.
   */
  const fetchModels = async () => {
    try {
      const credentials = resolveGatewayCredentials({
        environment: envKey(),
        saved,
        baseUrl,
      });
      const response = await fetch(`${baseUrl}/models`, {
        headers: {
          Authorization: `Bearer ${credentials.apiKey}`,
        },
      });
      if (!response.ok) return [];
      const data = await response.json();
      // OpenAI-compatible /models returns { data: [...] }
      const models = Array.isArray(data.data) ? data.data : [];
      return models.map((model) => ({
        id: model.id,
        name: model.display_name || model.id,
        reasoning: model.reasoning === true,
        input: model.modalities?.input?.includes("image")
          ? ["text", "image"]
          : ["text"],
        contextWindow: model.context_window || model.context_length || 128000,
        maxTokens: model.max_output_tokens || 4096,
        // The gateway publishes per-token prices; without them the engine
        // records every turn as costing 0 and the usage page has nothing to
        // show. Values are strings in the payload, and a missing key must stay
        // undefined rather than becoming 0 — 0 would read as "this is free".
        ...(toCost(model.pricing) ? { cost: toCost(model.pricing) } : {}),
      }));
    } catch {
      // Gateway not available, return empty list
      return [];
    }
  };

  const register = async () => {
    if (!bundledGateway) return;
    const credentials = resolveGatewayCredentials({
      environment: envKey(),
      saved,
      baseUrl,
    });
    // Fetch models dynamically from the magpie gateway
    const models = await fetchModels();
    ctx.agent.registerProvider({
      id: "magpie",
      name: "Magpie",
      baseUrl,
      apiKey: credentials.apiKey,
      api: "openai-completions",
      models,
    });
    return { baseUrl, ...credentials };
  };

  // Never expose the resolved key: the renderer only needs where it came from.
  const publicStatus = () => {
    if (!bundledGateway) return { baseUrl, configured: false, source: "missing" };
    const { source, configured } = resolveGatewayCredentials({
      environment: envKey(),
      saved,
      baseUrl,
    });
    return { baseUrl, configured, source };
  };
  /**
   * Activation must not return before the provider is registered.
   *
   * The engine snapshots `getAgentContributions().providers` once when it binds
   * extensions, so a provider registered after that snapshot is dropped and
   * never re-read — the whole gateway silently disappears from the model
   * list until something calls `models.credentials.save`. That is what the
   * "gateway models missing after startup" report always was.
   *
   * It still must not hang boot on an unreachable gateway, so the wait is
   * bounded: a timeout registers the provider with whatever models it has.
   */
  await withDeadline(register(), REGISTER_DEADLINE_MS).catch((error) => {
    console.error("Failed to register magpie provider:", error);
  });
  let status = publicStatus();

  ctx.commands.handle("models.compact", async ({ args }) => {
    try {
      const context = await ctx.services.agent.compact(args || undefined);
      const used =
        typeof context.tokens === "number" ? `${Math.round(context.tokens / 1000)}k` : "unknown";
      ctx.notify(`Context compacted · ${used} tokens in use`, "success");
    } catch (error) {
      ctx.notify(String(error instanceof Error ? error.message : error), "warning");
    }
    return { refresh: true };
  });

  ctx.commands.handle("models.credentials", async () => ({ data: status }));

  ctx.commands.handle("models.credentials.save", async ({ args }) => {
    let apiKey = "";
    try {
      apiKey = String(JSON.parse(args || "{}").apiKey ?? "").trim();
    } catch {
      return { data: { ...status, error: "Invalid credentials payload." } };
    }
    if (apiKey) await ctx.secrets.set(SECRET_KEY, apiKey);
    else await ctx.secrets.delete(SECRET_KEY);
    saved = apiKey;
    await register();
    status = publicStatus();
    // Existing sessions keep the old client until their provider is refreshed.
    ctx.agent.refreshProviders();
    return { data: status };
  });

  ctx.commands.handle("models.refresh", async () => {
    await register();
    status = publicStatus();
    ctx.agent.refreshProviders();
    return { data: status };
  });
}
