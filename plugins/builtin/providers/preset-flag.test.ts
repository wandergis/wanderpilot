import { describe, expect, it } from "vitest";
import { normalizeProviders } from "./provider-spec.mjs";

/**
 * The preset flag has to survive a round trip through the store.
 *
 * It went missing at every hop — draft, save payload, normalize — so a provider
 * created from a preset came back looking hand-written. Once that happens a
 * probe stops replacing the list and retired model ids never leave the picker.
 */
describe("modelsFromPreset round trip", () => {
  const base = {
    id: "magpie",
    name: "magpie",
    api: "openai-completions",
    baseUrl: "http://127.0.0.1:3425/v1",
    apiKey: "k",
    models: [{ id: "codingplan/qwen3.7-plus", name: "Qwen3.7 Plus" }],
  };

  it("keeps the flag when set", () => {
    const [provider] = normalizeProviders({ providers: [{ ...base, modelsFromPreset: true }] });
    expect(provider.modelsFromPreset).toBe(true);
  });

  it("omits it when not set, rather than writing false", () => {
    // A stored `false` would read as a deliberate user decision.
    const [provider] = normalizeProviders({ providers: [{ ...base }] });
    expect("modelsFromPreset" in provider).toBe(false);
  });

  it("ignores a truthy non-boolean", () => {
    const [provider] = normalizeProviders({ providers: [{ ...base, modelsFromPreset: "yes" }] });
    expect("modelsFromPreset" in provider).toBe(false);
  });

  it("survives a second normalisation unchanged", () => {
    // The store is read and written repeatedly; the flag must not decay.
    const once = normalizeProviders({ providers: [{ ...base, modelsFromPreset: true }] });
    const twice = normalizeProviders({ providers: once });
    expect(twice[0].modelsFromPreset).toBe(true);
  });
});
