import { describe, expect, it, vi } from "vitest";
import {
  catalogContextWindow,
  defaultProviderIcon,
  formatTokenCount,
  inferModelCapabilities,
  modelDrift,
  modelsEndpoint,
  normalizeProvider,
  normalizeProviders,
  parseModelIds,
  parseTokenCount,
  probeProvider,
  toCost,
  providerToContribution,
  slugify,
} from "./provider-spec.mjs";

const valid = {
  id: "deepseek",
  name: "DeepSeek",
  api: "openai-completions",
  baseUrl: "https://api.deepseek.com/v1/",
  apiKey: "sk-test",
  modelIds: "deepseek-chat, deepseek-reasoner",
  contextWindow: 128000,
  maxTokens: 8192,
  reasoning: true,
  supportsImages: false,
};

describe("provider spec", () => {
  /**
   * A provider that has no models yet is still a provider.
   *
   * Its list may be waiting on an endpoint. The write path is allowed to store
   * one, so the read path has to return it — otherwise `save` answered `ok`,
   * nothing appeared in the list, and the record sat in the store invisible.
   */
  it("keeps a model-less provider on read, since saving one is allowed", () => {
    const stored = {
      providers: [
        { id: "gw", name: "Gateway", api: "openai-completions", baseUrl: "http://127.0.0.1:1/v1", models: [] },
        {
          id: "full",
          name: "Full",
          api: "openai-completions",
          baseUrl: "https://example.invalid/v1",
          models: [{ id: "m", name: "M" }],
        },
      ],
    };
    const list = normalizeProviders(stored);
    expect(list.map((provider: { id: string }) => provider.id)).toEqual(["gw", "full"]);
  });

  it("reads token counts with k/m suffixes", () => {
    expect(parseTokenCount("128k")).toBe(128_000);
    expect(parseTokenCount("1M")).toBe(1_000_000);
    expect(parseTokenCount(" 1.5m ")).toBe(1_500_000);
    expect(parseTokenCount("1_000_000")).toBe(1_000_000);
    expect(parseTokenCount("64000")).toBe(64_000);
    expect(parseTokenCount("")).toBeUndefined();
    expect(parseTokenCount("lots")).toBeUndefined();
    expect(parseTokenCount("0")).toBeUndefined();
  });

  it("formats token counts for the form", () => {
    expect(formatTokenCount(128_000)).toBe("128k");
    expect(formatTokenCount(1_000_000)).toBe("1m");
    expect(formatTokenCount(1_500_000)).toBe("1.5m");
    // 8192 is 8 × 1024. It used to print as a raw integer because only decimal
    // divisions were recognised, which is the same reason 262144 did.
    expect(formatTokenCount(8192)).toBe("8k");
    expect(formatTokenCount(undefined)).toBe("");
  });

  it("accepts suffixed limits and per-model overrides", () => {
    const result = normalizeProvider({
      ...valid,
      contextWindow: "256k",
      maxTokens: "32k",
      models: [
        { id: "deepseek-chat", contextWindow: "1m", maxTokens: "64k" },
        { id: "deepseek-reasoner" },
      ],
    });
    expect(result.errors).toEqual([]);
    expect(result.provider.models[0]).toMatchObject({
      contextWindow: 1_000_000,
      maxTokens: 64_000,
    });
    expect(result.provider.models[1]).toMatchObject({
      contextWindow: 256_000,
      maxTokens: 32_000,
    });
  });

  it("normalizes a provider and expands model ids", () => {
    const result = normalizeProvider(valid);
    expect(result.errors).toEqual([]);
    expect(result.provider).toMatchObject({
      id: "deepseek",
      baseUrl: "https://api.deepseek.com/v1",
      apiKey: "sk-test",
      enabled: true,
    });
    expect(result.provider.origin).toBeUndefined();
    expect(result.provider.models).toHaveLength(2);
    expect(result.provider.models[0]).toMatchObject({
      id: "deepseek-chat",
      name: "deepseek-chat",
      reasoning: true,
      input: ["text"],
      contextWindow: 128000,
      maxTokens: 8192,
    });
  });

  it("keeps import provenance and ignores unknown origins", () => {
    expect(normalizeProvider({ ...valid, origin: "pi" }).provider).toMatchObject({
      id: "deepseek",
      origin: "pi",
    });
    expect(normalizeProvider({ ...valid, origin: "opencode" }).provider).toMatchObject({
      origin: "opencode",
    });
    expect(normalizeProvider({ ...valid, origin: "elsewhere" }).provider?.origin).toBeUndefined();
  });

  it("rejects reserved ids, bad urls and empty model lists", () => {
    expect(normalizeProvider({ ...valid, id: "workbench" }).errors.join(" ")).toContain(
      "reserved",
    );
    expect(normalizeProvider({ ...valid, baseUrl: "ftp://example.com" }).errors.join(" ")).toContain(
      "http",
    );
    expect(normalizeProvider({ ...valid, baseUrl: "not a url" }).errors.join(" ")).toContain(
      "valid URL",
    );
    expect(normalizeProvider({ ...valid, modelIds: "" }).errors.join(" ")).toContain(
      "at least one model",
    );
    expect(normalizeProvider({ ...valid, api: "unknown-api" }).errors.join(" ")).toContain(
      "supported protocols",
    );
  });

  it("keeps a model's own context window ahead of the provider fallback", () => {
    const result = normalizeProvider({
      ...valid,
      models: [
        { id: "known-large", contextWindow: 400000, maxTokens: 128000 },
        { id: "plain" },
      ],
    });
    expect(result.provider.models[0]).toMatchObject({
      contextWindow: 400000,
      maxTokens: 128000,
    });
    // The provider-level fallback still covers models without their own value.
    expect(result.provider.models[1].contextWindow).toBe(128000);
  });

  it("leaves the window unset when nothing declares one", () => {
    // Uses an id the bundled catalogue does not know, because the catalogue is
    // now the third source: with a known id this would resolve to a real value
    // and the test would no longer be about the blank case.
    const result = normalizeProvider({
      ...valid,
      modelIds: "some-private-finetune-xyz",
      contextWindow: undefined,
      maxTokens: undefined,
    });
    expect(result.provider.models[0].contextWindow).toBeUndefined();
    expect(result.provider.models[0].maxTokens).toBeUndefined();
  });

  it("allows probes without models", () => {
    const result = normalizeProvider(
      { ...valid, modelIds: "" },
      { requireModels: false },
    );
    expect(result.provider?.models).toEqual([]);
  });

  it("drops duplicates and broken entries when reading the store", () => {
    const providers = normalizeProviders({
      providers: [valid, { ...valid, name: "Duplicate" }, { id: "??", baseUrl: "nope" }],
    });
    expect(providers.map((provider) => provider.id)).toEqual(["deepseek"]);
  });

  it("dedupes model ids and slugs provider names", () => {
    expect(parseModelIds("a, b\na, c")).toEqual(["a", "b", "c"]);
    expect(slugify("My Provider!")).toBe("my-provider");
    expect(slugify("***")).toBe("provider");
  });

  it("maps a stored provider to an agent contribution", () => {
    const provider = normalizeProvider(valid).provider;
    const contribution = providerToContribution(provider);
    expect(contribution).toMatchObject({
      id: "deepseek",
      name: "DeepSeek",
      api: "openai-completions",
      baseUrl: "https://api.deepseek.com/v1",
      apiKey: "sk-test",
    });
    expect(contribution.models[0].id).toBe("deepseek-chat");
    const keyless = providerToContribution({ ...provider, apiKey: "" });
    expect("apiKey" in keyless).toBe(false);
  });

  it("infers vision and reasoning capabilities from model ids", () => {
    expect(inferModelCapabilities("gpt-4o-mini")).toEqual({
      input: ["text", "image"],
      reasoning: false,
    });
    expect(inferModelCapabilities("deepseek-reasoner")).toMatchObject({
      reasoning: true,
    });
    expect(inferModelCapabilities("deepseek-chat")).toEqual({
      input: ["text"],
      reasoning: false,
    });
    const provider = normalizeProvider({
      ...valid,
      modelIds: "gpt-4o, deepseek-reasoner",
    }).provider;
    expect(provider.models[0].input).toEqual(["text", "image"]);
    expect(provider.models[1].reasoning).toBe(true);
  });

  it("stores a validated provider icon with a sensible default", () => {
    expect(
      defaultProviderIcon("Claude gateway", "openai-completions", "https://api.deepseek.com/v1"),
    ).toBe("claude");
    expect(defaultProviderIcon("Custom relay", "openai-responses")).toBe("generic");
    expect(normalizeProvider({ ...valid, name: "Claude" }).provider.icon).toBe("claude");
    expect(normalizeProvider({ ...valid, icon: "not-an-icon" }).provider.icon).toBe("deepseek");
    expect(normalizeProvider({ ...valid, icon: "openrouter" }).provider.icon).toBe("openrouter");
  });
});

