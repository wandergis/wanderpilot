import { describe, expect, it } from "vitest";

import { buildVersionOf, compareVersions, staleBuilds } from "./keep-builds.mjs";

/** The eight files one version leaves behind. */
const filesFor = (version) => [
  `WanderPilot-${version}.dmg`,
  `WanderPilot-${version}.dmg.blockmap`,
  `WanderPilot-${version}-arm64.dmg`,
  `WanderPilot-${version}-arm64.dmg.blockmap`,
  `WanderPilot-${version}-mac.zip`,
  `WanderPilot-${version}-arm64-mac.zip`,
  `WanderPilot-${version}-arm64-mac.zip.blockmap`,
  `WanderPilot-${version}-mac.zip.blockmap`,
];

describe("buildVersionOf", () => {
  it("reads the version out of every shape electron-builder writes", () => {
    expect(buildVersionOf("WanderPilot-0.7.7.dmg")).toBe("0.7.7");
    expect(buildVersionOf("WanderPilot-0.7.7-arm64.dmg")).toBe("0.7.7");
    expect(buildVersionOf("WanderPilot-0.7.7-arm64-mac.zip.blockmap")).toBe("0.7.7");
    expect(buildVersionOf("WanderPilot-0.7.7-mac.zip.blockmap")).toBe("0.7.7");
  });

  /*
   * Anything else in `release/` is not ours to delete — a stray file, a plugin
   * zip, the checksums. Returning undefined is what keeps them out of the
   * candidate list.
   */
  it("ignores files that are not build artifacts", () => {
    expect(buildVersionOf("SHA256SUMS.txt")).toBeUndefined();
    expect(buildVersionOf("latest-mac.yml")).toBeUndefined();
    expect(buildVersionOf("gis-studio-0.2.1.zip")).toBeUndefined();
    expect(buildVersionOf("WanderPilot.dmg")).toBeUndefined();
  });
});

describe("compareVersions", () => {
  /* The bug this prevents: string order puts 0.10.0 before 0.9.0, so cleanup
     would keep the older build and delete the newer one. */
  it("compares numerically, not alphabetically", () => {
    expect(compareVersions("0.10.0", "0.9.0")).toBeGreaterThan(0);
    expect(compareVersions("0.9.0", "0.10.0")).toBeLessThan(0);
    expect(compareVersions("0.7.10", "0.7.9")).toBeGreaterThan(0);
  });

  it("treats equal versions as equal", () => {
    expect(compareVersions("0.7.7", "0.7.7")).toBe(0);
  });

  it("sorts a pre-release below its release", () => {
    expect(compareVersions("1.0.0-beta.1", "1.0.0")).toBeLessThan(0);
  });
});

describe("staleBuilds", () => {
  it("keeps the two newest versions and removes the rest", () => {
    const names = ["0.7.5", "0.7.6", "0.7.7"].flatMap(filesFor);
    const { kept, remove } = staleBuilds(names);
    expect(kept).toEqual(["0.7.7", "0.7.6"]);
    expect(remove).toHaveLength(8);
    expect(remove.every((name) => name.includes("0.7.5"))).toBe(true);
  });

  it("removes nothing when there is nothing old", () => {
    expect(staleBuilds(filesFor("0.7.7")).remove).toEqual([]);
    expect(staleBuilds([...filesFor("0.7.7"), ...filesFor("0.7.6")]).remove).toEqual([]);
  });

  /*
   * The 12 GB that prompted this: eight versions, all of them stale except the
   * newest two.
   */
  it("cleans a directory that accumulated eight releases", () => {
    const versions = ["0.7.0", "0.7.1", "0.7.2", "0.7.3", "0.7.4", "0.7.5", "0.7.6", "0.7.7"];
    const { kept, remove } = staleBuilds(versions.flatMap(filesFor));
    expect(kept).toEqual(["0.7.7", "0.7.6"]);
    expect(remove).toHaveLength(8 * 6);
  });

  it("leaves unrelated files alone even when old versions are present", () => {
    const { remove } = staleBuilds([
      ...filesFor("0.7.0"),
      ...filesFor("0.7.6"),
      ...filesFor("0.7.7"),
      "SHA256SUMS.txt",
      "latest-mac.yml",
      "release-notes.md",
    ]);
    expect(remove).not.toContain("SHA256SUMS.txt");
    expect(remove).not.toContain("latest-mac.yml");
    expect(remove).not.toContain("release-notes.md");
  });

  it("honours a different keep count", () => {
    const names = ["0.7.5", "0.7.6", "0.7.7"].flatMap(filesFor);
    expect(staleBuilds(names, 1).kept).toEqual(["0.7.7"]);
    expect(staleBuilds(names, 3).remove).toEqual([]);
  });
});
