import { describe, expect, it } from "vitest";
import {
  EN_MESSAGES,
  ZH_CN_MESSAGES,
  formatCompactAge,
  createScopedTranslator,
  resolveLocale,
  storedLocalePreference,
  translate,
} from "./i18n";

describe("i18n catalogs", () => {
  it("keeps both locales on the same key set", () => {
    expect(Object.keys(ZH_CN_MESSAGES).sort()).toEqual(Object.keys(EN_MESSAGES).sort());
  });

  it("has no empty translations", () => {
    for (const [key, value] of Object.entries(ZH_CN_MESSAGES)) {
      expect(value.trim(), key).not.toBe("");
    }
  });

  it("interpolates named params and keeps unknown placeholders", () => {
    expect(translate("en", "chat.turn", { index: 2, text: "hi" })).toBe("Turn 2: hi");
    expect(translate("zh-CN", "app.models.other", { count: 3 })).toBe("3 个模型");
    expect(translate("en", "chat.turn", { index: 1 })).toBe("Turn 1: {text}");
  });

  it("falls back to English and then the key", () => {
    expect(translate("zh-CN", "app.status.ready")).not.toBe("app.status.ready");
    expect(translate("zh-CN", "missing.key")).toBe("missing.key");
  });

  it("resolves plugin catalogs before the core catalog", () => {
    const t = createScopedTranslator("zh-CN", {
      en: { "browser.newTab": "New tab", "shared.core": "plugin wins" },
      "zh-CN": { "browser.newTab": "新建标签页" },
    });
    expect(t("browser.newTab")).toBe("新建标签页");
    expect(t("shared.core")).toBe("plugin wins");
  });

  it("falls back to plugin English, then the core catalog", () => {
    const t = createScopedTranslator("zh-CN", {
      en: { "browser.reload": "Reload" },
    });
    expect(t("browser.reload")).toBe("Reload");
    expect(t("app.status.ready")).toBe(ZH_CN_MESSAGES["app.status.ready"]);
    expect(t("missing.key")).toBe("missing.key");
  });

  it("treats an unset preference as following the system", () => {
    // The subtle failure: `settings.language ?? "en"` looks like a harmless
    // default but freezes the interface in English on a Chinese Mac.
    expect(storedLocalePreference(undefined)).toBe("system");
    expect(storedLocalePreference("system")).toBe("system");
    expect(storedLocalePreference("en")).toBe("en");
    expect(storedLocalePreference("zh-CN")).toBe("zh-CN");
    expect(resolveLocale(storedLocalePreference(undefined), "zh-Hans-CN")).toBe("zh-CN");
  });

  it("resolves system preference from the OS locale", () => {
    expect(resolveLocale("system", "zh-Hans-CN")).toBe("zh-CN");
    expect(resolveLocale("system", "en-US")).toBe("en");
    expect(resolveLocale("zh-CN", "en-US")).toBe("zh-CN");
    expect(resolveLocale(undefined, "zh-CN")).toBe("zh-CN");
  });

  it("formats compact ages per locale", () => {
    const now = new Date().toISOString();
    expect(formatCompactAge("en", now)).toBe("now");
    expect(formatCompactAge("zh-CN", now)).toBe("刚刚");
    const hourAgo = new Date(Date.now() - 3 * 3600_000).toISOString();
    expect(formatCompactAge("en", hourAgo)).toBe("3h");
    expect(formatCompactAge("zh-CN", hourAgo)).toBe("3 小时");
    const yesterday = new Date(Date.now() - 30 * 3600_000).toISOString();
    expect(formatCompactAge("en", yesterday)).toBe("yesterday");
    expect(formatCompactAge("zh-CN", yesterday)).toBe("昨天");
  });
});
