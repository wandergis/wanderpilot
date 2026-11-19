import { describe, expect, it } from "vitest";
import { adoptLegacyProfile, type AdoptDeps } from "./legacy-profile";

function deps(fs: Record<string, string[]>): AdoptDeps & { moves: Array<[string, string]> } {
  const moves: Array<[string, string]> = [];
  return {
    moves,
    exists: (path) => path in fs,
    isEmpty: (path) => fs[path].length === 0,
    move: (from, to) => {
      moves.push([from, to]);
      fs[to] = fs[from];
    },
  };
}

describe("adoptLegacyProfile", () => {
  it("moves the previous profile when the new location does not exist", () => {
    const fs = { "/old/workbench": ["sessions"] };
    const d = deps(fs);
    expect(adoptLegacyProfile("/new/workbench", "/old/workbench", d)).toBe(true);
    expect(d.moves).toEqual([["/old/workbench", "/new/workbench"]]);
  });

  it("moves the previous profile when the new location is an empty folder", () => {
    const fs = { "/new/workbench": [], "/old/workbench": ["sessions"] };
    const d = deps(fs);
    expect(adoptLegacyProfile("/new/workbench", "/old/workbench", d)).toBe(true);
    expect(d.moves).toHaveLength(1);
  });

  it("keeps the new profile when it already holds data", () => {
    const fs = { "/new/workbench": ["sessions"], "/old/workbench": ["sessions"] };
    const d = deps(fs);
    expect(adoptLegacyProfile("/new/workbench", "/old/workbench", d)).toBe(false);
    expect(d.moves).toHaveLength(0);
  });

  it("does nothing when there is no previous profile", () => {
    const fs: Record<string, string[]> = {};
    const d = deps(fs);
    expect(adoptLegacyProfile("/new/workbench", "/old/workbench", d)).toBe(false);
    expect(d.moves).toHaveLength(0);
  });

  it("does nothing when both paths are the same folder", () => {
    const fs: Record<string, string[]> = { "/same/workbench": [] };
    const d = deps(fs);
    expect(adoptLegacyProfile("/same/workbench", "/same/workbench", d)).toBe(false);
    expect(d.moves).toHaveLength(0);
  });
});
