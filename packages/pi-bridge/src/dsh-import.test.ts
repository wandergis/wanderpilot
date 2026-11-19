import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseWorkbenchTheme } from "@pi-workbench/plugin-api";
import { mergeDshMcp, scanDsh, stageDshPlugin } from "./dsh-import";

const dirs: string[] = [];

async function temp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "dsh-import-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function profile(home: string, name: string, dependencies: Record<string, string>) {
  const dir = join(home, "profiles", name);
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({ name: `dsh-profile-${name}`, dependencies }),
    "utf8",
  );
  return dir;
}

async function pkg(profileDir: string, name: string, files: Record<string, string>) {
  const dir = join(profileDir, "node_modules", name);
  for (const [relative, content] of Object.entries(files)) {
    const path = join(dir, relative);
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, content, "utf8");
  }
  return dir;
}

describe("dsh importer", () => {
  it("imports a skill pack and its package-level assets", async () => {
    const home = await temp();
    const dir = await profile(home, "web", { "demo-skill": "1.0.0" });
    const source = await pkg(dir, "demo-skill", {
      "package.json": JSON.stringify({
        name: "demo-skill",
        version: "1.0.0",
        description: "Demo skills",
        main: "index.js",
      }),
      "index.js": "export function apply(ctx) { ctx.skills.register() }",
      "skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo skill\n---\n\nRead `kb/` before answering.\n",
      "kb/note.md": "reference",
    });
    const report = await scanDsh({ home });
    const item = report.items.find((entry) => entry.packageName === "demo-skill");
    expect(item?.classification).toBe("auto");
    expect(item?.skills?.[0]?.assets).toContain("kb");

    const staged = await stageDshPlugin(item!, await temp());
    const manifest = JSON.parse(await readFile(join(staged.dir, "plugin.json"), "utf8"));
    expect(manifest.contributes).toEqual({ skills: ["skills"] });
    expect(await readFile(join(staged.dir, "skills", "demo", "SKILL.md"), "utf8")).toContain(
      "Demo skill",
    );
    expect(await readFile(join(staged.dir, "skills", "demo", "kb", "note.md"), "utf8")).toBe(
      "reference",
    );
    expect(source).toContain("demo-skill");
  });

  it("converts both palettes from a dsh skin into workbench themes", async () => {
    const home = await temp();
    const dir = await profile(home, "web", { "demo-theme": "1.0.0" });
    await pkg(dir, "demo-theme", {
      "package.json": JSON.stringify({ name: "demo-theme", version: "1.0.0", main: "index.js" }),
      "index.js": "export function apply() {}",
      "skin.json": JSON.stringify({
        id: "warm",
        name: "Warm",
        colorSchemes: ["light", "dark"],
      }),
      "client.js": `const LIGHT = {
  page: '#F7F7F2', sidebar: '#F5F5F0', card: '#FFFFFF', input: '#FFFFFF',
  text: '#252525', textSub: '#737373', border: '#E5E5DF', accent: '#397C68',
  btnText: '#FFFFFF', selected: '#E5EEE8',
};
const DARK = {
  page: '#1E1E1E', sidebar: '#262626', card: '#303030', input: '#262626',
  text: '#E5E5E5', textSub: '#A3A3A3', border: '#3A3A3A', accent: '#78B89E',
  btnText: '#1E1E1E', selected: '#30483D',
};
`,
    });
    const report = await scanDsh({ home });
    const item = report.items.find((entry) => entry.packageName === "demo-theme");
    expect(item?.themes).toHaveLength(2);
    expect(item?.themes?.map((theme) => theme.theme.appearance).sort()).toEqual(["dark", "light"]);

    const staged = await stageDshPlugin(item!, await temp());
    const files = await import("node:fs/promises").then((fs) => fs.readdir(join(staged.dir, "themes")));
    expect(files).toHaveLength(2);
    for (const file of files) {
      const parsed = parseWorkbenchTheme(
        JSON.parse(await readFile(join(staged.dir, "themes", file), "utf8")),
      );
      expect(parsed.ok).toBe(true);
    }
  });

  it("normalizes mcp-manager servers and merges them into mcp.json", async () => {
    const home = await temp();
    const dir = await profile(home, "web", {});
    await writeFile(
      join(dir, "cordis.patch.yml"),
      `- id: mcp-manager
  name: '@deepseek-ai/dsh-mcp-manager'
  config:
    servers:
      exa:
        transport: streamable-http
        url: https://mcp.exa.ai/mcp
        headers:
          Authorization: Bearer test
      local:
        transport: stdio
        command: npx
        args: ["-y", "demo-mcp"]
        env:
          TOKEN: secret
        toolCallTimeoutMs: 2500
`,
      "utf8",
    );
    const report = await scanDsh({ home });
    const mcp = report.items.filter((item) => item.kind === "mcp");
    expect(mcp.map((item) => item.name).sort()).toEqual(["exa", "local"]);
    const local = mcp.find((item) => item.name === "local")?.mcp?.[0];
    expect(local?.entry).toMatchObject({
      type: "stdio",
      command: "npx",
      args: ["-y", "demo-mcp"],
      timeout: 3,
    });

    const target = await temp();
    await writeFile(join(target, "mcp.json"), JSON.stringify({ mcpServers: { exa: { url: "old" } } }));
    const result = await mergeDshMcp(
      target,
      mcp.flatMap((item) => item.mcp ?? []),
    );
    expect(result.merged).toEqual(["local"]);
    expect(result.skipped).toEqual(["exa"]);
    const saved = JSON.parse(await readFile(join(target, "mcp.json"), "utf8"));
    expect(saved.mcpServers.local.command).toBe("npx");
    expect(saved.mcpServers.exa.url).toBe("old");
  });

  it("classifies a client plugin as a port and writes a capability map", async () => {
    const home = await temp();
    const dir = await profile(home, "web", { "demo-ui": "1.0.0" });
    await pkg(dir, "demo-ui", {
      "package.json": JSON.stringify({
        name: "demo-ui",
        version: "1.0.0",
        description: "Demo UI",
        main: "index.js",
        dsh: { client: { platform: "web" } },
      }),
      "index.js": "export function apply(ctx) { ctx.tools.register(); }",
    });
    const report = await scanDsh({ home });
    const item = report.items.find((entry) => entry.packageName === "demo-ui");
    expect(item?.classification).toBe("port");
    expect(item?.portPrompt).toContain("ctx.agent.registerTool");
    expect(item?.portPrompt).toContain("dsh.client");
  });

  it("keeps skills importable when the same package also needs a port", async () => {
    const home = await temp();
    const dir = await profile(home, "web", { "demo-mixed": "1.0.0" });
    await pkg(dir, "demo-mixed", {
      "package.json": JSON.stringify({
        name: "demo-mixed",
        version: "1.0.0",
        main: "index.js",
        dsh: { client: { platform: "web" } },
      }),
      "index.js": "export function apply(ctx) { ctx.skills.register() }",
      "skills/mixed/SKILL.md": "---\nname: mixed\ndescription: Mixed\n---\n\nBody\n",
    });
    const report = await scanDsh({ home });
    const item = report.items.find((entry) => entry.packageName === "demo-mixed");
    expect(item?.classification).toBe("partial");
    expect(item?.skills).toHaveLength(1);
    expect(item?.portPrompt).toContain("Pi Workbench");
  });
});