describe("provider probe", () => {
  const provider = {
    id: "demo",
    api: "openai-completions",
    baseUrl: "https://example.test/v1",
    apiKey: "secret",
  };

  it("calls /models with a bearer token and reads data[].id", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({ data: [{ id: "a" }, { id: "b" }] }),
    }));
    const result = await probeProvider(provider, fetchImpl as never);
    expect(modelsEndpoint(provider)).toBe("https://example.test/v1/models");
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://example.test/v1/models",
      expect.objectContaining({ headers: { Authorization: "Bearer secret" } }),
    );
    expect(result).toMatchObject({ ok: true, models: ["a", "b"] });
  });

  it("uses Anthropic headers", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({ data: [{ id: "claude" }] }),
    }));
    const result = await probeProvider(
      { ...provider, api: "anthropic-messages" },
      fetchImpl as never,
    );
    expect(fetchImpl.mock.calls[0][1].headers).toEqual({
      "anthropic-version": "2023-06-01",
      "x-api-key": "secret",
    });
    expect(result.models).toEqual(["claude"]);
  });

  it("strips the models/ prefix from Gemini responses", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({ models: [{ name: "models/gemini-2.0" }] }),
    }));
    const result = await probeProvider(
      { ...provider, api: "google-generative-ai", baseUrl: "https://generativelanguage.test/v1beta" },
      fetchImpl as never,
    );
    expect(result.models).toEqual(["gemini-2.0"]);
  });

  it("reads vision, reasoning and limits from rich catalog metadata", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({
        data: [
          {
            id: "vendor/vision-model",
            name: "Vision Model",
            architecture: { input_modalities: ["text", "image"] },
            supported_parameters: ["reasoning_effort"],
            context_length: 200000,
            top_provider: { max_completion_tokens: 16000 },
          },
        ],
      }),
    }));
    const result = await probeProvider(provider, fetchImpl as never);
    expect(result.models).toEqual(["vendor/vision-model"]);
    expect(result.details?.[0]).toMatchObject({
      id: "vendor/vision-model",
      name: "Vision Model",
      input: ["text", "image"],
      reasoning: true,
      contextWindow: 200000,
      maxTokens: 16000,
    });
  });

  it("reports http and network failures without leaking the key", async () => {
    const denied = await probeProvider(
      provider,
      vi.fn(async () => ({
        ok: false,
        status: 401,
        statusText: "Unauthorized",
        json: async () => ({}),
      })) as never,
    );
    expect(denied.ok).toBe(false);
    expect(denied.message).toContain("401");
    expect(JSON.stringify(denied)).not.toContain("secret");

    const offline = await probeProvider(
      provider,
      vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }) as never,
    );
    expect(offline.ok).toBe(false);
    expect(offline.message).toContain("ECONNREFUSED");
  });
});

