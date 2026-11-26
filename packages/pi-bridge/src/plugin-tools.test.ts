import { describe, expect, it, vi } from "vitest";
import type { PluginSnapshot } from "@wanderpilot/plugin-api";
import { createPluginTools, describePlugin, formatLogs, trimStack } from "./plugin-tools";
import type { PluginToolHost } from "./plugin-tools";

function snapshot(overrides: Partial<PluginSnapshot> = {}): PluginSnapshot {
  return {
    id: "example.demo",
    name: "Demo",
    version: "0.0.1",
    apiVersion: "1.0",
    description: "",
    capabilities: [],
    activationEvents: [],
    extensionDependencies: [],
    dir: "/tmp/example.demo",
    source: "installed",
    enabled: true,
    status: "active",
    contributions: {} as PluginSnapshot["contributions"],
    ...overrides,
  } as PluginSnapshot;
}

/** A host that records calls and returns whatever the test sets. */
function stubHost(overrides: Partial<PluginToolHost> = {}): PluginToolHost & {
  calls: Array<{ method: string; args: unknown[] }>;
} {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const record =
    <T,>(method: string, value: T) =>
    async (...args: unknown[]) => {
      calls.push({ method, args });
      return value;
    };
  return {
    calls,
    installFromPath: record("installFromPath", snapshot()) as never,
    linkFromPath: record("linkFromPath", snapshot({ linked: true })) as never,
    reload: record("reload", snapshot()) as never,
    uninstall: record("uninstall", undefined) as never,
    setEnabled: record("setEnabled", undefined) as never,
    list: (() => [snapshot()]) as never,
    logsFor: (() => []) as never,
    ...overrides,
  } as never;
}

const toolMap = (host: PluginToolHost = stubHost()) =>
  new Map(createPluginTools(host).map((tool) => [tool.name, tool]));

const tools = (host: PluginToolHost) => {
  const map = toolMap(host);
  return {
    install: (input: Record<string, unknown>) => map.get("plugin_install")!.execute(input),
    reload: (input: Record<string, unknown>) => map.get("plugin_reload")!.execute(input),
    logs: (input: Record<string, unknown>) => map.get("plugin_logs")!.execute(input),
    list: (input: Record<string, unknown> = {}) => map.get("plugin_list")!.execute(input),
    uninstall: (input: Record<string, unknown>) => map.get("plugin_uninstall")!.execute(input),
  };
};

