import { describe, expect, it } from "vitest";
import { localizeManifest, parsePluginNls } from "./nls";
import type { PluginManifest } from "./manifest";

const manifest = {
  id: "demo.plugin",
  name: "%name%",
  version: "0.1.0",
  apiVersion: "1.0",
  description: "%description%",
  main: "main.mjs",
  capabilities: [],
  activationEvents: ["onStartup"],
  extensionDependencies: [],
  contributes: {
    commands: [{ id: "demo.run", title: "%command.run%", palette: true }],
    ui: [{ id: "demo.panel", slot: "chat.aside", title: "%panel%", entry: "ui/panel.mjs", order: 10 }],
    themes: [],
    skills: [],
    chatBlocks: [],
    context: [],
    menus: [{ id: "demo.menu", command: "demo.run", location: "files.context", title: "%menu.run%", order: 10 }],
    fileViewers: [],
    artifactRenderers: [],
  },
} as unknown as PluginManifest;

const nls = parsePluginNls({
  en: {
    name: "Demo",
    description: "English description",
    "command.run": "Run demo",
    panel: "Demo panel",
    "menu.run": "Run from menu",
  },
  "zh-CN": {
    name: "演示",
    "command.run": "运行演示",
    panel: "演示面板",
  },
});

describe("localizeManifest", () => {
  it("returns the manifest untouched without a catalog", () => {
    expect(localizeManifest(manifest, undefined, "zh-CN")).toBe(manifest);
  });

  it("resolves placeholders for the active locale", () => {
    const localized = localizeManifest(manifest, nls, "zh-CN");
    expect(localized.name).toBe("演示");
    expect(localized.contributes.commands[0]?.title).toBe("运行演示");
    expect(localized.contributes.ui[0]?.title).toBe("演示面板");
    expect(localized.contributes.menus[0]?.title).toBe("Run from menu");
  });

  it("falls back to English and then to the bare key", () => {
    const localized = localizeManifest(manifest, nls, "en");
    expect(localized.name).toBe("Demo");
    expect(localized.description).toBe("English description");
    expect(localized.contributes.commands[0]?.title).toBe("Run demo");

    const partial = parsePluginNls({ "zh-CN": { name: "演示" } });
    const fallback = localizeManifest(manifest, partial, "zh-CN");
    expect(fallback.name).toBe("演示");
    expect(fallback.description).toBe("description");
    expect(fallback.contributes.menus[0]?.title).toBe("menu.run");
  });

  it("leaves plain strings alone", () => {
    const plain = { ...manifest, name: "Demo" } as PluginManifest;
    expect(localizeManifest(plain, nls, "zh-CN").name).toBe("Demo");
  });
});

describe("parsePluginNls", () => {
  it("drops non-object locales and non-string messages", () => {
    const parsed = parsePluginNls({
      en: { ok: "yes", bad: 3 },
      broken: [],
      "zh-CN": "nope",
    });
    expect(parsed).toEqual({ en: { ok: "yes" } });
  });

  it("returns undefined when nothing usable is left", () => {
    expect(parsePluginNls(null)).toBeUndefined();
    expect(parsePluginNls({ en: {} })).toBeUndefined();
  });
});