describe("pricing from a probe", () => {
  const body = {
    data: [
      {
        id: "codingplan/qwen3.7-plus",
        pricing: { prompt: 0.00000015, completion: 0.0000006, input_cache_read: 0.00000003 },
      },
    ],
  };

  it("converts per-token rates to per-million", async () => {
    const result = await probeProvider(
      { id: "p", baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions" },
      async () =>
        new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }),
    );
    // The engine multiplies by 1e6 when billing, so storing per-token would
    // undercount by six orders of magnitude.
    expect(result.details?.[0]?.cost).toEqual({
      input: 0.15,
      output: 0.6,
      cacheRead: 0.03,
      cacheWrite: 0,
    });
  });

  it("omits cost when the gateway publishes none", async () => {
    const result = await probeProvider(
      { id: "p", baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions" },
      async () => new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 }),
    );
    expect(result.details?.[0]?.cost).toBeUndefined();
  });
});

describe("toCost", () => {
  // Carried over from the deleted builtin.models implementation — these cases
  // guard the unit conversion, which is easy to get wrong by a factor of 1e6.
  it("converts per-token string prices to per-million numbers", () => {
    // Real payload from qwen-token-plan/deepseek-v4.1-flash-1017:
    // $0.15 / $0.60 / $0.003 per million.
    expect(
      toCost({ prompt: "0.00000015", completion: "0.0000006", input_cache_read: "0.000000003" }),
    ).toEqual({ input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: 0 });
  });

  it("accepts numbers as well as strings", () => {
    const cost = toCost({ prompt: 0.0000005, completion: 0.0000015 });
    expect(cost?.input).toBeCloseTo(0.5, 10);
    expect(cost?.output).toBeCloseTo(1.5, 10);
  });

  it("keeps a missing cache price at zero rather than dropping the field", () => {
    // The engine multiplies all four; a hole would yield NaN.
    const cost = toCost({ prompt: "0.0000004", completion: "0.0000016" });
    expect(cost?.cacheRead).toBe(0);
    expect(cost?.cacheWrite).toBe(0);
  });

  it("returns undefined when nothing usable is priced", () => {
    // Omitting `cost` lets the engine fall back to a known table instead of
    // recording the turn as free.
    expect(toCost(undefined)).toBeUndefined();
    expect(toCost({})).toBeUndefined();
    expect(toCost({ prompt: "free" })).toBeUndefined();
    expect(toCost({ prompt: -1, completion: -1 })).toBeUndefined();
  });

  it("prices a real turn to a plausible amount", () => {
    const cost = toCost({ prompt: "0.00000015", completion: "0.0000006", input_cache_read: "0.000000003" })!;
    const total = (20524 * cost.input + 2048 * cost.cacheRead + 4 * cost.output) / 1_000_000;
    expect(total).toBeGreaterThan(0.001);
    expect(total).toBeLessThan(0.01);
  });
});

