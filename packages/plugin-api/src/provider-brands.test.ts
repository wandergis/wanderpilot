import { describe, expect, it } from "vitest";
import {
  PROVIDER_BRANDS,
  isProviderIcon,
  matchProviderBrand,
  providerBrandSvg,
} from "./provider-brands";

describe("provider brands", () => {
  it("matches common provider names", () => {
    expect(matchProviderBrand({ name: "DeepSeek" })).toBe("deepseek");
    expect(matchProviderBrand({ name: "Z.ai" })).toBe("zhipu");
    expect(matchProviderBrand({ name: "GLM Coding Plan" })).toBe("zhipu");
    expect(matchProviderBrand({ name: "Kimi" })).toBe("kimi");
    expect(matchProviderBrand({ name: "Moonshot" })).toBe("moonshotai");
    expect(matchProviderBrand({ name: "Grok" })).toBe("grok");
    expect(matchProviderBrand({ name: "Workbench Gateway", id: "workbench" })).toBe("pi");
  });

  it("prefers the identity over the endpoint and the longest alias", () => {
    expect(
      matchProviderBrand({ name: "Claude gateway", baseUrl: "https://api.deepseek.com/v1" }),
    ).toBe("claude");
    expect(matchProviderBrand({ name: "Custom relay", baseUrl: "https://api.deepseek.com/v1" })).toBe(
      "deepseek",
    );
    expect(matchProviderBrand({ name: "Alibaba Cloud" })).toBe("alibaba");
    expect(matchProviderBrand({ name: "Custom relay" })).toBeUndefined();
  });

  it("validates ids and renders a self-contained svg", () => {
    expect(isProviderIcon("deepseek")).toBe(true);
    expect(isProviderIcon("generic")).toBe(true);
    expect(isProviderIcon("wave")).toBe(false);
    expect(providerBrandSvg("deepseek", 12)).toContain('width="12"');
    expect(providerBrandSvg("deepseek", 12)).toContain("<path");
    expect(providerBrandSvg("missing", 12)).toContain("<svg");
  });

  it("ships a broad, unique catalog", () => {
    expect(PROVIDER_BRANDS.length).toBeGreaterThan(100);
    expect(new Set(PROVIDER_BRANDS.map((brand) => brand.id)).size).toBe(PROVIDER_BRANDS.length);
    for (const brand of PROVIDER_BRANDS) {
      expect(brand.aliases.length).toBeGreaterThan(0);
      expect(brand.viewBox).toContain("0 0");
      expect(brand.body.length).toBeGreaterThan(0);
    }
  });
});
