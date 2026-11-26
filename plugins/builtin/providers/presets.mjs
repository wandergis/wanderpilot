import { inferModelCapabilities } from "./provider-spec.mjs";

/**
 * Ready-made provider presets.
 *
 * The point is that a user picks a name they recognise, pastes one key, and is
 * done: base URL, protocol, model ids and context windows are all things people
 * get wrong, and every one of them has a silent failure mode (a 404 from a
 * missing `/v1`, a 401 from using the pay-as-you-go key on a subscription
 * endpoint, a mis-sized context window that only shows up as an early
 * compaction).
 *
 * Two rules this file follows:
 *
 * 1. **One entry per real endpoint.** Alibaba's Coding Plan, Token Plan and
 *    pay-as-you-go are three products with three base URLs and three model
 *    sets — they are three presets, not one preset with a dropdown. Their keys
 *    are indistinguishable by prefix (`sk-sp-` covers both plans), so the base
 *    URL is the only thing that separates them; a preset is what binds the two.
 *
 * 2. **Numbers come from the provider's own docs, per endpoint.** The same
 *    `glm-5.3` is 1M/128k on Zhipu's own API and 202,752/16,384 on Alibaba's
 *    Token Plan, so model limits are never shared between presets.
 *
 * Every value here is checked against the vendor's documentation; see
 * `docs/providers-presets.md` for the source links and the pitfalls.
 */

/**
 * @typedef {object} PresetModel
 * @property {string} id      Wire id the endpoint accepts.
 * @property {string} name    Human label.
 * @property {number} [contextWindow]
 * @property {number} [maxTokens]
 * @property {boolean} [vision]
 */

/**
 * @typedef {object} ProviderPreset
 * @property {string} id            Provider id created from this preset.
 * @property {string} name
 * @property {string} icon          Provider brand icon id.
 * @property {string} baseUrl
 * @property {string} api           Protocol id from PROTOCOLS.
 * @property {string} group         Section heading in the picker.
 * @property {PresetModel[]} models
 * @property {string} [keyUrl]      Where the user gets a key.
 * @property {string} [note]        One-line caveat shown under the picker.
 * @property {string} [apiKeyHint]  Placeholder for the key field.
 * @property {string} [defaultApiKey]  A key that is not a secret and never varies.
 *   Only for local endpoints, where making someone type a fixed word is theatre.
 *   Omitted for every hosted provider: those keys belong to the user.
 */

const M = (id, name, contextWindow, maxTokens, extra = {}) => ({
  id,
  name,
  ...(contextWindow ? { contextWindow } : {}),
  ...(maxTokens ? { maxTokens } : {}),
  ...extra,
});

// ---------------------------------------------------------------------------
// Alibaba Cloud 百炼 / Model Studio
//
// One platform, three ways to pay — and the payment method decides the base
// URL, which is why it looks like three products in this list:
//
//   pay-as-you-go   metered per token      dashscope.aliyuncs.com
//   Coding Plan     fixed monthly quota    coding.dashscope.aliyuncs.com
//   Token Plan      monthly credits        token-plan.…maas.aliyuncs.com
//
// `dashscope` in those hosts is the old API service name (灵积/DashScope); the
// product itself has been called 百炼 (Model Studio) since the two merged, and
// the env var is still DASHSCOPE_API_KEY. So "Model Studio" is the platform,
// never one of its plans — a preset named after it would read as a fourth
// product. Each entry is named for its payment method instead.
// ---------------------------------------------------------------------------

const ALIBABA_KEY_PAGE = "https://bailian.console.aliyun.com/";

// ---------------------------------------------------------------------------
// Magpie — the local gateway
//
// Not a hosted service: `127.0.0.1:3425` is a gateway running on this machine,
// and the key is a fixed placeholder because there is nothing to authenticate
// against. It is a preset rather than a built-in registration so a packaged
// install still starts with no provider and lets onboarding ask for a real one
// — but someone who runs the gateway can add it in one click instead of typing
// a URL and a fake key.
//
// The model list is the gateway's current `/models` answer. It has to be here
// rather than left empty: a preset that cannot be saved without the user
// touching something is not a preset (the test in this directory says so, and
// it is right). Saving re-probes `/models` anyway, so a gateway that has gained
// or lost a model fixes itself on the next edit.
// ---------------------------------------------------------------------------