describe("model drift", () => {
  const saved = {
    id: "gw",
    models: [{ id: "a" }, { id: "b" }],
  };

  it("reports nothing when the endpoint agrees", () => {
    const [entry] = modelDrift([saved], new Map([["gw", ["a", "b"]]]));
    expect(entry.added).toEqual([]);
    expect(entry.removed).toEqual([]);
  });

  it("names a saved model the endpoint no longer lists", () => {
    // The case that matters: a hand-picked model went quiet, and the old code
    // silently deleted it from the picker.
    const [entry] = modelDrift([saved], new Map([["gw", ["a"]]]));
    expect(entry.removed).toEqual(["b"]);
    expect(entry.added).toEqual([]);
  });

  it("names a model the endpoint serves that is not saved", () => {
    const [entry] = modelDrift([saved], new Map([["gw", ["a", "b", "c"]]]));
    expect(entry.added).toEqual(["c"]);
    expect(entry.removed).toEqual([]);
  });

  it("reads bare model ids, not records", () => {
    // probeProvider returns strings; treating them as objects produced
    // `added: [null, null, ...]` and hid every real difference.
    const [entry] = modelDrift([saved], new Map([["gw", ["a", "b"]]]));
    expect(entry.added).not.toContain(null);
    expect(entry.added).not.toContain(undefined);
  });

  it("skips providers the probe could not reach", () => {
    // Unreachable is not "serves nothing" — an empty list here would read as
    // "every saved model is gone".
    expect(modelDrift([saved], new Map())).toEqual([]);
  });

  it("reports per provider, not pooled", () => {
    const other = { id: "other", models: [{ id: "x" }] };
    const drift = modelDrift([saved, other], new Map([
      ["gw", ["a"]],
      ["other", ["x"]],
    ]));
    expect(drift).toHaveLength(2);
    expect(drift[0].removed).toEqual(["b"]);
    expect(drift[1].removed).toEqual([]);
  });
});

