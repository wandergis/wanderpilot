import { describe, expect, it } from "vitest";
import { createFileDiff } from "./diff";
import { revertHunkText } from "./hunks";

const before = [
  "alpha",
  "beta",
  "gamma",
  "delta",
  "epsilon",
  "zeta",
  "eta",
  "theta",
  "iota",
  "kappa",
  "lambda",
  "mu",
].join("\n");

describe("hunk-level revert", () => {
  it("undoes one hunk and leaves the other change intact", () => {
    const after = [
      "ALPHA",
      "beta",
      "gamma",
      "delta",
      "epsilon",
      "zeta",
      "eta",
      "theta",
      "iota",
      "kappa",
      "lambda",
      "MU",
    ].join("\n");
    const diff = createFileDiff("a.txt", before, after);
    expect(diff?.hunks).toHaveLength(2);

    const firstReverted = revertHunkText(after, diff!.hunks[0]);
    expect(firstReverted).toContain("alpha");
    expect(firstReverted).toContain("MU");

    const second = createFileDiff("a.txt", before, firstReverted);
    const fullyReverted = revertHunkText(firstReverted, second!.hunks[0]);
    expect(fullyReverted).toBe(before);
  });

  it("restores deleted lines at the right offset", () => {
    const removed = ["alpha", "beta", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu"].join("\n");
    const diff = createFileDiff("a.txt", before, removed);
    expect(diff?.hunks).toHaveLength(1);
    expect(revertHunkText(removed, diff!.hunks[0])).toBe(before);
  });

  it("preserves the trailing newline", () => {
    const source = "one\ntwo\n";
    const target = "one\nTWO\n";
    const diff = createFileDiff("a.txt", source, target);
    expect(revertHunkText(target, diff!.hunks[0])).toBe(source);
  });

  it("rejects a hunk that no longer matches the file", () => {
    const after = `${before}\nEXTRA`;
    const diff = createFileDiff("a.txt", before, after);
    expect(() => revertHunkText("unrelated", diff!.hunks[0])).toThrow(
      /no longer matches/,
    );
  });
});
