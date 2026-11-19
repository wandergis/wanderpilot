import { describe, expect, it } from "vitest";
import { matchGlob } from "./glob";

describe("matchGlob", () => {
  it("matches bare file names at any depth", () => {
    expect(matchGlob("AGENTS.md", "AGENTS.md")).toBe(true);
    expect(matchGlob("AGENTS.md", "docs/AGENTS.md")).toBe(true);
    expect(matchGlob("AGENTS.md", "docs/AGENTS.md.bak")).toBe(false);
  });

  it("matches directory prefixes", () => {
    expect(matchGlob("packages/plugin-api", "packages/plugin-api/src/types.ts")).toBe(true);
  });

  it("supports star and globstar", () => {
    expect(matchGlob("**/*.md", "docs/readme.md")).toBe(true);
    expect(matchGlob("**/*.md", "readme.md")).toBe(true);
    expect(matchGlob("*.json", "package.json")).toBe(true);
    expect(matchGlob("*.json", "core/package.json")).toBe(false);
    expect(matchGlob("src/*.ts", "src/index.ts")).toBe(true);
    expect(matchGlob("src/*.ts", "src/nested/index.ts")).toBe(false);
    expect(matchGlob("**/plugin-*.json", "a/b/plugin-api.json")).toBe(true);
  });

  it("supports single-character wildcards", () => {
    expect(matchGlob("v?.json", "v1.json")).toBe(true);
    expect(matchGlob("v?.json", "v12.json")).toBe(false);
  });
});