describe("applying a probed list", () => {
  /**
   * Mirrors what the plugin does when it writes a probed list back: rebuild
   * through the normalizer, preferring what the record already knew about each id.
   */
  const applyProbe = (provider: Record<string, unknown>, live: string[]) => {
    const known = new Map(
      ((provider.models as { id: string }[]) ?? []).map((model) => [model.id, model]),
    );
    const merged = live.map((id) => known.get(id) ?? id);
    return normalizeProvider({ ...provider, models: merged }).provider;
  };

  const base = {
    id: "cap",
    name: "Cap",
    api: "openai-completions",
    baseUrl: "https://example.test/v1",
    models: [
      { id: "keep", name: "Keep", input: ["text", "image"], reasoning: true, contextWindow: 200_000 },
      { id: "gone", name: "Gone", input: ["text"], reasoning: false },
    ],
  };

  it("keeps the capability fields of a model the endpoint still lists", () => {
    // Writing bare ids straight into the record is what lost them: a string has
    // no `.input`, so the editor drew no capability marks and every model looked
    // like it supported nothing.
    const next = applyProbe(base, ["keep"]);
    const keep = next?.models.find((model) => model.id === "keep");
    expect(keep?.input).toEqual(["text", "image"]);
    expect(keep?.reasoning).toBe(true);
    expect(keep?.contextWindow).toBe(200_000);
  });

  it("drops a model the endpoint no longer lists", () => {
    const next = applyProbe(base, ["keep"]);
    expect(next?.models.map((model) => model.id)).toEqual(["keep"]);
  });

  it("infers what it can for an id it has never seen", () => {
    const next = applyProbe(base, ["keep", "qwen2.5-vl-7b"]);
    const added = next?.models.find((model) => model.id === "qwen2.5-vl-7b");
    expect(added?.input).toContain("image");
  });

  it("never leaves a bare string in the model list", () => {
    // The shape itself is the bug being guarded: every entry must be a record.
    const next = applyProbe(base, ["keep", "brand-new"]);
    for (const model of next?.models ?? []) {
      expect(typeof model).toBe("object");
      expect(typeof model.id).toBe("string");
    }
  });
});

describe("capabilities from a /models entry", () => {
  const normalize = (model: Record<string, unknown>) =>
    normalizeProvider({ id: "gw", name: "GW", baseUrl: "http://127.0.0.1:1/v1", models: [model] })
      .provider?.models?.[0];

  it("reads modalities.input, the shape a gateway actually publishes", () => {
    const model = normalize({
      id: "qwen-token-plan/glm-5.3",
      modalities: { input: ["text", "image", "video"] },
    });
    expect(model?.input).toEqual(["text", "image"]);
  });

  it("reads the flat input spelling too", () => {
    expect(normalize({ id: "x", input: ["text", "image"] })?.input).toEqual(["text", "image"]);
  });

  it("reads reasoning from the entry instead of guessing it", () => {
    // "glm-5.3" matches no pattern in the inference table, so without the explicit
    // flag this model was saved as non-reasoning.
    const model = normalize({ id: "qwen-token-plan/glm-5.3", reasoning: true });
    expect(model?.reasoning).toBe(true);
  });

  it("reads display_name over the raw id", () => {
    expect(normalize({ id: "qwen-token-plan/glm-5.3", display_name: "GLM-5.3" })?.name).toBe(
      "GLM-5.3",
    );
  });

  it("reads context and output limits under either spelling", () => {
    const snake = normalize({ id: "x", context_length: 1_000_000, max_output_tokens: 64_000 });
    expect(snake?.contextWindow).toBe(1_000_000);
    expect(snake?.maxTokens).toBe(64_000);

    const camel = normalize({ id: "x", contextWindow: 128_000, maxTokens: 8_192 });
    expect(camel?.contextWindow).toBe(128_000);
    expect(camel?.maxTokens).toBe(8_192);
  });

  it("still falls back to inference for a bare id", () => {
    const model = normalize({ id: "some-vision-model" });
    expect(model?.input).toEqual(["text", "image"]);
  });
});

