import { describe, expect, it } from "vitest";
import {
  isSafeTarballEntry,
  normalizeDshMarketIndex,
  queryDshMarket,
} from "./dsh-market";

const index = {
  format: 1,
  metadata: {
    categories: {
      theme: { title: { en: "Themes", zh: "主题" } },
      tool: { title: { en: "Tools", zh: "工具" } },
    },
  },
  plugins: [
    {
      name: "dsh-theme-dracula",
      title: { en: "Dracula theme", zh: "德古拉主题" },
      description: { en: "A dark palette", zh: "深色调色板" },
      repository: { url: "https://github.com/example/dsh", directory: "themes/dracula" },
      metadata: { category: "theme" },
      versions: [
        { version: "1.0.0", publishTimestamp: 100, engines: { dsh: ">=1" } },
        { version: "1.2.0", publishTimestamp: 200, engines: {} },
      ],
    },
    {
      name: "@scope/clock-tool",
      title: { en: "Clock" },
      description: { en: "Shows a clock", zh: "显示时钟" },
      metadata: { category: "tool" },
      versions: [{ version: "0.3.0", publishTimestamp: 50, engines: { dsh: ">=2" } }],
    },
    { title: { en: "No name" }, versions: [{ version: "1.0.0" }] },
    { name: "no-versions", versions: [] },
  ],
};

describe("normalizeDshMarketIndex", () => {
  it("parses format 1 entries, picks the newest version and keeps both locales", () => {
    const parsed = normalizeDshMarketIndex(index, "https://example.test/index.json");
    expect(parsed.source).toBe("https://example.test/index.json");
    expect(parsed.entries.map((entry) => entry.name)).toEqual([
      "dsh-theme-dracula",
      "@scope/clock-tool",
    ]);
    const theme = parsed.entries[0];
    expect(theme.version).toBe("1.2.0");
    expect(theme.title).toEqual({ en: "Dracula theme", zh: "德古拉主题" });
    expect(theme.repository).toBe("https://github.com/example/dsh#themes/dracula");
    expect(theme.category).toBe("theme");
    expect(theme.engines).toEqual({});
    const tool = parsed.entries[1];
    expect(tool.title).toEqual({ en: "Clock", zh: undefined });
    expect(tool.engines).toEqual({ dsh: ">=2" });
    expect(parsed.categories).toEqual([
      { id: "theme", title: { en: "Themes", zh: "主题" } },
      { id: "tool", title: { en: "Tools", zh: "工具" } },
    ]);
  });

  it("rejects documents that are not format 1", () => {
    expect(() => normalizeDshMarketIndex({ format: 2, plugins: [] }, "x")).toThrowError(
      /Unexpected dsh market index format/,
    );
    expect(() => normalizeDshMarketIndex({}, "x")).toThrowError(/format/);
  });
});

describe("queryDshMarket", () => {
  const parsed = normalizeDshMarketIndex(index, "https://example.test/index.json");

  it("matches names and localized copy", () => {
    expect(queryDshMarket(parsed, { query: "dracula" }).entries).toHaveLength(1);
    expect(queryDshMarket(parsed, { query: "显示时钟" }).entries[0].name).toBe(
      "@scope/clock-tool",
    );
    expect(queryDshMarket(parsed, { query: "clock" }).total).toBe(1);
  });

  it("filters by category and caps the limit", () => {
    expect(queryDshMarket(parsed, { category: "tool" }).entries).toHaveLength(1);
    expect(queryDshMarket(parsed, { category: "missing" }).entries).toHaveLength(0);
    expect(queryDshMarket(parsed, { limit: 1 }).entries).toHaveLength(1);
    expect(queryDshMarket(parsed, { limit: 1 }).total).toBe(2);
    expect(queryDshMarket(parsed, { limit: 0 }).entries).toHaveLength(1);
    expect(queryDshMarket(parsed, { limit: 999 }).entries).toHaveLength(2);
  });
});

describe("isSafeTarballEntry", () => {
  it("accepts regular npm entries", () => {
    expect(isSafeTarballEntry("package/package.json")).toBe(true);
    expect(isSafeTarballEntry("./package/lib/index.js")).toBe(true);
    expect(isSafeTarballEntry("")).toBe(true);
  });

  it("rejects absolute paths, traversal and entries outside the root", () => {
    expect(isSafeTarballEntry("/etc/passwd")).toBe(false);
    expect(isSafeTarballEntry("package/../../escape")).toBe(false);
    expect(isSafeTarballEntry("../package.json")).toBe(false);
    expect(isSafeTarballEntry("other/file.js")).toBe(false);
  });
});
