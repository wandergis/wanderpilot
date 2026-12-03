import { describe, expect, it } from "vitest";
import { validateManifest } from "./manifest";

const valid = {
  id: "example.focus",
  name: "Focus Studio",
  version: "0.1.0",
  apiVersion: "1.0",
  description: "A focus companion",
  main: "main.mjs",
  contributes: {
    commands: [{ id: "focus.start", title: "Start focus" }],
    ui: [{ id: "focus.hud", slot: "chat.aside", entry: "ui/focus.mjs" }],
    themes: ["themes/botanical.json"],
    skills: ["skills"],
  },
};

describe("validateManifest", () => {
  it("accepts a complete plugin manifest", () => {
    const result = validateManifest(valid);
    expect(result.ok).toBe(true);
    expect(result.manifest?.contributes.ui[0]?.slot).toBe("chat.aside");
    expect(result.manifest?.contributes.commands[0]?.id).toBe("focus.start");
  });

  it("accepts activity rail slots", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        ui: [
          { id: "rail.top", slot: "app.rail.top", entry: "ui/rail.mjs" },
          { id: "rail.bottom", slot: "app.rail.bottom", entry: "ui/rail.mjs" },
        ],
      },
    });
    expect(result.ok).toBe(true);
    expect(result.manifest?.contributes.ui.map((entry) => entry.slot)).toEqual([
      "app.rail.top",
      "app.rail.bottom",
    ]);
  });

  it("rejects a plugin built for a different major", () => {
    // A major bump is where removals live, so 2.0 and 1.x cannot run each other.
    const result = validateManifest({ ...valid, apiVersion: "2.0" });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("apiVersion");
  });

  it("accepts an apiVersion older than the host's", () => {
    // `apiVersion` is a floor, not a pin: a plugin declaring 1.0 must still load
    // after the host reaches 1.1, or every future additive change breaks the
    // whole installed base.
    expect(validateManifest({ ...valid, apiVersion: "1.0" }).ok).toBe(true);
  });

  it("rejects a malformed apiVersion", () => {
    for (const bad of ["latest", "1.0.0", "", "1.x"]) {
      const result = validateManifest({ ...valid, apiVersion: bad });
      expect(result.ok).toBe(false);
    }
  });

  it("rejects path traversal in entry points", () => {
    const result = validateManifest({
      ...valid,
      main: "../../evil.mjs",
      contributes: {
        ...valid.contributes,
        ui: [{ id: "focus.evil", slot: "overlay", entry: "../evil.mjs" }],
      },
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/relative path/);
  });

  it("rejects duplicate ids in one manifest", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        commands: [
          { id: "focus.start", title: "One" },
          { id: "focus.start", title: "Two" },
        ],
      },
    });
    expect(result.ok).toBe(false);
    expect(result.errors).toContain("duplicate command id: focus.start");
  });

  it("rejects invalid plugin ids", () => {
    const result = validateManifest({ ...valid, id: "Example/Focus" });
    expect(result.ok).toBe(false);
  });

  it("accepts chat block renderers for tools and custom blocks", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        chatBlocks: [
          { id: "focus.diff", entry: "ui/diff.mjs", tools: ["write", "edit"] },
          { id: "focus.plan", entry: "ui/plan.mjs", block: "plan", order: 5 },
        ],
      },
    });
    expect(result.ok).toBe(true);
    expect(result.manifest?.contributes.chatBlocks[1]?.order).toBe(5);
  });

  it("rejects chat blocks that match nothing", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        chatBlocks: [{ id: "focus.empty", entry: "ui/empty.mjs" }],
      },
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/tools or block/);
  });

  it("rejects path traversal in chat block entries", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        chatBlocks: [{ id: "focus.evil", entry: "../evil.mjs", block: "evil" }],
      },
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/relative path/);
  });

  it("rejects duplicate chat block ids", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        chatBlocks: [
          { id: "focus.dup", entry: "ui/a.mjs", block: "alpha" },
          { id: "focus.dup", entry: "ui/b.mjs", block: "beta" },
        ],
      },
    });
    expect(result.ok).toBe(false);
    expect(result.errors).toContain("duplicate chat block id: focus.dup");
  });

  it("accepts context providers", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        context: [{ id: "focus.files", title: "Focus files", entry: "ui/context.mjs", order: 5 }],
      },
    });
    expect(result.ok).toBe(true);
    expect(result.manifest?.contributes.context[0]?.title).toBe("Focus files");
  });

  it("rejects context providers that escape the plugin directory", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        context: [{ id: "focus.evil", title: "Evil", entry: "../evil.mjs" }],
      },
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/relative path/);
  });

  it("defaults capabilities and startup activation", () => {
    const result = validateManifest(valid);
    expect(result.manifest?.capabilities).toEqual([]);
    expect(result.manifest?.activationEvents).toEqual(["onStartup"]);
  });

  it("accepts lazy activation events and a configuration schema", () => {
    const result = validateManifest({
      ...valid,
      capabilities: ["fs", "agent", "secrets"],
      activationEvents: ["onCommand:focus.start", "workspaceContains:package.json"],
      contributes: {
        ...valid.contributes,
        configuration: {
          title: "Focus",
          properties: {
            duration: {
              type: "number",
              default: 25,
              minimum: 1,
              maximum: 180,
              scope: "workspace",
            },
            mode: { type: "string", enum: ["light", "deep"], default: "light" },
          },
        },
      },
    });
    expect(result.ok).toBe(true);
    expect(result.manifest?.activationEvents).toHaveLength(2);
    expect(result.manifest?.contributes.configuration?.properties.duration).toMatchObject({
      type: "number",
      default: 25,
      scope: "workspace",
    });
  });

  it("rejects unknown activation events and duplicate capabilities", () => {
    const badEvent = validateManifest({ ...valid, activationEvents: ["onSave"] });
    expect(badEvent.ok).toBe(false);
    const duplicate = validateManifest({ ...valid, capabilities: ["fs", "fs"] });
    expect(duplicate.ok).toBe(false);
    expect(duplicate.errors).toContain("duplicate capability: fs");
  });

  it("rejects configuration defaults outside the enum", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        configuration: {
          properties: {
            mode: { type: "string", enum: ["light", "deep"], default: "dark" },
          },
        },
      },
    });
    expect(result.ok).toBe(false);
  });

  it("accepts menu contributions bound to an existing command", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        menus: [
          {
            id: "focus.menu.start",
            command: "focus.start",
            location: "files.context",
            title: "Start focus here",
            when: "resourceExt == '.md' && resourceKind == 'file'",
          },
        ],
      },
    });
    expect(result.ok).toBe(true);
    expect(result.manifest?.contributes.menus[0]?.location).toBe("files.context");
  });

  it("rejects menus that reference unknown commands or malformed clauses", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        menus: [
          {
            id: "focus.menu.missing",
            command: "focus.missing",
            location: "chat.message",
            when: "(resourceExt == '.md'",
          },
        ],
      },
    });
    expect(result.ok).toBe(false);
    expect(result.errors.some((error) => error.includes("unknown command"))).toBe(true);
    expect(result.errors.some((error) => error.includes("Invalid when clause"))).toBe(true);
  });

  it("accepts file viewers declared by extension", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        fileViewers: [
          {
            id: "focus.viewer.geojson",
            title: "GeoJSON",
            extensions: [".geojson"],
            priority: 80,
            entry: "ui/geojson.mjs",
          },
        ],
      },
    });
    expect(result.ok).toBe(true);
    expect(result.manifest?.contributes.fileViewers[0]?.priority).toBe(80);
  });

  it("accepts artifact renderers declared by kind", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        artifactRenderers: [
          {
            id: "focus.artifact.data",
            title: "Data preview",
            kinds: ["data"],
            priority: 90,
            entry: "ui/data.mjs",
          },
        ],
      },
    });
    expect(result.ok).toBe(true);
    expect(result.manifest?.contributes.artifactRenderers[0]?.kinds).toEqual(["data"]);
  });

  it("rejects artifact renderers without kinds or extensions", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        artifactRenderers: [{ id: "focus.artifact.empty", entry: "ui/empty.mjs" }],
      },
    });
    expect(result.ok).toBe(false);
  });

  it("rejects file viewers without extensions or mime types", () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        fileViewers: [{ id: "focus.viewer.empty", entry: "ui/empty.mjs" }],
      },
    });
    expect(result.ok).toBe(false);
  });
});

