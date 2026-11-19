import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSkills } from "@earendil-works/pi-coding-agent";
import {
  forgetInstalledMarketSkill,
  getInstalledMarketSkill,
  isSafeSkillArchiveEntry,
  listInstalledMarketSkills,
  normalizeSkillName,
  parseSkillFrontmatter,
  pickSkillCandidate,
  sameMarketSkill,
  saveInstalledMarketSkill,
  searchSkillsMarket,
  checkSkillMarketUpdates,
  rewriteSkillFrontmatterName,
  uniqueSkillKey,
} from "./skills-market";

const dirs: string[] = [];

async function temp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "skills-market-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("normalizeSkillName", () => {
  it("normalizes folders and display names to one key", () => {
    expect(normalizeSkillName("Frontend Design")).toBe("frontend-design");
    expect(normalizeSkillName("__react:components__")).toBe("react-components");
    expect(normalizeSkillName("  ")).toBe("");
  });
});

describe("uniqueSkillKey", () => {
  it("keeps the slug until another entry owns it", () => {
    expect(uniqueSkillKey("pdf", "owner-a/repo-a", [])).toBe("pdf");
    expect(uniqueSkillKey("pdf", "owner-a/repo-a", ["pdf"])).toBe("pdf-owner-a-repo-a");
    expect(uniqueSkillKey("pdf", "owner-a/repo-a", ["pdf", "pdf-owner-a-repo-a"])).toBe(
      "pdf-owner-a-repo-a-2",
    );
  });
});

describe("rewriteSkillFrontmatterName", () => {
  it("replaces name while keeping the other fields and body", () => {
    const source = "---\nname: pdf\ndescription: Read PDFs\nlicense: MIT\n---\n\n# Body\n";
    expect(rewriteSkillFrontmatterName(source, "pdf-openai-skills")).toBe(
      "---\nname: pdf-openai-skills\ndescription: Read PDFs\nlicense: MIT\n---\n\n# Body\n",
    );
  });

  it("inserts name when frontmatter has none and leaves plain files alone", () => {
    expect(rewriteSkillFrontmatterName("---\ndescription: X\n---\nB", "x")).toBe(
      "---\nname: x\ndescription: X\n---\nB",
    );
    expect(rewriteSkillFrontmatterName("# no frontmatter", "x")).toBe("# no frontmatter");
  });
});

