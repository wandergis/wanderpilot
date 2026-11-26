import { describe, expect, it } from "vitest";
// @ts-expect-error plugin modules ship as plain ESM, outside the workspace tsconfig
import { matchesFilter, shortId } from "./session-key.mjs";

const uuid = "01a217f1-09ac-74cf-a6c7-cf5d052e36c9";

describe("shortId", () => {
  it("takes four of the timestamp and four of the random group", () => {
    expect(shortId(uuid)).toBe("01a2-09ac");
  });

  it("tells apart two sessions created in the same millisecond", () => {
    // The real collision that broke the first version: same timestamp prefix,
    // different random group.
    const a = "01a217ed-f409-746d-8f00-000000000001";
    const b = "01a217ed-00db-7460-9a1a-000000000002";
    expect(shortId(a)).not.toBe(shortId(b));
  });

  it("survives a missing or malformed id", () => {
    expect(shortId(undefined)).toBe("-");
    expect(shortId("")).toBe("-");
    expect(shortId("abc")).toBe("abc-");
  });
});

describe("matchesFilter", () => {
  const session = {
    id: uuid,
    name: undefined,
    firstMessage: "typeof null 返回 object",
  };

  it("matches everything when the filter is empty", () => {
    expect(matchesFilter(session, "")).toBe(true);
  });

  it("matches the first message", () => {
    expect(matchesFilter(session, "typeof")).toBe(true);
  });

  it("matches the name when there is one", () => {
    expect(matchesFilter({ ...session, name: "插件图标迁移" }, "图标")).toBe(true);
  });

  it("matches the short id exactly as printed", () => {
    expect(matchesFilter(session, "01a2-09ac")).toBe(true);
  });

  it("matches the id without the hyphen", () => {
    expect(matchesFilter(session, "01a209ac")).toBe(true);
  });

  it("matches a fragment of the id", () => {
    expect(matchesFilter(session, "09ac")).toBe(true);
    expect(matchesFilter(session, "01a2")).toBe(true);
  });

  it("is case-insensitive", () => {
    expect(matchesFilter(session, "01A2-09AC")).toBe(true);
  });

  it("does not match an id fragment the session does not have", () => {
    expect(matchesFilter(session, "ffff")).toBe(false);
  });
});