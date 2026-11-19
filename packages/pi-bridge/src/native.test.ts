import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { discoverNativePiResources } from "./native";

let root: string;
let profile: string;
let cwd: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "native-discovery-"));
  profile = join(root, "app-data", "agent");
  cwd = join(root, "workspace");
  await mkdir(join(profile, "extensions"), { recursive: true });
  await mkdir(join(profile, "skills", "review"), { recursive: true });
  await mkdir(join(profile, "prompts"), { recursive: true });
  await mkdir(join(profile, "themes"), { recursive: true });
  await mkdir(cwd, { recursive: true });
  await writeFile(
    join(profile, "extensions", "local.ts"),
    "export default function () {}\n",
    "utf8",
  );
  await writeFile(join(profile, "prompts", "review.md"), "Review this.\n", "utf8");
  await writeFile(
    join(profile, "themes", "graphite.json"),
    JSON.stringify({ name: "Graphite", colors: { background: "#111111", foreground: "#eeeeee" } }),
    "utf8",
  );
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("native Pi discovery", () => {
  it("only reports resources inside the workbench profile", async () => {
    const native = await discoverNativePiResources({ cwd, profileDir: profile });

    expect(native.agentDir).toBe(profile);
    expect(native.extensionPaths).toEqual([join(profile, "extensions", "local.ts")]);
    expect(native.skillPaths).toEqual([join(profile, "skills")]);
    expect(native.promptPaths).toEqual([join(profile, "prompts")]);
    expect(native.themePaths).toEqual([join(profile, "themes")]);
    expect(native.themes.map((theme) => theme.id)).toContain("pi-graphite");
    expect(native.copied).toEqual([]);

    const all = [
      native.agentDir,
      ...native.extensionPaths,
      ...native.skillPaths,
      ...native.promptPaths,
      ...native.themePaths,
    ];
    for (const path of all) {
      expect(path.startsWith(profile)).toBe(true);
      expect(path).not.toContain("/.pi/");
      expect(path).not.toContain("/.agents/");
    }
  });

  it("resolves extra paths from the profile settings file", async () => {
    await mkdir(join(profile, "extra", "prompts"), { recursive: true });
    await writeFile(join(profile, "extra", "prompts", "handoff.md"), "Handoff.\n", "utf8");
    await writeFile(
      join(profile, "settings.json"),
      JSON.stringify({ prompts: ["extra/prompts"] }),
      "utf8",
    );

    const native = await discoverNativePiResources({ cwd, profileDir: profile });

    expect(native.promptPaths).toContain(join(profile, "extra", "prompts"));
  });

  it("keeps the loader clean when discovery is disabled", async () => {
    const native = await discoverNativePiResources({
      cwd,
      profileDir: profile,
      includeNative: false,
    });

    expect(native.agentDir).toBe(profile);
    expect(native.extensionPaths).toEqual([]);
    expect(native.skillPaths).toEqual([]);
    expect(native.promptPaths).toEqual([]);
    expect(native.themePaths).toEqual([]);
    expect(native.themes).toEqual([]);
  });
});