describe("Pi skill name collisions", () => {
  it("loads both entries once duplicate names are rewritten", async () => {
    const agentDir = await temp();
    const cwd = await temp();
    for (const [folder, name] of [
      ["pdf", "pdf"],
      ["pdf-openai-skills", "pdf-openai-skills"],
    ]) {
      const dir = join(agentDir, "skills", folder);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: ${name}\n---\n`);
    }
    const result = loadSkills({ agentDir, cwd, skillPaths: [], includeDefaults: true });
    expect(result.skills.map((skill) => skill.name).sort()).toEqual([
      "pdf",
      "pdf-openai-skills",
    ]);
    expect(result.diagnostics.filter((entry) => entry.type === "collision")).toEqual([]);
  });
});

describe("sameMarketSkill", () => {
  it("prefers the market id and falls back to source plus slug for legacy rows", () => {
    const installed = {
      path: "/profile/skills/pdf",
      name: "PDF",
      marketId: "owner-a/repo-a/pdf",
      source: "owner-a/repo-a",
      slug: "pdf",
      scope: "profile" as const,
      installedAt: 1,
    };
    expect(
      sameMarketSkill(installed, { marketId: "owner-a/repo-a/pdf", source: "other/repo", slug: "pdf" }),
    ).toBe(true);
    expect(
      sameMarketSkill(
        { ...installed, marketId: undefined },
        { marketId: "owner-b/repo-b/pdf", source: "owner-a/repo-a", slug: "pdf" },
      ),
    ).toBe(true);
    expect(
      sameMarketSkill(
        { ...installed, marketId: undefined },
        { marketId: "owner-b/repo-b/pdf", source: "owner-b/repo-b", slug: "pdf" },
      ),
    ).toBe(false);
  });
});

describe("parseSkillFrontmatter", () => {
  it("reads single-line name and description", () => {
    const parsed = parseSkillFrontmatter(
      "---\nname: web-design\ndescription: \"Review UI\"\nlicense: MIT\n---\n\n# Body\n",
    );
    expect(parsed).toEqual({ name: "web-design", description: "Review UI" });
  });

  it("treats block scalars as empty and ignores documents without frontmatter", () => {
    expect(parseSkillFrontmatter("---\nname: x\ndescription: >\n  long\n---\n")).toEqual({
      name: "x",
      description: "",
    });
    expect(parseSkillFrontmatter("# no frontmatter")).toEqual({});
  });
});

describe("pickSkillCandidate", () => {
  const candidates = [
    { dir: "/tmp/repo/skills/design", name: "design" },
    { dir: "/tmp/repo/skills/audit", name: "audit" },
  ];

  it("matches by folder or SKILL.md name", () => {
    expect(pickSkillCandidate(candidates, "design")?.dir).toBe("/tmp/repo/skills/design");
    expect(pickSkillCandidate(candidates, "my-slug", "Audit")?.dir).toBe("/tmp/repo/skills/audit");
  });

  it("falls back only when exactly one skill exists", () => {
    expect(pickSkillCandidate([], "x")).toBeUndefined();
    expect(pickSkillCandidate([{ dir: "/tmp/only", name: "other" }], "x")?.dir).toBe("/tmp/only");
    expect(pickSkillCandidate(candidates, "missing")).toBeUndefined();
  });
});

describe("isSafeSkillArchiveEntry", () => {
  it("accepts regular entries and rejects traversal", () => {
    expect(isSafeSkillArchiveEntry("repo-main/skills/design/SKILL.md")).toBe(true);
    expect(isSafeSkillArchiveEntry("")).toBe(true);
    expect(isSafeSkillArchiveEntry("/etc/passwd")).toBe(false);
    expect(isSafeSkillArchiveEntry("repo-main/../../escape")).toBe(false);
  });
});

describe("searchSkillsMarket", () => {
  it("returns nothing for short queries without calling the network", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(searchSkillsMarket("a")).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("dedupes, sorts by installs and flags non-GitHub sources", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          skills: [
            { id: "a/b/one", source: "a/b", skillId: "one", name: "one", installs: 5 },
            { id: "a/b/one", source: "a/b", skillId: "one", name: "one", installs: 5 },
            { id: "c/d/two", source: "c/d", skillId: "two", name: "two", installs: 50 },
            { id: "uizze.sh/ios", source: "uizze.sh", skillId: "ios", name: "ios", installs: 9 },
            { id: "broken" },
          ],
        }),
      })),
    );
    const items = await searchSkillsMarket("design", 10);
    expect(items.map((item) => item.id)).toEqual(["c/d/two", "uizze.sh/ios", "a/b/one"]);
    expect(items.map((item) => item.installable)).toEqual([true, false, true]);
    expect(items[0].url).toBe("https://www.skills.sh/c/d/two");
  });

  it("surfaces HTTP failures", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503 })));
    await expect(searchSkillsMarket("design")).rejects.toThrow(/HTTP 503/);
  });
});

describe("installed skill registry", () => {
  it("saves, reads and forgets tracked installs", async () => {
    const dataDir = await temp();
    const skillDir = join(dataDir, "agent", "skills", "demo");
    await mkdir(skillDir, { recursive: true });
    await writeFile(join(skillDir, "SKILL.md"), "# demo", "utf8");
    await saveInstalledMarketSkill(dataDir, {
      path: skillDir,
      name: "demo",
      marketId: "owner/repo/demo",
      source: "owner/repo",
      slug: "demo",
      scope: "profile",
      etag: "v1",
      installedAt: 1,
    });
    expect((await listInstalledMarketSkills(dataDir)).map((skill) => skill.name)).toEqual([
      "demo",
    ]);
    expect((await listInstalledMarketSkills(dataDir))[0]?.marketId).toBe("owner/repo/demo");
    expect((await getInstalledMarketSkill(dataDir, skillDir))?.source).toBe("owner/repo");
    await forgetInstalledMarketSkill(dataDir, skillDir);
    expect(await listInstalledMarketSkills(dataDir)).toEqual([]);
  });

  it("drops entries whose directory disappeared", async () => {
    const dataDir = await temp();
    const skillDir = join(dataDir, "agent", "skills", "gone");
    await mkdir(skillDir, { recursive: true });
    await saveInstalledMarketSkill(dataDir, {
      path: skillDir,
      name: "gone",
      source: "owner/repo",
      slug: "gone",
      scope: "profile",
      installedAt: 1,
    });
    await rm(skillDir, { recursive: true, force: true });
    expect(await listInstalledMarketSkills(dataDir)).toEqual([]);
  });
});

describe("checkSkillMarketUpdates", () => {
  it("compares stored ETags with the repository HEAD", async () => {
    const dataDir = await temp();
    const skillDir = join(dataDir, "agent", "skills", "demo");
    await mkdir(skillDir, { recursive: true });
    await saveInstalledMarketSkill(dataDir, {
      path: skillDir,
      name: "demo",
      source: "owner/repo",
      slug: "demo",
      scope: "profile",
      etag: "old",
      installedAt: 1,
    });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: new Headers({ etag: '"new"' }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await checkSkillMarketUpdates(dataDir);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.warnings).toEqual([]);
    expect(result.skills[0]).toMatchObject({
      updateAvailable: true,
      remoteEtag: '"new"',
      etag: "old",
    });
    await saveInstalledMarketSkill(dataDir, { ...result.skills[0], etag: '"new"' });
    const fresh = await checkSkillMarketUpdates(dataDir);
    expect(fresh.skills[0].updateAvailable).toBe(false);
  });

  it("keeps prior state and reports a warning when a HEAD request fails", async () => {
    const dataDir = await temp();
    const skillDir = join(dataDir, "agent", "skills", "demo");
    await mkdir(skillDir, { recursive: true });
    await saveInstalledMarketSkill(dataDir, {
      path: skillDir,
      name: "demo",
      source: "owner/repo",
      slug: "demo",
      scope: "profile",
      etag: "old",
      installedAt: 1,
      updateAvailable: true,
    });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500 })));
    const result = await checkSkillMarketUpdates(dataDir);
    expect(result.skills[0].updateAvailable).toBe(true);
    expect(result.warnings[0]).toMatch(/HTTP 500/);
  });
});
