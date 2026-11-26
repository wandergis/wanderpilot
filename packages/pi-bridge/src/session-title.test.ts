import { describe, expect, it } from "vitest";
import {
  TITLE_MAX_LENGTH,
  cleanTitle,
  hasNamingMaterial,
  titlePrompt,
} from "./session-title.js";

describe("cleanTitle", () => {
  it("keeps a plain answer as-is", () => {
    expect(cleanTitle("修复登录崩溃")).toBe("修复登录崩溃");
  });

  it("strips quotes the model added", () => {
    expect(cleanTitle('"修复登录崩溃"')).toBe("修复登录崩溃");
    expect(cleanTitle("「插件图标迁移」")).toBe("插件图标迁移");
    expect(cleanTitle("“Toast 层级”")).toBe("Toast 层级");
  });

  it("strips a leading label", () => {
    expect(cleanTitle("Title: Fix the toast z-index")).toBe("Fix the toast z-index");
    expect(cleanTitle("标题：插件图标迁移")).toBe("插件图标迁移");
  });

  it("keeps only the first line", () => {
    expect(cleanTitle("修复登录崩溃\n\n这个会话在处理崩溃问题")).toBe("修复登录崩溃");
  });

  it("drops a fenced code block wrapper", () => {
    expect(cleanTitle("```\n修复登录崩溃\n```")).toBe("修复登录崩溃");
  });

  it("drops markdown emphasis and a trailing full stop", () => {
    expect(cleanTitle("**Fix the toast overlap**.")).toBe("Fix the toast overlap");
    expect(cleanTitle("修复登录崩溃。")).toBe("修复登录崩溃");
  });

  it("cuts on a word boundary in a spaced language", () => {
    const long = "Fix the toast stack so it stops covering the progress cards";
    const out = cleanTitle(long);
    expect(out.endsWith("…")).toBe(true);
    // The whole point of the word boundary: no trailing half-word. "so" is a word;
    // "cover" would not be.
    const body = out.slice(0, -1).trimEnd();
    expect(body.split(" ").every((word) => long.split(" ").includes(word))).toBe(true);
  });

  it("cuts by character count when the language has no spaces", () => {
    // Long enough to force the cut, so the assertion is about the cut and not
    // about this fixture happening to be short.
    const long = "把整个右侧面板的图标体系全面迁移到 lucide 并统一描边和网格尺寸";
    expect(long.length).toBeGreaterThan(TITLE_MAX_LENGTH);
    const out = cleanTitle(long);
    // maxLength counts characters, so 24 CJK characters + the ellipsis.
    expect(out.length).toBeLessThanOrEqual(TITLE_MAX_LENGTH + 1);
    expect(out.endsWith("…")).toBe(true);
    // The visible body is a prefix of the original, never a re-flowed sentence.
    expect(long.startsWith(out.slice(0, -1).trimEnd())).toBe(true);
  });

  it("treats an empty reply as no title", () => {
    expect(cleanTitle("")).toBe("");
    expect(cleanTitle("   ")).toBe("");
    expect(cleanTitle('""')).toBe("");
  });

  it("does not eat an apostrophe inside a word", () => {
    expect(cleanTitle("Fix the user's avatar")).toBe("Fix the user's avatar");
  });
});

describe("titlePrompt", () => {
  it("includes both turns", () => {
    const prompt = titlePrompt({ userText: "toast 盖住进度卡", assistantText: "改了 z-index" });
    expect(prompt).toContain("toast 盖住进度卡");
    expect(prompt).toContain("改了 z-index");
  });

  it("truncates a long turn rather than feeding it whole", () => {
    const prompt = titlePrompt({ userText: "x".repeat(5000), assistantText: "y".repeat(5000) });
    expect(prompt.length).toBeLessThan(2000);
    expect(prompt).toContain("…");
  });

  it("collapses newlines so the prompt stays one block", () => {
    const prompt = titlePrompt({ userText: "a\n\n\nb", assistantText: "c" });
    expect(prompt).toContain("a b");
  });
});

describe("hasNamingMaterial", () => {
  it("needs both sides", () => {
    expect(hasNamingMaterial({ userText: "hi", assistantText: "hello" })).toBe(true);
    expect(hasNamingMaterial({ userText: "hi" })).toBe(false);
    expect(hasNamingMaterial({ assistantText: "hello" })).toBe(false);
    expect(hasNamingMaterial({ userText: "  ", assistantText: "  " })).toBe(false);
  });
});