describe("pricing from a gateway's /models answer", () => {
  const normalize = (model: Record<string, unknown>) =>
    normalizeProvider({ id: "gw", name: "GW", baseUrl: "http://127.0.0.1:1/v1", models: [model] })
      .provider?.models?.[0];

  it("reads `pricing`, which is the name a gateway publishes", () => {
    // The stored name is `cost`; a gateway says `pricing`. Reading only the stored
    // one dropped every price that arrived with a probe.
    const model = normalize({
      id: "x",
      pricing: { prompt: "0.0000004", completion: "0.0000016", input_cache_read: "0.00000008" },
    });
    expect(model?.cost).toEqual({ input: 0.4, output: 1.6, cacheRead: 0.08, cacheWrite: 0 });
  });

  it("still reads a stored `cost`", () => {
    const model = normalize({ id: "x", cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } });
    expect(model?.cost?.input).toBe(1);
  });

  it("rounds away binary-float residue", () => {
    // 0.0000004 * 1e6 is 0.39999999999999997; the settings form would have shown it.
    const model = normalize({ id: "x", pricing: { prompt: "0.0000004", completion: "0.0000016" } });
    expect(String(model?.cost?.input)).toBe("0.4");
  });

  it("has no price when the entry has none", () => {
    expect(normalize({ id: "x" })?.cost).toBeUndefined();
  });

  it("carries the price through to the engine's contribution", () => {
    const provider = normalizeProvider({
      id: "gw",
      name: "GW",
      baseUrl: "http://127.0.0.1:1/v1",
      models: [{ id: "x", pricing: { prompt: "0.0000004", completion: "0.0000016" } }],
    }).provider!;
    const contributed = providerToContribution(provider);
    expect(contributed.models[0].cost).toEqual({ input: 0.4, output: 1.6, cacheRead: 0, cacheWrite: 0 });
  });
});

describe("inference for models whose endpoint publishes no capabilities", () => {
  // Alibaba's Token Plan answers /models with {id, object, created, owned_by} and
  // nothing else, so these rows have to come from the name. Each expectation below
  // was confirmed by sending that model a real image and a real thinking toggle —
  // `deepseek-v4-pro` reads images despite no "vl" in its id, and `glm-5.2` does
  // not despite being a multimodal family.
  const caps = (id: string) => inferModelCapabilities(id);
  const vision = (id: string) => caps(id).input.includes("image");

  it("reads vision from the ids that actually accept an image", () => {
    expect(vision("qwen3.7-plus")).toBe(true);
    expect(vision("qwen3.6-flash")).toBe(true);
  });

  it("does not claim vision for the ids that reject one", () => {
    expect(vision("qwen3.7-max")).toBe(false);
    expect(vision("glm-5.2")).toBe(false);
    // Accepts the image part, then says it cannot see one. The catalogue knows;
    // the name does not.
    expect(vision("deepseek-v4-pro")).toBe(false);
  });

  it("marks reasoning for the ids that accept the thinking toggle", () => {
    for (const id of ["qwen3.7-max", "qwen3.7-plus", "qwen3.6-flash", "glm-5.2", "deepseek-v4-pro"]) {
      expect(caps(id).reasoning).toBe(true);
    }
  });

  it("leaves models from other families alone", () => {
    expect(vision("gpt-4o")).toBe(true);
    expect(caps("gpt-4o").reasoning).toBe(false);
    expect(vision("some-text-model")).toBe(false);
  });
});

