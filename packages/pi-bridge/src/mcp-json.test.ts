import { describe, expect, it } from "vitest";
import {
  assertMcpServerName,
  assertValidMcpEntry,
  parseMcpJsonInput,
  putMcpServer,
  splitCommandLine,
} from "./mcp-json";

describe("parseMcpJsonInput", () => {
  it("accepts a full mcpServers document and keeps native Pi fields", () => {
    const entries = parseMcpJsonInput(
      JSON.stringify({
        $schema: "ignored-top-level",
        mcpServers: {
          docs: {
            url: "https://example.com/mcp",
            headers: { Authorization: "Bearer ${DOCS_TOKEN}" },
            timeout: 90,
            exposure: "direct",
            oauth: { clientId: "client" },
          },
        },
      }),
    );
    expect(entries.docs).toMatchObject({
      url: "https://example.com/mcp",
      headers: { Authorization: "Bearer ${DOCS_TOKEN}" },
      timeout: 90,
      exposure: "direct",
      oauth: { clientId: "client" },
    });
  });

  it("accepts a bare name map and a single named entry", () => {
    expect(parseMcpJsonInput('{"fs":{"command":"npx","args":["-y","srv"]}}')).toEqual({
      fs: { command: "npx", args: ["-y", "srv"] },
    });
    expect(
      parseMcpJsonInput('{"name":"fs","command":"npx","args":["-y","srv"],"env":{"A":"1"}}'),
    ).toEqual({ fs: { command: "npx", args: ["-y", "srv"], env: { A: "1" } } });
  });

  it("rejects SSE, bad names, ambiguous transports and bad env values", () => {
    expect(() =>
      parseMcpJsonInput('{"old":{"type":"sse","url":"https://example.com/sse"}}'),
    ).toThrow(/legacy SSE/);
    expect(() => parseMcpJsonInput('{"bad.name":{"command":"npx"}}')).toThrow(/Server name/);
    expect(() =>
      parseMcpJsonInput('{"both":{"command":"npx","url":"https://example.com/mcp"}}'),
    ).toThrow(/either command or url/);
    expect(() =>
      parseMcpJsonInput('{"fs":{"command":"npx","env":{"A":1}}}'),
    ).toThrow(/env\.A/);
    expect(() => parseMcpJsonInput("[]")).toThrow(/JSON object/);
    expect(() => parseMcpJsonInput("{}")).toThrow(/No MCP servers/);
    expect(() => parseMcpJsonInput("{oops")).toThrow(/Invalid JSON/);
  });

  it("rejects entries without a command or URL, and non-positive timeouts", () => {
    expect(() => parseMcpJsonInput('{"empty":{}}')).toThrow(/needs a command/);
    expect(() =>
      parseMcpJsonInput('{"fs":{"command":"npx","timeout":0}}'),
    ).toThrow(/positive number/);
  });
});

describe("assertMcpServerName", () => {
  it("matches Pi's server-name grammar", () => {
    expect(() => assertMcpServerName("github_1")).not.toThrow();
    expect(() => assertMcpServerName("a".repeat(64))).not.toThrow();
    expect(() => assertMcpServerName("a".repeat(65))).toThrow();
    expect(() => assertMcpServerName("dot.name")).toThrow();
    expect(() => assertMcpServerName("space name")).toThrow();
  });
});

describe("splitCommandLine", () => {
  it("splits terminal-style commands and keeps quoted arguments together", () => {
    expect(splitCommandLine("npx -y @modelcontextprotocol/server-filesystem .")).toEqual({
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-filesystem", "."],
    });
    expect(splitCommandLine(`node "a b.js" 'c d'`)).toEqual({
      command: "node",
      args: ["a b.js", "c d"],
    });
    expect(splitCommandLine("echo a\\ b")).toEqual({ command: "echo", args: ["a b"] });
  });

  it("reports empty and unterminated input", () => {
    expect(() => splitCommandLine("   ")).toThrow(/empty/);
    expect(() => splitCommandLine(`echo "unterminated`)).toThrow(/unterminated quote/);
  });
});

describe("assertValidMcpEntry", () => {
  it("accepts a stdio entry with env and an HTTP entry with headers", () => {
    expect(() =>
      assertValidMcpEntry("fs", { command: "npx", args: ["-y"], env: { TOKEN: "${TOKEN}" } }),
    ).not.toThrow();
    expect(() =>
      assertValidMcpEntry("docs", { type: "http", url: "https://x.dev/mcp", headers: { A: "b" } }),
    ).not.toThrow();
    expect(() =>
      assertValidMcpEntry("docs", { type: "streamable-http", url: "https://x.dev/mcp" }),
    ).not.toThrow();
  });
});

describe("putMcpServer", () => {
  const existing = { docs: { url: "https://old.dev/mcp" }, keep: { command: "x" } };

  it("adds a new server without touching the others", () => {
    const next = putMcpServer(existing, "fresh", { command: "npx" });
    expect(Object.keys(next).toSorted()).toEqual(["docs", "fresh", "keep"]);
    expect(next.keep).toBe(existing.keep);
  });

  it("overwrites an existing server on save", () => {
    const next = putMcpServer(existing, "docs", { url: "https://new.dev/mcp" });
    expect(next.docs).toEqual({ url: "https://new.dev/mcp" });
    expect(Object.keys(next)).toHaveLength(2);
  });

  /**
   * Entries are keyed by name, so a rename that only writes the new key leaves
   * the old one behind and the server shows up twice.
   */
  it("drops the old key when a rename is declared", () => {
    const next = putMcpServer(existing, "renamed", { url: "https://old.dev/mcp" }, "docs");
    expect(Object.keys(next).toSorted()).toEqual(["keep", "renamed"]);
    expect(next.docs).toBeUndefined();
  });

  it("treats an unchanged name as no rename", () => {
    const next = putMcpServer(existing, "docs", { url: "https://x.dev" }, "docs");
    expect(Object.keys(next).toSorted()).toEqual(["docs", "keep"]);
  });

  it("refuses to rename away from a server that is not there", () => {
    // Silently creating "renamed" while claiming to move "ghost" would hide a
    // stale UI state instead of surfacing it.
    expect(() =>
      putMcpServer<Record<string, unknown>>(existing, "renamed", {}, "ghost"),
    ).toThrow(/ghost/);
  });

  it("does not mutate the input map", () => {
    putMcpServer<Record<string, unknown>>(existing, "renamed", {}, "docs");
    expect(Object.keys(existing).sort()).toEqual(["docs", "keep"]);
  });
});