/** @type {ProviderPreset[]} */
export const PRESETS = [
  {
    id: "magpie",
    // Kept in English on purpose. The name is written into the saved provider, so
    // localizing it would mean a provider that renames itself when the interface
    // language changes — and it is a product name either way.
    name: "Magpie (local gateway)",
    icon: "magpie",
    group: "Local",
    api: "openai-completions",
    baseUrl: "http://127.0.0.1:3425/v1",
    // A gateway is a thing you run, not an account you have: two of them on
    // different ports is a normal setup, and the port is the identity. Marking
    // this allowed the picker to stop disabling the tile after the first add.
    multiInstance: true,
    defaultApiKey: "magpie",
    apiKeyHint: "magpie",
    note: "Runs on this machine. Start the gateway first; saving re-reads its /models list.",
    // Capabilities are written out rather than left to inference. These are
    // gateway ids (`qwen-token-plan/glm-5.3`) and the pattern table matches none of
    // them, so an omitted flag means the editor draws that capability as off — the
    // model looks like it cannot do something it can.
    models: [
      M("codingplan/qwen3.7-plus", "Qwen3.7 Plus", 1_000_000, 64_000, {
        vision: true,
        reasoning: true,
      }),
      M("codingplan/glm-5", "GLM-5", 202_752, 131_072, { reasoning: true }),
      M("qwen-token-plan/deepseek-v4.1-flash-1017", "DeepSeek V4.1 Flash 1017", 1_048_576, 384_000, {
        vision: true,
        reasoning: true,
      }),
      M("qwen-token-plan/qwen4-max", "Qwen4 Max", 1_000_000, 262_144, {
        vision: true,
        reasoning: true,
      }),
      M("qwen-token-plan/glm-5.3", "GLM-5.3", 1_000_000, 131_072, { reasoning: true }),
    ],
  },
  {
    id: "alibaba-coding-plan",
    name: "Alibaba Coding Plan",
    icon: "alibaba",
    group: "Alibaba Cloud",
    api: "openai-completions",
    baseUrl: "https://coding.dashscope.aliyuncs.com/v1",
    apiKeyHint: "sk-sp-…",
    keyUrl: "https://bailian.console.aliyun.com/cn-beijing/subscription/coding-plan",
    note: "Subscription plan. Only these exact model versions are accepted, and the plan is licensed for interactive coding tools.",
    models: [
      M("qwen3.7-plus", "Qwen3.7 Plus", 1_000_000, 65_536),
      M("qwen3.6-plus", "Qwen3.6 Plus", 1_000_000, 65_536),
      M("qwen3.5-plus", "Qwen3.5 Plus", 1_000_000, 65_536),
      M("kimi-k2.5", "Kimi K2.5", 262_144, 98_304),
      M("glm-5", "GLM-5", 202_752, 16_384),
      M("MiniMax-M2.5", "MiniMax M2.5", 196_608, 32_768),
    ],
  },
  {
    id: "alibaba-token-plan",
    name: "Alibaba Token Plan",
    icon: "alibaba",
    group: "Alibaba Cloud",
    api: "openai-completions",
    baseUrl: "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
    apiKeyHint: "sk-sp-…",
    keyUrl: "https://bailian.console.aliyun.com/cn-beijing/subscription/token-plan/personal",
    note: "Credit-based subscription, Beijing region only. Updates the same quota the Coding Plan does — pick one.",
    models: [
      M("auto", "Auto (router)", 1_000_000, 393_216),
      M("qwen4-max", "Qwen4 Max", 1_000_000, 262_144),
      M("qwen3.8-max", "Qwen3.8 Max", 1_000_000, 131_072),
      M("qwen3.8-flash", "Qwen3.8 Flash", 1_000_000, 131_072),
      M("qwen3.7-plus", "Qwen3.7 Plus", 1_000_000, 65_536),
      M("qwen3.6-flash", "Qwen3.6 Flash", 1_000_000, 65_536),
      // Alibaba serves GLM with a much smaller output cap than Zhipu does.
      M("glm-5.3", "GLM-5.3", 202_752, 16_384),
      M("glm-5.2", "GLM-5.2", 202_752, 16_384),
      M("deepseek-v4-pro", "DeepSeek V4 Pro", 1_000_000, 65_536),
      M("kimi-k2.5", "Kimi K2.5", 262_144, 98_304),
      M("kimi-k2.6", "Kimi K2.6", 262_144, 98_304),
    ],
  },
  {
    id: "alibaba-payg",
    name: "Alibaba Pay-as-you-go",
    icon: "alibaba",
    group: "Alibaba Cloud",
    api: "openai-completions",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    apiKeyHint: "sk-…",
    keyUrl: ALIBABA_KEY_PAGE,
    note: "Metered per token — the default. Its key does not work on the two subscription endpoints above.",
    models: [
      M("qwen4-max", "Qwen4 Max", 1_000_000, 262_144),
      M("qwen3.8-max", "Qwen3.8 Max", 1_000_000, 131_072),
      M("qwen3.8-flash", "Qwen3.8 Flash", 1_000_000, 131_072),
      M("qwen3.7-plus", "Qwen3.7 Plus", 1_000_000, 65_536),
      M("deepseek-v4-pro", "DeepSeek V4 Pro", 1_000_000, 65_536),
      M("glm-5.3", "GLM-5.3", 202_752, 16_384),
    ],
  },

  // -------------------------------------------------------------------------
  // Zhipu / GLM
  // -------------------------------------------------------------------------
  {
    id: "zhipu-glm",
    name: "Zhipu GLM",
    icon: "zhipu",
    group: "Zhipu",
    api: "openai-completions",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    keyUrl: "https://bigmodel.cn/usercenter/proj-mgmt/apikeys",
    note: "Mainland endpoint. Use 智谱国际 (z.ai) for the international one — keys are not shared.",
    models: [
      M("glm-5.3", "GLM-5.3", 1_000_000, 128_000),
      M("glm-5.3-flash", "GLM-5.3 Flash", 1_000_000, 128_000, { vision: true }),
      M("glm-5.3-flashx", "GLM-5.3 FlashX", 1_000_000, 128_000),
      M("glm-5.2", "GLM-5.2", 1_000_000, 128_000),
      M("glm-4.7-flash", "GLM-4.7 Flash (free)", 200_000, 128_000),
    ],
  },
  {
    id: "zhipu-glm-coding-plan",
    name: "Zhipu GLM Coding Plan",
    icon: "zhipu",
    group: "Zhipu",
    api: "openai-completions",
    baseUrl: "https://open.bigmodel.cn/api/coding/paas/v4",
    keyUrl: "https://bigmodel.cn/apikey/coding-plan-per",
    note: "Coding-plan keys are separate from standard keys. Only GLM-5.3 models are covered; older ids are silently routed to them.",
    models: [
      // The `[1m]` suffix is part of the id: without it the 1M window is off.
      M("glm-5.3", "GLM-5.3", 1_000_000, 128_000),
      M("glm-5.3-flash", "GLM-5.3 Flash", 1_000_000, 128_000, { vision: true }),
      M("glm-5.3[1m]", "GLM-5.3 (1M context)", 1_000_000, 128_000),
      M("glm-5.3-flash[1m]", "GLM-5.3 Flash (1M context)", 1_000_000, 128_000, {
        vision: true,
      }),
    ],
  },
  {
    id: "zhipu-glm-intl",
    name: "Zhipu GLM (Global)",
    icon: "zhipu",
    group: "Zhipu",
    api: "openai-completions",
    baseUrl: "https://api.z.ai/api/paas/v4",
    keyUrl: "https://z.ai/manage-apikey/apikey-list",
    note: "z.ai endpoint. An open.bigmodel.cn key will not authenticate here.",
    models: [
      M("glm-5.3", "GLM-5.3", 1_000_000, 128_000),
      M("glm-5.3-flash", "GLM-5.3 Flash", 1_000_000, 128_000, { vision: true }),
      M("glm-5.2", "GLM-5.2", 1_000_000, 128_000),
    ],
  },

  // -------------------------------------------------------------------------
  // DeepSeek
  // -------------------------------------------------------------------------
  {
    id: "deepseek",
    name: "DeepSeek",
    icon: "deepseek",
    group: "DeepSeek",
    api: "openai-completions",
    // No /v1: the documented base is bare, and adding the suffix is a
    // needless difference from the docs. It does also work with /v1.
    baseUrl: "https://api.deepseek.com",
    keyUrl: "https://platform.deepseek.com/api_keys",
    note: "deepseek-chat and deepseek-reasoner were retired in 2026; the current ids are below.",
    models: [
      M("deepseek-flash", "DeepSeek V4.1 Flash", 1_000_000, 384_000, { vision: true }),
      M("deepseek-v4-pro", "DeepSeek V4 Pro", 1_000_000, 384_000),
    ],
  },
  {
    id: "deepseek-anthropic",
    name: "DeepSeek (Anthropic API)",
    icon: "deepseek",
    group: "DeepSeek",
    api: "anthropic-messages",
    // Anthropic clients append /v1/messages themselves, so the base stops
    // before /v1 — matching every vendor's ANTHROPIC_BASE_URL example.
    baseUrl: "https://api.deepseek.com/anthropic",
    keyUrl: "https://platform.deepseek.com/api_keys",
    note: "Same key and models as the OpenAI endpoint, spoken over the Messages API.",
    models: [
      M("deepseek-flash", "DeepSeek V4.1 Flash", 1_000_000, 384_000, { vision: true }),
      M("deepseek-v4-pro", "DeepSeek V4 Pro", 1_000_000, 384_000),
    ],
  },
];

