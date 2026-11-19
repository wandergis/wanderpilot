import { describe, expect, it } from "vitest";
import { editability, isStale, MAX_EDIT_BYTES } from "./file-edit";

describe("file editing guards", () => {
  it("accepts text files below the size limit", () => {
    expect(editability(1024, Buffer.from("const value = 1;\n"))).toEqual({ ok: true });
  });

  it("rejects oversized and binary files with a reason", () => {
    expect(editability(MAX_EDIT_BYTES + 1, Buffer.from("x"))).toEqual({
      ok: false,
      reason: "File is larger than 1 MB.",
    });
    expect(editability(16, Buffer.from([0, 1, 2, 3]))).toEqual({
      ok: false,
      reason: "Binary files cannot be edited as text.",
    });
  });

  it("detects a file that changed after it was opened", () => {
    expect(isStale("2026-11-14T10:00:00.000Z", "2026-11-14T10:00:00.000Z")).toBe(false);
    expect(isStale("2026-11-14T10:00:01.000Z", "2026-11-14T10:00:00.000Z")).toBe(true);
    expect(isStale("2026-11-14T10:00:01.000Z")).toBe(false);
  });
});
