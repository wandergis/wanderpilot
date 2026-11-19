import { describe, expect, it } from "vitest";
import { chatBlockContributions, resolveChatBlock } from "./chat-blocks";
import type { ChatItem, PluginSnapshot } from "./types";

function plugin(
  id: string,
  chatBlocks: PluginSnapshot["contributions"]["chatBlocks"],
  overrides: Partial<PluginSnapshot> = {},
): PluginSnapshot {
  const snapshot: PluginSnapshot = {
    id,
    name: id,
    version: "0.1.0",
    apiVersion: "1.0",
    description: "",
    capabilities: [],
    activationEvents: ["onStartup"],
    extensionDependencies: [],
    dir: `/plugins/${id}`,
    source: "installed",
    enabled: true,
    status: "active",
    contributions: {
      commands: [],
      ui: [],
      chatBlocks,
      context: [],
      menus: [],
      fileViewers: [],
      artifactRenderers: [],
      themes: [],
      skills: [],
      tools: [],
      providers: [],
      exports: [],
    },
  };
  return { ...snapshot, ...overrides };
}

const toolItem: ChatItem = {
  kind: "tool",
  id: "tool-1",
  callId: "1",
  name: "write",
  args: { path: "a.txt" },
  status: "ok",
  output: "",
  timestamp: 1,
};

describe("chat block resolution", () => {
  it("matches a tool renderer by tool name", () => {
    const plugins = [
      plugin("changes", [{ id: "changes.diff", entry: "ui/diff.mjs", order: 10, tools: ["write"] }]),
    ];
    expect(resolveChatBlock(toolItem, plugins)?.plugin.id).toBe("changes");
  });

  it("leaves unmatched tools to the shell", () => {
    const plugins = [
      plugin("changes", [{ id: "changes.diff", entry: "ui/diff.mjs", order: 10, tools: ["write"] }]),
    ];
    expect(resolveChatBlock({ ...toolItem, name: "read" }, plugins)).toBeUndefined();
  });

  it("ignores disabled and errored plugins", () => {
    const contributions = [
      { id: "changes.diff", entry: "ui/diff.mjs", order: 10, tools: ["write"] },
    ];
    expect(resolveChatBlock(toolItem, [plugin("a", contributions, { enabled: false })])).toBeUndefined();
    expect(resolveChatBlock(toolItem, [plugin("b", contributions, { status: "disabled" })])).toBeUndefined();
  });

  it("prefers the lowest order, then plugin id", () => {
    const plugins = [
      plugin("z", [{ id: "z.diff", entry: "ui/z.mjs", order: 20, tools: ["write"] }]),
      plugin("b", [{ id: "b.diff", entry: "ui/b.mjs", order: 10, tools: ["write"] }]),
      plugin("a", [{ id: "a.diff", entry: "ui/a.mjs", order: 10, tools: ["write"] }]),
    ];
    expect(chatBlockContributions(plugins).map((match) => match.plugin.id)).toEqual([
      "a",
      "b",
      "z",
    ]);
    expect(resolveChatBlock(toolItem, plugins)?.plugin.id).toBe("a");
  });

  it("resolves custom blocks by declared block name", () => {
    const plugins = [
      plugin("plan", [{ id: "plan.block", entry: "ui/plan.mjs", order: 10, block: "plan" }]),
    ];
    const item: ChatItem = { kind: "block", id: "b1", block: "plan", data: {}, timestamp: 1 };
    expect(resolveChatBlock(item, plugins)?.contribution.id).toBe("plan.block");
    expect(resolveChatBlock({ ...item, block: "todo" }, plugins)).toBeUndefined();
  });
});
