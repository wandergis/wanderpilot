import { describe, expect, it } from "vitest";
// @ts-expect-error plugin UI ships as plain ESM, outside the workspace tsconfig
import { isMarketSkillInstalled } from "./skill-market.mjs";

const item = {
  id: "owner-a/repo-a/pdf",
  source: "owner-a/repo-a",
  slug: "pdf",
  name: "PDF",
  installs: 10,
  installable: true,
};

describe("market skill installed state", () => {
  it("matches the exact skills.sh id, not the display name", () => {
    const installed = [
      {
        path: "/profile/skills/pdf",
        marketId: "owner-a/repo-a/pdf",
        source: "owner-a/repo-a",
        slug: "pdf",
      },
    ];
    expect(isMarketSkillInstalled(item, installed)).toBe(true);
    expect(
      isMarketSkillInstalled(
        { ...item, id: "owner-b/repo-b/pdf", source: "owner-b/repo-b" },
        installed,
      ),
    ).toBe(false);
  });

  it("keeps legacy rows working through source and slug", () => {
    const installed = [{ path: "/profile/skills/pdf", source: "owner-a/repo-a", slug: "pdf" }];
    expect(isMarketSkillInstalled(item, installed)).toBe(true);
    expect(
      isMarketSkillInstalled(
        { ...item, id: "owner-b/repo-b/pdf", source: "owner-b/repo-b" },
        installed,
      ),
    ).toBe(false);
  });

  it("does not treat unrelated local skills or empty registries as installed", () => {
    expect(isMarketSkillInstalled(item, [])).toBe(false);
    expect(
      isMarketSkillInstalled(item, [
        { path: "/profile/skills/pdf", source: "local", slug: "some-other-skill" },
      ]),
    ).toBe(false);
  });
});