const PRESET_IDS = new Set(PRESETS.map((preset) => preset.id));

/** Presets grouped for the picker, in declaration order. */
export function presetGroups() {
  const groups = [];
  for (const preset of PRESETS) {
    let group = groups.find((item) => item.name === preset.group);
    if (!group) {
      group = { name: preset.group, presets: [] };
      groups.push(group);
    }
    group.presets.push(preset);
  }
  return groups;
}

export function findPreset(id) {
  return PRESET_IDS.has(id) ? PRESETS.find((preset) => preset.id === id) : undefined;
}

/**
 * Turns a preset into the draft shape `createProviderDraft` expects, so the
 * form opens fully filled in and the user only supplies a key.
 */
/**
 * One preset entry in the shape the editor expects.
 *
 * Capabilities come from `inferModelCapabilities` unless the preset states them.
 * They used to come from `model.vision` / `model.reasoning` alone, and almost no
 * preset declares those — so every chip in the picker drew its brain and image
 * glyphs as off, including models the catalogue knows perfectly well.
 *
 * A preset that says something different still wins: `extra` on `M()` is how a
 * plan that only sells part of a model's capability overrides it.
 */
function presetModel(model) {
  const inferred = inferModelCapabilities(model.id);
  const input = model.vision === undefined ? inferred.input : model.vision ? ["text", "image"] : ["text"];
  const reasoning = model.reasoning === undefined ? inferred.reasoning : model.reasoning === true;
  return {
    id: model.id,
    name: model.name,
    input,
    reasoning,
    ...(model.contextWindow ? { contextWindow: model.contextWindow } : {}),
    ...(model.maxTokens ? { maxTokens: model.maxTokens } : {}),
  };
}

export function presetDraft(preset) {
  return {
    mode: "new",
    id: preset.id,
    name: preset.name,
    api: preset.api,
    baseUrl: preset.baseUrl,
    apiKey: preset.defaultApiKey ?? "",
    icon: preset.icon,
    models: preset.models.map(presetModel),
    supportsImages: preset.models.some((model) => presetModel(model).input.includes("image")),
    // The same entries, kept separately from `models`. The form replaces `models`
    // with whatever the endpoint reports; this list survives that so a probe can
    // merge the capabilities written here back onto the ids it learned. Without
    // it, a gateway that reports ids alone saved every model as text-only.
    presetModels: preset.models.map(presetModel),
    // Marks the list above as a starting guess. The provider form probes the
    // endpoint anyway when this is set, so a local gateway reports its real
    // catalogue instead of the entries this file was built with.
    modelsFromPreset: true,
  };
}

/**
 * True when a stored provider already occupies a preset's id, which is how the
 * picker tells "not added yet" from "already added".
 */
export function presetTaken(preset, providers = []) {
  return providers.some(
    (provider) => provider?.id === preset.id || provider?.preset === preset.id,
  );
}