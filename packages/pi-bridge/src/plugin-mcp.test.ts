import { describe, expect, it } from "vitest";
import { mcpSignature, planMcpSync, pluginMcpConfig, pluginMcpName } from "./plugin-mcp";

describe("plugin MCP names", () => {
  it("namespaces a server by plugin so two plugins cannot share a connection", () => {
    expect(pluginMcpName("example.focus", "docs")).toBe("plugin-example-focus-docs");
    expect(pluginMcpName("Acme Tools", "Docs Server")).toBe("plugin-acme-tools-docs-server");
  });

  it("stays inside Pi's 64 character limit", () => {
    const name = pluginMcpName("a".repeat(64), "b".repeat(32));
    expect(name.length).toBeLessThanOrEqual(64);
    expect(name.endsWith("b".repeat(32))).toBe(true);
  });

  it("falls back to readable parts when an id has no usable characters", () => {
    expect(pluginMcpName("插件", "文档")).toBe("plugin-plugin-server");
  });
});

describe("plugin MCP config", () => {
  it("builds a stdio registration and drops empty collections", () => {
    const entry = pluginMcpConfig({
      id: "docs",
      pluginId: "example.focus",
      transport: "stdio",
      command: "npx",
      args: ["-y", "docs-server"],
      env: { TOKEN: "abc" },
      exposure: "deferred",
      description: "Documentation tools",
    });
    expect(entry.name).toBe("plugin-example-focus-docs");
    expect(entry.config).toEqual({
      description: "Documentation tools",
      exposure: "deferred",
      command: "npx",
      args: ["-y", "docs-server"],
      env: { TOKEN: "abc" },
    });
  });

  it("never mixes stdio and http fields", () => {
    const http = pluginMcpConfig({
      id: "issues",
      pluginId: "example.focus",
      transport: "http",
      url: "https://mcp.example.com/tools",
      headers: { "X-Client": "wanderpilot" },
    });
    expect(http.config).toEqual({
      url: "https://mcp.example.com/tools",
      headers: { "X-Client": "wanderpilot" },
    });
    const stdio = pluginMcpConfig({
      id: "docs",
      pluginId: "example.focus",
      transport: "stdio",
      command: "docs-server",
      args: [],
    });
    expect(stdio.config).toEqual({ command: "docs-server" });
  });
});

describe("planMcpSync", () => {
  const entry = pluginMcpConfig({
    id: "docs",
    pluginId: "example.focus",
    transport: "stdio",
    command: "docs-server",
  });

  it("registers a new server and leaves an unchanged one connected", () => {
    const first = planMcpSync(new Map(), [entry]);
    expect(first.register).toHaveLength(1);
    expect(first.unregister).toEqual([]);

    const again = planMcpSync(new Map([[entry.name, mcpSignature(entry)]]), [entry]);
    expect(again.register).toEqual([]);
    expect(again.unregister).toEqual([]);
  });

  it("reconnects a changed server and forgets a removed one", () => {
    const changed = pluginMcpConfig({
      id: "docs",
      pluginId: "example.focus",
      transport: "stdio",
      command: "docs-server-v2",
    });
    const plan = planMcpSync(new Map([[entry.name, mcpSignature(entry)]]), [changed]);
    expect(plan.unregister).toEqual([entry.name]);
    expect(plan.register.map((item) => item.name)).toEqual([entry.name]);

    const dropped = planMcpSync(new Map([[entry.name, mcpSignature(entry)]]), []);
    expect(dropped.register).toEqual([]);
    expect(dropped.unregister).toEqual([entry.name]);
  });
});