describe("the bundled models.dev catalogue", () => {
  const caps = (id: string) => inferModelCapabilities(id);
  const vision = (id: string) => caps(id).input.includes("image");

  it("answers for a model whose own endpoint says nothing", () => {
    // Alibaba's Token Plan /models is `{id, object, created, owned_by}` only.
    expect(vision("qwen3.7-plus")).toBe(true);
    expect(caps("qwen3.7-plus").reasoning).toBe(true);
  });

  it("supplies a context window the endpoint omitted", () => {
    // Without this the engine fell back to 128000, so a 1M model reported "full"
    // at 12% and compaction fired on every long conversation.
    expect(catalogContextWindow("deepseek-v4.1-flash-1017")).toBe(1_048_576);
    expect(catalogContextWindow("glm-5.3")).toBe(1_000_000);
  });

  it("looks up a prefixed id by its last segment", () => {
    // Providers prefix the same model differently; the catalogue is keyed bare.
    expect(catalogContextWindow("qwen-token-plan/deepseek-v4.1-flash-1017")).toBe(1_048_576);
    expect(catalogContextWindow("alibaba-token-plan/glm-5.3")).toBe(1_000_000);
  });

  it("returns undefined for a model nobody published a window for", () => {
    // Undefined lets the caller decide; a made-up number would not.
    expect(catalogContextWindow("definitely-not-a-real-model-xyz")).toBeUndefined();
    expect(catalogContextWindow("")).toBeUndefined();
  });

  it("prefers what the endpoint said over the catalogue", () => {
    // A reseller that genuinely serves a smaller window has to win, or the app
    // would promise capacity the endpoint will refuse.
    const provider = normalizeProvider({
      id: "probe",
      name: "Probe",
      baseUrl: "https://example.test/v1",
      models: [{ id: "deepseek-v4.1-flash-1017", contextWindow: 32_000 }],
    });
    expect(provider.provider?.models[0]?.contextWindow).toBe(32_000);
  });

  it("is right about the case name-matching gets wrong", () => {
    // Accepts the image part, then reports it cannot see one.
    expect(vision("deepseek-v4-pro")).toBe(false);
  });

  it("resolves a provider-prefixed id to the same entry", () => {
    expect(caps("qwen-token-plan/qwen3.7-plus").input).toEqual(caps("qwen3.7-plus").input);
    expect(caps("z-ai/glm-5.3").reasoning).toBe(caps("glm-5.3").reasoning);
  });

  it("falls back to name patterns for a model it has never seen", () => {
    expect(vision("qwen2.5-vl-72b")).toBe(true);
    expect(vision("llava-next")).toBe(true);
    expect(vision("totally-unknown-9000")).toBe(false);
  });
});

describe("formatTokenCount", () => {
  it("renders a power-of-two context window in k", () => {
    // 262144 is 256 × 1024, and 202752 is 198 × 1024 — neither divides by 1000,
    // which is why these chips used to print the raw integer next to "1m".
    expect(formatTokenCount(262_144)).toBe("256k");
    expect(formatTokenCount(202_752)).toBe("198k");
    expect(formatTokenCount(196_608)).toBe("192k");
    expect(formatTokenCount(131_072)).toBe("128k");
    expect(formatTokenCount(32_768)).toBe("32k");
  });

  it("renders a round decimal limit in k or m", () => {
    expect(formatTokenCount(1_000_000)).toBe("1m");
    expect(formatTokenCount(128_000)).toBe("128k");
    expect(formatTokenCount(200_000)).toBe("200k");
    expect(formatTokenCount(1_000)).toBe("1k");
  });

  it("counts the deadline in binary only when decimal does not divide", () => {
    expect(formatTokenCount(1_048_576)).toBe("1m");
  });

  it("leaves a number that is neither alone", () => {
    expect(formatTokenCount(512)).toBe("512");
    expect(formatTokenCount(0)).toBe("");
  });
});
