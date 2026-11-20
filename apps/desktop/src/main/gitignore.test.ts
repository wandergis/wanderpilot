import { describe, expect, it } from "vitest";
import { isIgnored, parseGitignore } from "./gitignore";

const ignored = (body: string, path: string, isDirectory = false, base = "") =>
  isIgnored(parseGitignore(body, base), path, isDirectory);

describe("gitignore matcher", () => {
  it("ignores a bare name at any depth", () => {
    expect(ignored("node_modules", "node_modules")).toBe(true);
    expect(ignored("node_modules", "packages/app/node_modules")).toBe(true);
    expect(ignored("node_modules", "packages/app/src/index.ts")).toBe(false);
  });

  it("anchors a pattern that contains a slash", () => {
    // `build/out` with a slash is relative to the ignore file, so a nested
    // `src/build/out` must survive.
    expect(ignored("build/out", "build/out")).toBe(true);
    expect(ignored("build/out", "src/build/out")).toBe(false);
    expect(ignored("/top.txt", "top.txt")).toBe(true);
    expect(ignored("/top.txt", "sub/top.txt")).toBe(false);
  });

  it("treats a trailing slash as directory-only", () => {
    expect(ignored("dist/", "dist", true)).toBe(true);
    expect(ignored("dist/", "dist", false)).toBe(false);
  });

  it("supports globs on the file name and across segments", () => {
    expect(ignored("*.log", "logs/app.log")).toBe(true);
    expect(ignored("*.log", "app.log")).toBe(true);
    expect(ignored("*.log", "app.txt")).toBe(false);
    expect(ignored("docs/**/draft.md", "docs/a/b/draft.md")).toBe(true);
    expect(ignored("docs/**/draft.md", "docs/draft.md")).toBe(true);
    expect(ignored("temp?", "temp1")).toBe(true);
    expect(ignored("temp?", "temp12")).toBe(false);
  });

  it("lets a later negation rescue a file", () => {
    expect(ignored("*.log\n!keep.log", "keep.log")).toBe(false);
    expect(ignored("*.log\n!keep.log", "other.log")).toBe(true);
  });

  it("only applies a nested rule below the directory that declared it", () => {
    // `.gitignore` inside `packages/app` cannot hide a root-level `dist`.
    expect(ignored("dist", "packages/app/dist", true, "packages/app")).toBe(true);
    expect(ignored("dist", "dist", true, "packages/app")).toBe(false);
  });

  it("skips comments and blank lines", () => {
    expect(ignored("# *.log\n\n", "app.log")).toBe(false);
  });
});