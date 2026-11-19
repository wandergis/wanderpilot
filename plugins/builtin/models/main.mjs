const SECRET_KEY = "apiKey";
/** The local gateway accepts any bearer token, so a fresh install still works. */
const LOCAL_DEFAULT_KEY = "magpie";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "0.0.0.0", "[::1]", "::1"]);

const gatewayUrl = () =>
  process.env.PI_WORKBENCH_GATEWAY_URL ||
  process.env.OPENAI_BASE_URL ||
  "http://127.0.0.1:3425/v1";

const envKey = () =>
  (process.env.PI_WORKBENCH_GATEWAY_KEY || process.env.OPENAI_API_KEY || "").trim();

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
      process.env.PI_WORKBENCH_GATEWAY_URL || process.env.OPENAI_BASE_URL,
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
   * Dynamically fetch models from the gateway's /models endpoint.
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
    // Fetch models dynamically from the gateway
    const models = await fetchModels();
    ctx.agent.registerProvider({
      id: "workbench",
      name: "Workbench Gateway",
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
  // Register provider on startup (async, but we don't block activation)
  register().catch((error) => {
    console.error("Failed to register workbench provider:", error);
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
