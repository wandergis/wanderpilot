import { describe, expect, it } from "vitest";
import { MAX_DRAFT_LENGTH, MAX_DRAFTS, sanitizeDrafts } from "./drafts";

describe("composer drafts", () => {
  it("keeps text keyed by session id", () => {
    expect(sanitizeDrafts({ "session-1": "hello" })).toEqual({ "session-1": "hello" });
  });

  it("drops empty, non-string and path-like keys", () => {
    expect(
      sanitizeDrafts({
        "session-1": "",
        "session-2": 42,
        "../escape": "nope",
        "with space": "nope",
        "ok.key_3": "kept",
      }),
    ).toEqual({ "ok.key_3": "kept" });
  });

  it("caps each draft", () => {
    const value = "x".repeat(MAX_DRAFT_LENGTH + 100);
    expect(sanitizeDrafts({ s: value }).s).toHaveLength(MAX_DRAFT_LENGTH);
  });

  it("caps the number of stored drafts and keeps the newest", () => {
    const input = Object.fromEntries(
      Array.from({ length: MAX_DRAFTS + 5 }, (_, index) => [`s${index}`, `draft ${index}`]),
    );
    const output = sanitizeDrafts(input);
    expect(Object.keys(output)).toHaveLength(MAX_DRAFTS);
    expect(output.s0).toBeUndefined();
    expect(output[`s${MAX_DRAFTS + 4}`]).toBe(`draft ${MAX_DRAFTS + 4}`);
  });

  it("ignores junk input", () => {
    expect(sanitizeDrafts(undefined)).toEqual({});
    expect(sanitizeDrafts("text")).toEqual({});
    expect(sanitizeDrafts(["a"])).toEqual({});
  });
});
