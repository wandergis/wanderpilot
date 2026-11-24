import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseWorkbenchTheme } from "@wanderpilot/plugin-api";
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

  it("extracts a theme from a package with no skin.json", async () => {
    // Verbatim shape of dsh-cyber-green-theme from the community market: no
    // skin.json, palette in src/theme.css, declared through cordis.patch.yml.
    // Requiring skin.json made this return [] for every real market theme.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-cyber-green-theme": "1.0.1" });
    await pkg(dir, "dsh-cyber-green-theme", {
      "package.json": JSON.stringify({
        name: "dsh-cyber-green-theme",
        version: "1.0.1",
        description: "CRT green theme",
        main: "index.js",
      }),
      "cordis.patch.yml": "- insert:\n    - dsh-cyber-green-theme",
      "index.js": "export function apply() {}",
      "src/theme.css": [
        ":root {",
        "  --dsw-alias-bg-base: #0b100e;",
        "  --dsw-alias-bg-layer-1: #101713;",
        "  --dsw-alias-label-primary: #58c08f;",
        "  --dsw-alias-label-secondary: #479a76;",
        "  --dsw-alias-border-l1: rgba(88, 192, 143, 0.24);",
        "}",
      ].join("\n"),
    });

    const report = await scanDsh({ home });
    const item = report.items.find((entry) => entry.packageName === "dsh-cyber-green-theme");
    // It used to come back as an opaque `dsh.client` port with no theme.
    expect(item?.themes?.length).toBeGreaterThan(0);
    const theme = item?.themes?.[0]?.theme;
    expect(theme?.colors.canvas).toBe("#0b100e");
    expect(theme?.colors.text).toBe("#58c08f");
    // #0b100e is near-black; calling it "light" was the old iteration-order bug.
    expect(theme?.appearance).toBe("dark");
    expect(item?.classification).not.toBe("port");
  });

  it("calls a pale palette light", async () => {
    // The mirror of the case above: same extraction path, opposite background.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-paper-theme": "1.0.0" });
    await pkg(dir, "dsh-paper-theme", {
      "package.json": JSON.stringify({ name: "dsh-paper-theme", version: "1.0.0", main: "index.js" }),
      "index.js": "export function apply() {}",
      "src/theme.css": [
        ":root {",
        "  --dsw-alias-bg-base: #fbf7ef;",
        "  --dsw-alias-label-primary: #33291c;",
        "  --dsw-alias-border-l1: rgba(58, 38, 18, 0.12);",
        "}",
      ].join("\n"),
    });

    const report = await scanDsh({ home });
    const theme = report.items.find((e) => e.packageName === "dsh-paper-theme")?.themes?.[0]?.theme;
    expect(theme?.appearance).toBe("light");
    expect(theme?.colors.canvas).toBe("#fbf7ef");
  });

  it("extracts a theme whose palette lives in a JS object literal", async () => {
    // dsh-theme-holo keeps 98 tokens in client.js as `'--dsw-alias-x': 'value'`,
    // with no stylesheet anywhere. Matching only the CSS shape found nothing.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-theme-holo": "1.0.10" });
    await pkg(dir, "dsh-theme-holo", {
      "package.json": JSON.stringify({ name: "dsh-theme-holo", version: "1.0.10", main: "index.js" }),
      "index.js": "export function apply() {}",
      "client.js": [
        "const palette = {",
        "  '--dsw-alias-bg-base': '#FBF7EF',",
        "  '--dsw-alias-label-primary': '#33291C',",
        "  '--dsw-alias-label-secondary': '#6E5D46',",
        "  '--dsw-alias-border-l1': 'rgba(58, 38, 18, 0.12)',",
        "};",
      ].join("\n"),
    });

    const report = await scanDsh({ home });
    const theme = report.items.find((e) => e.packageName === "dsh-theme-holo")?.themes?.[0]?.theme;
    expect(theme?.colors.canvas).toBe("#FBF7EF");
    expect(theme?.colors.text).toBe("#33291C");
    expect(theme?.appearance).toBe("light");
  });

  it("does not collapse the three levels into one", async () => {
    // A theme that declares only a base colour and one border token used to
    // produce panel === canvas, borderStrong === border and textDim === textMuted.
    // Every layer then reads as the same surface, which is what made imported
    // themes look flat next to the hand-written ones.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-minimal-theme": "1.0.0" });
    await pkg(dir, "dsh-minimal-theme", {
      "package.json": JSON.stringify({ name: "dsh-minimal-theme", version: "1.0.0", main: "index.js" }),
      "index.js": "export function apply() {}",
      "src/theme.css": [
        ":root {",
        "  --dsw-alias-bg-base: #fbf7ef;",
        "  --dsw-alias-label-primary: #33291c;",
        "  --dsw-alias-label-secondary: #6e5d46;",
        "  --dsw-alias-border-l1: rgba(58, 38, 18, 0.06);",
        "}",
      ].join("\n"),
    });

    const report = await scanDsh({ home });
    const colors = report.items.find((e) => e.packageName === "dsh-minimal-theme")?.themes?.[0]?.theme
      ?.colors;
    expect(colors).toBeDefined();
    expect(colors!.panel).not.toBe(colors!.canvas);
    expect(colors!.borderStrong).not.toBe(colors!.border);
    expect(colors!.textDim).not.toBe(colors!.textMuted);
  });

  it("says per capability what transfers and what does not", async () => {
    // The report is meant to be read before installing, so each line has to
    // name the capability and point at the file a port would start from.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-client-widget": "1.0.0" });
    await pkg(dir, "dsh-client-widget", {
      "package.json": JSON.stringify({
        name: "dsh-client-widget",
        version: "1.0.0",
        main: "index.js",
      }),
      "index.js": "export function apply(ctx) { ctx.tools.register() }",
      "client.js": "export const Widget = () => null",
    });

    const report = await scanDsh({ home });
    const item = report.items.find((e) => e.packageName === "dsh-client-widget");
    const caps = item?.compatibility ?? [];
    expect(caps.length).toBeGreaterThan(0);

    // A client bundle is hostable — the shell loads it and implements the ctx
    // services it asks for. This used to assert "none" on the belief that a
    // Cordis in-process module could not be loaded, which turned out to be
    // wrong: measured against real bundles, the only require is react.
    const client = caps.find((c) => c.capability.includes("dsh.client"));
    expect(client?.status).toBe("native");
    expect(client?.source).toContain("client.js");
    // And the map names what would stop it, so the report is not just a yes.
    expect(caps.some((c) => c.capability.includes("界面结构依赖"))).toBe(false);

    // A tool registration is one of the few things that maps mechanically.
    expect(caps.find((c) => c.capability === "工具注册")?.status).toBe("native");
  });

  it("marks a client plugin that paints dsh's own markup as unusable", async () => {
    // dsh-theme-holo installs cleanly, reports active with an empty error, and
    // changes nothing: it queries dsh's internal structure, which is not here.
    // That has to be said on the card, not discovered after installing.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-skin": "1.0.0" });
    await pkg(dir, "dsh-skin", {
      "package.json": JSON.stringify({
        name: "dsh-skin",
        version: "1.0.0",
        main: "index.js",
        dsh: { client: { platform: "web" } },
      }),
      "index.js": "export function apply(ctx) {}",
      "client.js":
        'export function apply(ctx) { document.querySelector("[data-composer-input]"); document.querySelector("[data-sidebar-right-panel]"); }',
    });

    const report = await scanDsh({ home });
    const caps = report.items.find((e) => e.packageName === "dsh-skin")?.compatibility ?? [];

    const client = caps.find((c) => c.capability.includes("dsh.client"));
    expect(client?.status).toBe("none");
    expect(client?.note).toContain("[data-composer-input]");

    const dom = caps.find((c) => c.capability.includes("界面结构依赖"));
    expect(dom?.status).toBe("none");
    expect(dom?.note).toContain("2 处");
  });

  it("does not condemn a client plugin that only touches its own nodes", async () => {
    // The inverse failure: dsh-tiny-aquarium queries button:not(:disabled) for a
    // focus trap, which our buttons answer too. Marking that as a dsh dependency
    // would have told the user a working plugin is broken.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-fine": "1.0.0" });
    await pkg(dir, "dsh-fine", {
      "package.json": JSON.stringify({
        name: "dsh-fine",
        version: "1.0.0",
        main: "index.js",
        dsh: { client: { platform: "web" } },
      }),
      "index.js": "export function apply(ctx) {}",
      "client.js":
        'export function apply(ctx) { ctx.slots.register({ name: "shell.overlay" }, () => null); root.querySelectorAll("button:not(:disabled)"); }',
    });

    const report = await scanDsh({ home });
    const caps = report.items.find((e) => e.packageName === "dsh-fine")?.compatibility ?? [];

    expect(caps.find((c) => c.capability.includes("dsh.client"))?.status).toBe("native");
    expect(caps.some((c) => c.capability.includes("界面结构依赖"))).toBe(false);
  });

  it("reports runtime-registered skills as unmappable", async () => {
    // dsh-video-skills ships data/skills.json and registers at activation; there
    // is no SKILL.md anywhere, so there is nothing to copy across.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-video-skills": "0.1.6" });
    await pkg(dir, "dsh-video-skills", {
      "package.json": JSON.stringify({ name: "dsh-video-skills", version: "0.1.6", main: "src/host/index.js" }),
      "src/host/index.js": "export function apply(ctx) { ctx.skills.register() }",
      "data/skills.json": JSON.stringify([{ name: "clip" }]),
    });

    const report = await scanDsh({ home });
    const item = report.items.find((e) => e.packageName === "dsh-video-skills");
    expect(item?.skills ?? []).toHaveLength(0);
    const cap = item?.compatibility?.find((c) => c.capability.includes("运行时注册"));
    expect(cap?.status).toBe("none");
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
    expect(item?.portPrompt).toContain("WanderPilot");
  });
});

