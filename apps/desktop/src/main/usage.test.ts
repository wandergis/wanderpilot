import { describe, expect, it } from "vitest";
import { SESSION_LABEL_MAX, parseSessionStamp, sessionTitle } from "./usage";

/**
 * Pi writes session files as `<isoTimestamp>_<uuid>.jsonl`, with colons and the
 * dot replaced by dashes so the name is safe on every filesystem. That form is
 * not parseable as a date, which silently turned every session row into a raw
 * file name.
 */
describe("parseSessionStamp", () => {
  it("reads the filesystem-safe form Pi actually writes", () => {
    const at = parseSessionStamp("2026-11-21T03-16-42-469Z");
    expect(at).toBe(Date.parse("2026-11-21T03:16:42.469Z"));
  });

  it("accepts a plain ISO stamp too", () => {
    expect(parseSessionStamp("2026-11-21T03:16:42.469Z")).toBe(
      Date.parse("2026-11-21T03:16:42.469Z"),
    );
  });

  it("returns undefined rather than a bogus date", () => {
    expect(parseSessionStamp(undefined)).toBeUndefined();
    expect(parseSessionStamp("")).toBeUndefined();
    expect(parseSessionStamp("not-a-date")).toBeUndefined();
    expect(parseSessionStamp("2026-11-21")).toBe(Date.parse("2026-11-21"));
  });
});

describe("sessionTitle", () => {
  it("uses the name when the session has one", () => {
    expect(sessionTitle("typeof null 的返回值", "fallback")).toBe("typeof null 的返回值");
  });

  it("falls back when there is no text", () => {
    expect(sessionTitle(undefined, "11-23 13:08")).toBe("11-23 13:08");
    expect(sessionTitle("   ", "11-23 13:08")).toBe("11-23 13:08");
  });

  it("drops the memory block the app appends to a user turn", () => {
    const raw = 'aa 你可以做些啥\n\n<workbench-memory scopes="global,project">\n# 长期记忆\n…\n</workbench-memory>';
    expect(sessionTitle(raw, "fallback")).toBe("aa 你可以做些啥");
  });

  it("drops a context block too, not just memory", () => {
    const raw = "分析一下夜盘走势\n\n<workbench-context>\n…\n</workbench-context>";
    expect(sessionTitle(raw, "fallback")).toBe("分析一下夜盘走势");
  });

  it("keeps a skill invocation readable", () => {
    const raw = '<skill name="plugin-development" location="/x">\nbody\n</skill>\n\n修一下插件';
    expect(sessionTitle(raw, "fallback")).toBe("/skill:plugin-development 修一下插件");
  });

  it("shortens a long first message and marks the cut", () => {
    const long = "用一个词说明 JavaScript 里 typeof null 返回什么，只回答那个词，别的话都不要说";
    const out = sessionTitle(long, "fallback");
    expect(out.length).toBeLessThanOrEqual(SESSION_LABEL_MAX + 1);
    expect(out.endsWith("…")).toBe(true);
    expect(long.startsWith(out.slice(0, -1).trimEnd())).toBe(true);
  });
});
