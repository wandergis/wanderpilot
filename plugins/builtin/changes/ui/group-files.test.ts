import { describe, expect, it } from "vitest";
// @ts-expect-error plugin UI ships as plain ESM, outside the workspace tsconfig
import { baseNameOf, directoryOf, groupByDirectory, groupStat } from "./group-files.mjs";

describe("directoryOf", () => {
  it("takes everything before the last separator", () => {
    expect(directoryOf("src/components/button.tsx")).toBe("src/components");
  });

  it("returns empty for a root file", () => {
    expect(directoryOf("README.md")).toBe("");
  });

  it("handles a Windows separator", () => {
    // The relative path arrives with whatever the platform uses; treating a
    // backslash as part of the name would put every file in one bucket.
    expect(directoryOf("src\\main\\index.ts")).toBe("src\\main");
  });

  it("survives a missing value", () => {
    expect(directoryOf(undefined)).toBe("");
    expect(directoryOf(null)).toBe("");
  });
});

describe("baseNameOf", () => {
  it("returns the file name", () => {
    expect(baseNameOf("src/components/button.tsx")).toBe("button.tsx");
  });

  it("returns the whole path when there is no directory", () => {
    expect(baseNameOf("README.md")).toBe("README.md");
  });

  it("handles a Windows separator", () => {
    expect(baseNameOf("src\\main\\index.ts")).toBe("index.ts");
  });
});

describe("groupByDirectory", () => {
  const entries = [
    { relativePath: "src/a.ts", additions: 3, deletions: 1 },
    { relativePath: "README.md", additions: 1, deletions: 0 },
    { relativePath: "src/b.ts", additions: 2, deletions: 0 },
    { relativePath: "packages/x/c.ts", additions: 5, deletions: 4 },
  ];

  it("puts files from the same directory together", () => {
    const groups = groupByDirectory(entries);
    const src = groups.find((g) => g.directory === "src");
    expect(src?.items.map((i: { relativePath: string }) => i.relativePath)).toEqual([
      "src/a.ts",
      "src/b.ts",
    ]);
  });

  it("keeps the caller's order instead of sorting", () => {
    // The caller has already sorted by path; re-sorting here would silently
    // reorder the list under it.
    const groups = groupByDirectory(entries);
    expect(groups.map((g) => g.directory)).toEqual(["src", "", "packages/x"]);
  });

  it("groups root files under one heading", () => {
    const groups = groupByDirectory([
      { relativePath: "README.md" },
      { relativePath: "LICENSE" },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].directory).toBe("");
    expect(groups[0].items).toHaveLength(2);
  });

  it("handles an empty list", () => {
    expect(groupByDirectory([])).toEqual([]);
    expect(groupByDirectory(undefined)).toEqual([]);
  });

  it("does not merge a nested directory into its parent", () => {
    // `src/a.ts` and `src/deep/b.ts` are different areas of the tree; folding
    // them together would hide that.
    const groups = groupByDirectory([
      { relativePath: "src/a.ts" },
      { relativePath: "src/deep/b.ts" },
    ]);
    expect(groups.map((g) => g.directory)).toEqual(["src", "src/deep"]);
  });
});

describe("groupStat", () => {
  it("adds up the group's changes", () => {
    const group = {
      directory: "src",
      items: [
        { relativePath: "src/a.ts", additions: 3, deletions: 1 },
        { relativePath: "src/b.ts", additions: 2, deletions: 5 },
      ],
    };
    expect(groupStat(group)).toEqual({ additions: 5, deletions: 6, count: 2 });
  });

  it("treats a missing count as zero", () => {
    const group = { directory: "src", items: [{ relativePath: "src/a.ts" }] };
    expect(groupStat(group)).toEqual({ additions: 0, deletions: 0, count: 1 });
  });

  it("survives nothing at all", () => {
    expect(groupStat(undefined)).toEqual({ additions: 0, deletions: 0, count: 0 });
  });
});