describe("MCP server contributions", () => {
  const withMcp = (mcpServers: unknown) => ({
    ...valid,
    contributes: { ...valid.contributes, mcpServers },
  });

  it("accepts a stdio and an http server", () => {
    const result = validateManifest(
      withMcp([
        {
          id: "docs",
          label: "Docs",
          transport: "stdio",
          command: "docs-server",
          args: ["--stdio"],
          env: { DOCS_MODE: "public" },
          exposure: "deferred",
        },
        {
          id: "issues",
          transport: "http",
          url: "https://mcp.example.com/tools",
          headers: { "X-Client": "wanderpilot" },
        },
      ]),
    );
    expect(result.ok).toBe(true);
    expect(result.manifest?.contributes.mcpServers).toHaveLength(2);
    expect(result.manifest?.contributes.mcpServers[0]?.args).toEqual(["--stdio"]);
  });

  it("defaults to no servers", () => {
    expect(validateManifest(valid).manifest?.contributes.mcpServers).toEqual([]);
  });

  it("keeps stdio and http fields apart", () => {
    expect(validateManifest(withMcp([{ id: "docs", transport: "stdio" }])).ok).toBe(false);
    expect(
      validateManifest(
        withMcp([{ id: "docs", transport: "stdio", command: "docs", url: "https://x.test" }]),
      ).ok,
    ).toBe(false);
    expect(validateManifest(withMcp([{ id: "issues", transport: "http" }])).ok).toBe(false);
    expect(
      validateManifest(
        withMcp([{ id: "issues", transport: "http", url: "https://x.test", command: "x" }]),
      ).ok,
    ).toBe(false);
  });

  it("only accepts bare commands and http(s) urls", () => {
    expect(
      validateManifest(withMcp([{ id: "docs", transport: "stdio", command: "./bin/docs" }])).ok,
    ).toBe(false);
    expect(
      validateManifest(withMcp([{ id: "docs", transport: "http", url: "file:///etc/passwd" }])).ok,
    ).toBe(false);
  });

  it("rejects malformed ids and too many servers", () => {
    expect(
      validateManifest(withMcp([{ id: "Docs Server", transport: "stdio", command: "docs" }])).ok,
    ).toBe(false);
    expect(
      validateManifest(
        withMcp(
          Array.from({ length: 11 }, (_value, index) => ({
            id: `s${index}`,
            transport: "stdio",
            command: "docs",
          })),
        ),
      ).ok,
    ).toBe(false);
  });
});

