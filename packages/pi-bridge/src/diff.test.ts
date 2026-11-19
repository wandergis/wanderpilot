import { describe, expect, it } from "vitest";
import { createFileDiff } from "./diff";

describe("createFileDiff", () => {
  it("returns nothing when content is unchanged", () => {
    expect(createFileDiff("a.txt", "same\n", "same\n")).toBeUndefined();
  });

  it("marks a new file as created", () => {
    const diff = createFileDiff("notes/a.txt", undefined, "one\ntwo\n");
    expect(diff?.status).toBe("created");
    expect(diff?.additions).toBe(2);
    expect(diff?.deletions).toBe(0);
    expect(diff?.hunks).toHaveLength(1);
    expect(diff?.hunks[0]).toMatchObject({ oldLines: 0, newLines: 2, newStart: 1 });
    expect(diff?.hunks[0]?.lines.map((line) => line.type)).toEqual(["add", "add"]);
  });

  it("marks a removed file as deleted", () => {
    const diff = createFileDiff("notes/a.txt", "one\ntwo\n", undefined);
    expect(diff?.status).toBe("deleted");
    expect(diff?.additions).toBe(0);
    expect(diff?.deletions).toBe(2);
    expect(diff?.before).toBe("one\ntwo\n");
  });

  it("keeps line numbers for a single replacement", () => {
    const diff = createFileDiff("a.txt", "a\nb\nc\n", "a\nB\nc\n");
    expect(diff?.status).toBe("modified");
    expect(diff?.additions).toBe(1);
    expect(diff?.deletions).toBe(1);
    expect(diff?.hunks).toHaveLength(1);
    expect(diff?.hunks[0]?.lines).toEqual([
      { type: "ctx", text: "a", oldLine: 1, newLine: 1 },
      { type: "del", text: "b", oldLine: 2 },
      { type: "add", text: "B", newLine: 2 },
      { type: "ctx", text: "c", oldLine: 3, newLine: 3 },
    ]);
  });

  it("trims context to three lines around a change", () => {
    const before = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`).join("\n");
    const after = before.replace("line 20", "line twenty");
    const diff = createFileDiff("big.txt", before, after);
    expect(diff?.hunks).toHaveLength(1);
    const lines = diff?.hunks[0]?.lines ?? [];
    expect(lines).toHaveLength(8);
    expect(lines[0]?.text).toBe("line 17");
    expect(lines.at(-1)?.text).toBe("line 23");
  });

  it("splits distant changes into separate hunks", () => {
    const before = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`).join("\n");
    const after = before.replace("line 5", "line five").replace("line 35", "line thirty-five");
    const diff = createFileDiff("big.txt", before, after);
    expect(diff?.hunks).toHaveLength(2);
    expect(diff?.additions).toBe(2);
    expect(diff?.deletions).toBe(2);
  });

  it("does not diff binary content", () => {
    const diff = createFileDiff("image.bin", undefined, "a\u0000b");
    expect(diff?.binary).toBe(true);
    expect(diff?.truncated).toBe(true);
    expect(diff?.hunks).toEqual([]);
    expect(diff?.before).toBeUndefined();
  });

  it("skips snapshots for oversized files", () => {
    const huge = "x".repeat(500_000);
    const diff = createFileDiff("huge.txt", huge, `${huge}y`);
    expect(diff?.truncated).toBe(true);
    expect(diff?.before).toBeUndefined();
  });

  it("treats a missing trailing newline as content, not an empty line", () => {
    const diff = createFileDiff("a.txt", "one\n", "one\ntwo");
    expect(diff?.additions).toBe(1);
    expect(diff?.hunks[0]?.lines.map((line) => line.text)).toEqual(["one", "two"]);
  });
});
