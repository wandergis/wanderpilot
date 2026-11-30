import { describe, expect, it } from "vitest";
// @ts-expect-error plugin module ships as plain ESM, outside the workspace tsconfig
import { PRESETS, findPreset, presetDraft, presetGroups, presetTaken } from "./presets.mjs";
// @ts-expect-error plugin module ships as plain ESM, outside the workspace tsconfig
import { PROTOCOLS, normalizeProvider } from "./provider-spec.mjs";

describe("provider presets", () => {
  it("every preset produces a provider the spec accepts", () => {
    // The preset is only useful if it saves without the user touching a field.
    //
    // `modelsFromEndpoint` presets are allowed to ship none: their list is read
    // from the endpoint, and a hardcoded one would be whichever machine the app
    // was built on.
    for (const preset of PRESETS) {
      const draft = presetDraft(preset);
      const { errors, provider } = normalizeProvider(draft, {
        requireModels: preset.modelsFromEndpoint !== true,
      });
      expect(errors, `${preset.id}: ${errors.join("; ")}`).toEqual([]);
      expect(provider.id).toBe(preset.id);
      expect(provider.baseUrl).toBe(preset.baseUrl);
      expect(provider.models.length).toBe(draft.models.length);
    }
  });

  /**
   * A plan whose endpoint will not list its own models.
   *
   * Alibaba's Token Plan answers 401 to `/models` even with a valid key, so the
   * preset's model list has to come from somewhere else. It comes from the bundled
   * models.dev snapshot, which is why `catalog` exists — before it, the preset
   * carried five hand-written ids out of the twenty-seven the plan actually serves.
   */
  it("fills a plan's models from the bundled catalogue, with their limits", () => {
    const preset = findPreset("alibaba-token-plan");
    const draft = presetDraft(preset);
    expect(draft.models.length).toBeGreaterThan(5);
    const byId = Object.fromEntries(draft.models.map((model) => [model.id, model]));
    // A model the hand-written list never had, and its real window.
    expect(byId["qwen4-max"]).toBeTruthy();
    expect(byId["qwen4-max"].contextWindow).toBeGreaterThan(100_000);
    // The output cap comes from the same entry; without it every model inherits
    // the form's 8192 default.
    expect(byId["qwen4-max"].maxTokens).toBeGreaterThan(8_192);
  });

  it("only lets a preset omit models when they come from the endpoint", () => {
    // The exception exists for one reason. A hosted service's catalogue cannot be
    // guessed from its URL, so a preset for one must carry it.
    const empty = PRESETS.filter((preset) => presetDraft(preset).models.length === 0);
    for (const preset of empty) {
      expect(preset.modelsFromEndpoint, `${preset.id} ships no models and no reason`).toBe(true);
    }
  });

  it("uses a protocol the engine actually speaks", () => {
    const known = new Set(PROTOCOLS.map((protocol) => protocol.id));
    for (const preset of PRESETS) {
      expect(known.has(preset.api), `${preset.id} uses unknown protocol ${preset.api}`).toBe(true);
    }
  });

  it("has unique ids and, unless the endpoint supplies them, at least one model", () => {
    const ids = PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const preset of PRESETS) {
      const models = presetDraft(preset).models;
      if (preset.modelsFromEndpoint !== true) {
        expect(models.length, `${preset.id} has no models`).toBeGreaterThan(0);
      }
      const modelIds = models.map((model) => model.id);
      expect(new Set(modelIds).size, `${preset.id} has duplicate model ids`).toBe(modelIds.length);
    }
  });

  /**
   * 百炼 / Model Studio is one platform with three payment methods, and each
   * one has its own base URL. The keys cannot tell them apart (`sk-sp-` covers
   * both subscription plans), so a shared URL would silently bill the wrong
   * method.
   */
  it("keeps Alibaba's three payment methods on three distinct endpoints", () => {
    const alibaba = PRESETS.filter((preset) => preset.group === "Alibaba Cloud");
    expect(alibaba).toHaveLength(3);
    expect(new Set(alibaba.map((preset) => preset.baseUrl)).size).toBe(3);
    // All three are OpenAI-compatible, so a shared URL would not fail loudly.
    expect(new Set(alibaba.map((preset) => preset.api))).toEqual(new Set(["openai-completions"]));
  });

  /**
   * "Model Studio" is the platform's name, not one of its plans. A preset named
   * after it reads as a fourth product, so guard against it coming back.
   */
  it("names Alibaba presets after payment methods, not the platform", () => {
    for (const preset of PRESETS.filter((item) => item.group === "Alibaba Cloud")) {
      expect(preset.name.toLowerCase(), preset.name).not.toContain("model studio");
    }
    expect(findPreset("alibaba-payg")?.baseUrl).toBe(
      "https://dashscope.aliyuncs.com/compatible-mode/v1",
    );
  });

  it("never ships the retired DeepSeek ids", () => {
    // deepseek-chat / deepseek-reasoner stopped working in 2026.
    const retired = new Set(["deepseek-chat", "deepseek-reasoner"]);
    for (const preset of PRESETS) {
      for (const model of presetDraft(preset).models) {
        expect(retired.has(model.id), `${preset.id} ships retired ${model.id}`).toBe(false);
      }
    }
  });

  it("keeps Anthropic base URLs free of a /v1 suffix", () => {
    // Anthropic SDKs append /v1/messages themselves; a /v1 here yields /v1/v1.
    for (const preset of PRESETS.filter((item) => item.api === "anthropic-messages")) {
      expect(preset.baseUrl.endsWith("/v1"), `${preset.id}: ${preset.baseUrl}`).toBe(false);
    }
  });

  it("groups presets for the picker without dropping any", () => {
    const groups = presetGroups();
    const total = groups.reduce((sum, group) => sum + group.presets.length, 0);
    expect(total).toBe(PRESETS.length);
    expect(groups.map((group) => group.name)).toContain("Alibaba Cloud");
  });

  it("marks a preset as taken once a provider carries its id", () => {
    const preset = findPreset("deepseek");
    expect(presetTaken(preset, [])).toBe(false);
    expect(presetTaken(preset, [{ id: "deepseek" }])).toBe(true);
    expect(presetTaken(preset, [{ id: "other" }])).toBe(false);
    expect(presetTaken(undefined, [])).toBe(false);
  });

  it("resolves only real preset ids", () => {
    expect(findPreset("deepseek")?.name).toBe("DeepSeek");
    expect(findPreset("nope")).toBeUndefined();
    expect(findPreset("__proto__")).toBeUndefined();
  });

  /**
   * A capability a preset does not declare arrives at the editor as "does not
   * have it" and is drawn switched off. This mapping used to carry `vision` and
   * drop `reasoning`, so every model from a gateway preset looked like it could
   * not reason.
   *
   * Written against a synthetic preset rather than a shipped one: the two
   * flags are mapped here, and tying the check to whichever product happens to
   * declare them today means the test breaks when a catalogue changes instead of
   * when the mapping does.
   */
  const capabilityPreset = {
    id: "test.caps",
    name: "Caps",
    api: "openai-completions",
    baseUrl: "https://example.invalid/v1",
    models: [
      { id: "plain", name: "Plain", contextWindow: 8000, maxTokens: 1000 },
      { id: "thinking", name: "Thinking", contextWindow: 8000, maxTokens: 1000, reasoning: true },
      { id: "seeing", name: "Seeing", contextWindow: 8000, maxTokens: 1000, vision: true },
    ],
  };

  it("carries reasoning from the preset into the draft", () => {
    const draft = presetDraft(capabilityPreset);
    for (const model of capabilityPreset.models) {
      const mapped = draft.models.find((entry) => entry.id === model.id);
      expect(mapped.reasoning, `${model.id} reasoning`).toBe(model.reasoning === true);
    }
  });

  it("carries vision from the preset into the draft", () => {
    const draft = presetDraft(capabilityPreset);
    for (const model of capabilityPreset.models) {
      const mapped = draft.models.find((entry) => entry.id === model.id);
      expect(mapped.input.includes("image"), `${model.id} vision`).toBe(model.vision === true);
    }
  });
});