describe("plugin_install", () => {
  it("links by default, so reload sees source edits", async () => {
    const host = stubHost();
    const result = await tools(host).install({ path: "/work/my-plugin" });
    expect(host.calls[0].method).toBe("linkFromPath");
    expect(result.text).toContain("linked");
    expect(result.isError).toBeFalsy();
  });

  it("copies when asked to", async () => {
    const host = stubHost();
    await tools(host).install({ path: "/work/my-plugin", mode: "copy" });
    expect(host.calls[0].method).toBe("installFromPath");
  });

  it("explains what to do next when it loads", async () => {
    const result = await tools(stubHost()).install({ path: "/work/p" });
    expect(result.text).toContain("plugin_reload");
  });

  it("surfaces a load failure with the stack", async () => {
    const host = stubHost({
      linkFromPath: vi.fn(async () =>
        snapshot({ status: "error", error: "Unexpected token '}'", errorStack: "at x (main.mjs:1:1)" }),
      ) as never,
    });
    const result = await tools(host).install({ path: "/work/p" });
    expect(result.text).toContain("Unexpected token");
    expect(result.text).toContain("main.mjs:1:1");
  });

  it("rejects an empty path instead of installing the cwd", async () => {
    const host = stubHost();
    const result = await tools(host).install({ path: "   " });
    expect(result.isError).toBe(true);
    expect(host.calls).toHaveLength(0);
  });

  it("turns a thrown host error into a readable message", async () => {
    const host = stubHost({
      linkFromPath: vi.fn(async () => {
        throw new Error("Plugin already exists: example.demo");
      }) as never,
    });
    const result = await tools(host).install({ path: "/work/p" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("Plugin already exists");
  });
});

describe("plugin_reload", () => {
  /**
   * The agent reads these descriptions, not the docs. They have to say what the
   * tool is *for*, and what it costs to use the wrong one.
   */
  it("describes itself as the normal refresh, without a restart", () => {
    const reload = toolMap().get("plugin_reload")!;
    expect(reload.description).toMatch(/no restart/);
    expect(reload.description).toMatch(/keeps the plugin's data/);
  });

  it("warns that uninstalling deletes the plugin's data", () => {
    // Reinstalling to clear a cache is what wiped a user's stored count.
    const uninstall = toolMap().get("plugin_uninstall")!;
    expect(uninstall.description).toMatch(/delete its stored data/);
    expect(uninstall.description).toMatch(/Never use this to refresh/);
  });

  it("brings a reloaded plugin's panel to the front", async () => {
    // Reloading and then saying "done" leaves the user on whatever tab was open,
    // so the change looks like it did not happen.
    const focusPanel = vi.fn(() => "Demo panel");
    const host = stubHost({ focusPanel } as never);
    const result = await tools(host).reload({ id: "example.demo" });
    expect(focusPanel).toHaveBeenCalledWith("example.demo");
    expect(result.text).toContain("Demo panel");
  });

  it("says nothing about a panel when the plugin has none", async () => {
    const host = stubHost({ focusPanel: () => undefined } as never);
    const result = await tools(host).reload({ id: "example.demo" });
    expect(result.text).not.toMatch(/panel/i);
  });

  it("reports the new status", async () => {
    const result = await tools(stubHost()).reload({ id: "example.demo" });
    expect(result.text).toContain("active");
    expect(result.isError).toBeFalsy();
  });

  it("flags an error status so the caller stops and fixes it", async () => {
    const host = stubHost({
      reload: vi.fn(async () => snapshot({ status: "error", error: "boom" })) as never,
    });
    const result = await tools(host).reload({ id: "example.demo" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("boom");
  });
});

describe("plugin_logs", () => {
  it("returns recent lines", async () => {
    const host = stubHost({
      logsFor: (() => [
        { level: "info", message: "activated" },
        { level: "warn", message: "no config" },
      ]) as never,
    });
    const result = await tools(host).logs({ id: "example.demo" });
    expect(result.text).toContain("activated");
    expect(result.text).toContain("WARN");
  });

  it("says so when there is nothing", async () => {
    const result = await tools(stubHost()).logs({ id: "example.demo" });
    expect(result.text).toBe("(no log output)");
  });

  it("caps the output so a loop cannot flood the context", async () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ level: "info", message: `line ${i}` }));
    const host = stubHost({ logsFor: (() => many) as never });
    const result = await tools(host).logs({ id: "example.demo", limit: 5 });
    expect(result.text.split("\n")).toHaveLength(5);
    expect(result.text).toContain("line 199");
  });
});

describe("plugin_list", () => {
  it("shows only installed plugins", async () => {
    const host = stubHost({
      list: (() => [
        snapshot({ id: "builtin.browser", source: "builtin" }),
        snapshot({ id: "example.mine", source: "installed" }),
      ]) as never,
    });
    const result = await tools(host).list();
    expect(result.text).toContain("example.mine");
    expect(result.text).not.toContain("builtin.browser");
  });

  it("says so when nothing is installed", async () => {
    const host = stubHost({ list: (() => []) as never });
    expect((await tools(host).list()).text).toBe("No plugins installed.");
  });

  it("shows the error for a plugin that failed", async () => {
    const host = stubHost({
      list: (() => [snapshot({ status: "error", error: "cannot find module" })]) as never,
    });
    expect((await tools(host).list()).text).toContain("cannot find module");
  });
});

describe("plugin_uninstall", () => {
  it("removes by id", async () => {
    const host = stubHost();
    const result = await tools(host).uninstall({ id: "example.demo" });
    expect(host.calls[0]).toEqual({ method: "uninstall", args: ["example.demo"] });
    expect(result.text).toContain("example.demo");
  });

  it("rejects an empty id", async () => {
    const host = stubHost();
    const result = await tools(host).uninstall({ id: "" });
    expect(result.isError).toBe(true);
    expect(host.calls).toHaveLength(0);
  });
});

describe("describePlugin", () => {
  it("marks a linked install", () => {
    expect(describePlugin(snapshot({ linked: true }))).toContain("linked");
  });

  it("keeps a healthy plugin to one line", () => {
    expect(describePlugin(snapshot())).not.toContain("\n");
  });
});

describe("trimStack", () => {
  it("drops node internal frames", () => {
    const stack = ["Error: x", "    at fn (main.mjs:1:1)", "    at node:internal/run:1:1"].join("\n");
    const trimmed = trimStack(stack);
    expect(trimmed).toContain("main.mjs:1:1");
    expect(trimmed).not.toContain("node:internal");
  });

  it("caps the number of frames", () => {
    const stack = Array.from({ length: 40 }, (_, i) => `at f${i} (x.mjs:1:1)`).join("\n");
    expect(trimStack(stack, 3).split("\n")).toHaveLength(3);
  });

  it("handles a missing stack", () => {
    expect(trimStack(undefined)).toBe("");
  });
});

describe("formatLogs", () => {
  it("aligns the level", () => {
    expect(formatLogs([{ level: "info", message: "a" }])).toBe("INFO  a");
  });

  it("defaults a missing level to info", () => {
    expect(formatLogs([{ message: "a" }])).toBe("INFO  a");
  });
});