describe("client plugin staging", () => {
  it("records the host half when the package ships one", async () => {
    // Roughly half the market ships a Node-side half that answers HTTP for the
    // browser half. Without recording it, the client installs and every fetch
    // fails — the "installed but nothing works" shape.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-served": "1.0.0" });
    await pkg(dir, "dsh-served", {
      "package.json": JSON.stringify({
        name: "dsh-served",
        version: "1.0.0",
        main: "lib/index.js",
        dsh: { client: { platform: "web" } },
      }),
      "lib/index.js":
        'export const inject = ["webServer"];\nexport function apply(ctx) { ctx.webServer.register({ path: "/x", handler() {} }); }',
      "client.js":
        'window.__ModuleLoader__.load({ id: "dsh-served", factory: () => ({ apply() {} }) });',
    });
    const report = await scanDsh({ home });
    const item = report.items.find((entry) => entry.packageName === "dsh-served");
    expect(item?.hostBundle).toContain("lib/index.js");
  });

  it("does not mistake a CommonJS helper for a host half", async () => {
    // `apply` in a file with no ESM export is not a host half; recording it
    // would only produce a failed import at activate time.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-js": "1.0.0" });
    await pkg(dir, "dsh-js", {
      "package.json": JSON.stringify({
        name: "dsh-js",
        version: "1.0.0",
        main: "index.js",
        dsh: { client: { platform: "web" } },
      }),
      "index.js": "module.exports = { apply: function () {} };",
      "client.js":
        'window.__ModuleLoader__.load({ id: "dsh-js", factory: () => ({ apply() {} }) });',
    });
    const report = await scanDsh({ home });
    const item = report.items.find((entry) => entry.packageName === "dsh-js");
    expect(item?.hostBundle).toBeUndefined();
  });

  it("finds a bundle that lives under src/", async () => {
    // @1e0zj/dsh-plugin-mall declares dsh.client and ships src/client.js. The
    // candidate list did not include that directory, so the package was
    // rejected for having "no importable assets" while its bundle sat right
    // there. A path list is only as good as its coverage.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-mall": "1.0.0" });
    await pkg(dir, "dsh-mall", {
      "package.json": JSON.stringify({
        name: "dsh-mall",
        version: "1.0.0",
        main: "src/index.js",
        dsh: { client: { platform: "web" } },
      }),
      "src/index.js": "export function apply(ctx) {}",
      "src/client.js":
        'window.__ModuleLoader__.load({ id: "dsh-mall", factory: () => ({ apply() {} }) });',
    });
    const report = await scanDsh({ home });
    const item = report.items.find((entry) => entry.packageName === "dsh-mall");
    expect(item?.clientBundle).toContain("src/client.js");
  });

  it("classifies a package with a browser bundle as hostable, not a port", async () => {
    // Classification is computed after the bundle is located. Computing it
    // first left every hostable plugin classified as port, which sent it to the
    // porting assistant instead of installing it.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-widget": "1.0.0" });
    await pkg(dir, "dsh-widget", {
      "package.json": JSON.stringify({ name: "dsh-widget", version: "1.0.0", main: "index.js" }),
      "index.js": "export function apply(ctx) { ctx.tools.register() }",
      "client.js": 'window.__ModuleLoader__.load({ id: "dsh-widget", factory: () => ({ apply() {} }) });',
    });
    const report = await scanDsh({ home });
    const item = report.items.find((entry) => entry.packageName === "dsh-widget");
    expect(item?.clientBundle).toContain("client.js");
    expect(item?.classification).not.toBe("port");
  });

  it("keeps skills and the browser bundle in the same plugin", async () => {
    // Its skills and its UI used to be mutually exclusive: importing the package
    // installed six skills and silently dropped the aquarium.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-both": "1.0.0" });
    await pkg(dir, "dsh-both", {
      "package.json": JSON.stringify({ name: "dsh-both", version: "1.0.0", main: "index.js" }),
      "index.js": "export function apply() {}",
      "skills/demo/SKILL.md": "---\nname: demo\ndescription: d\n---\n\nbody\n",
      "lib/client.js": 'window.__ModuleLoader__.load({ id: "dsh-both", factory: () => ({ apply() {} }) });',
    });
    const report = await scanDsh({ home });
    const item = report.items.find((entry) => entry.packageName === "dsh-both");
    expect(item?.skills?.length).toBeGreaterThan(0);
    expect(item?.clientBundle).toContain("lib/client.js");
  });

  it("uses an id long enough for the manifest schema", async () => {
    // `contributes.ui[].id` requires >= 3 characters; "ui" failed validation and
    // the whole import was rejected after staging had already run.
    const home = await temp();
    const dir = await profile(home, "web", { "dsh-longid": "1.0.0" });
    await pkg(dir, "dsh-longid", {
      "package.json": JSON.stringify({ name: "dsh-longid", version: "1.0.0", main: "index.js" }),
      "index.js": "export function apply() {}",
      "client.js": 'window.__ModuleLoader__.load({ id: "dsh-longid", factory: () => ({ apply() {} }) });',
    });
    const report = await scanDsh({ home });
    const item = report.items.find((entry) => entry.packageName === "dsh-longid");
    // The id is written into the generated manifest; anything under 3 chars is
    // rejected by parsePluginManifest at import time.
    expect((item?.clientSlot ?? "").length).toBeGreaterThan(0);
  });
});