describe("contributes.workbench", () => {
  const withWorkbench = (workbench: unknown) => ({
    ...valid,
    contributes: { ...valid.contributes, workbench },
  });

  it("接受一份完整的召唤条声明", () => {
    const result = validateManifest(
      withWorkbench({
        id: "gis",
        chip: "地图分析",
        title: "GIS Studio",
        blurb: "地图 · 空间分析",
        tools: 8,
        accent: "teal",
        examples: ["按 category 分类着色", "找出没有咖啡店的街区"],
      }),
    );
    expect(result.ok).toBe(true);
    expect(result.manifest?.contributes.workbench?.examples).toHaveLength(2);
  });

  it("examples 里的 HTML 和换行必须被拒", () => {
    // 反向验证：这条能过就说明「纯文本」的约束是假的。
    for (const bad of ["<script>alert(1)</script>", "第一行\n第二行", "带\r回车"]) {
      const result = validateManifest(
        withWorkbench({ id: "gis", title: "GIS", blurb: "地图", examples: [bad] }),
      );
      expect(result.ok, `应该拒绝: ${JSON.stringify(bad)}`).toBe(false);
    }
  });

  it("examples 最多 3 条", () => {
    const result = validateManifest(
      withWorkbench({
        id: "gis",
        title: "GIS",
        blurb: "地图",
        examples: ["一", "二", "三", "四"],
      }),
    );
    expect(result.ok).toBe(false);
  });

  it("accent 只接受预设的六个颜色", () => {
    const ok = validateManifest(
      withWorkbench({ id: "gis", chip: "地图分析", title: "GIS", blurb: "地图", accent: "teal" }),
    );
    expect(ok.ok).toBe(true);
    const bad = validateManifest(
      withWorkbench({ id: "gis", chip: "地图分析", title: "GIS", blurb: "地图", accent: "#ff0000" }),
    );
    expect(bad.ok).toBe(false);
  });

  it("id 必须是给小写的短标识（要跟 toolkit 对上）", () => {
    const bad = validateManifest(
      withWorkbench({ id: "GIS Studio", title: "GIS", blurb: "地图" }),
    );
    expect(bad.ok).toBe(false);
  });
});

describe("workbench.chip", () => {
  const withChip = (chip: unknown) => ({
    ...valid,
    contributes: {
      ...valid.contributes,
      workbench: { id: "gis", chip, title: "GIS Studio", blurb: "地图", examples: [] },
    },
  });

  it("chip 超过 8 个字必须被拒 —— 写不下就说明没想清楚能干什么", () => {
    const result = validateManifest(withChip("这是一个特别长的能力描述超过八个数"));
    expect(result.ok).toBe(false);
  });

  it("chip 不能是空的或单个字", () => {
    expect(validateManifest(withChip("")).ok).toBe(false);
    expect(validateManifest(withChip("图")).ok).toBe(false);
  });

  it("chip 里不能有换行", () => {
    expect(validateManifest(withChip("地图\n分析")).ok).toBe(false);
  });
});