describe("preset capabilities", () => {
  it("fills in what the catalogue knows, without each preset repeating it", () => {
    // Almost no preset declares vision/reasoning; the chips used to render with
    // every glyph off because the mapping read `model.vision` and nothing else.
    const draft = presetDraft(findPreset("alibaba-coding-plan")!);
    const byId = Object.fromEntries(draft.models.map((m) => [m.id, m]));
    expect(byId["qwen3.7-plus"].input).toContain("image");
    expect(byId["qwen3.7-plus"].reasoning).toBe(true);
    expect(byId["kimi-k2.5"].input).toContain("image");
    // The catalogue says this one takes text only.
    expect(byId["glm-5"].input).not.toContain("image");
    expect(byId["glm-5"].reasoning).toBe(true);
    expect(byId["MiniMax-M2.5"].input).not.toContain("image");
  });

  it("lets a preset override the catalogue", () => {
    // A plan that only sells the text half of a multimodal model says so on `M()`.
    const preset = {
      id: "x",
      name: "X",
      api: "openai-completions",
      baseUrl: "https://x/v1",
      models: [{ id: "qwen3.7-plus", name: "Qwen3.7 Plus", vision: false, reasoning: false }],
    };
    const draft = presetDraft(preset as never);
    expect(draft.models[0].input).toEqual(["text"]);
    expect(draft.models[0].reasoning).toBe(false);
  });
});
