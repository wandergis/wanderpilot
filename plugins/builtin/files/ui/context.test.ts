import { describe, expect, it } from "vitest";
// @ts-expect-error plugin UI ships as plain ESM, outside the workspace tsconfig
import { createProvider } from "./context.mjs";

const tree = [
  "README.md",
  "package.json",
  ".npmrc",
  "docs/memory.md",
  "docs/plugin-api.md",
  "src/components/recess-widget.tsx",
  "src/recess/icons/dark.svg",
];

const provider = createProvider({
  services: {
    files: {
      tree: async () => tree,
      read: async (path: string) => ({ relativePath: path, content: "", kind: "text", name: path }),
    },
  },
});

describe("workspace context provider", () => {
  it("browses shallow project files when the query is empty", async () => {
    const found = await provider.search("");
    expect(found.map((entry: { id: string }) => entry.id)).toEqual([
      "README.md",
      "package.json",
      "docs/memory.md",
      "docs/plugin-api.md",
      "src/components/recess-widget.tsx",
      "src/recess/icons/dark.svg",
    ]);
  });

  it("keeps dotfiles behind an explicit query", async () => {
    expect((await provider.search("")).some((entry: { id: string }) => entry.id === ".npmrc")).toBe(
      false,
    );
    expect((await provider.search("npmrc")).map((entry: { id: string }) => entry.id)).toEqual([
      ".npmrc",
    ]);
  });

  it("ranks name matches before path matches", async () => {
    const found = await provider.search("ss");
    expect(found.map((entry: { id: string }) => entry.id)).toEqual([
      "src/components/recess-widget.tsx",
      "src/recess/icons/dark.svg",
    ]);
  });
});
