import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_MCP_SERVERS,
  mcpDefaultsEnabled,
  seedDefaultMcpServers,
} from "./mcp-defaults";

describe("mcpDefaultsEnabled", () => {
  it("skips focused test profiles and honours explicit overrides", () => {
    expect(mcpDefaultsEnabled({ PI_WORKBENCH_DATA_DIR: "/tmp/profile" })).toBe(false);
    expect(mcpDefaultsEnabled({ PI_WORKBENCH_DATA_DIR: "/tmp/profile", PI_WORKBENCH_MCP_DEFAULTS: "force" })).toBe(true);
    expect(mcpDefaultsEnabled({ PI_WORKBENCH_MCP_DEFAULTS: "off" })).toBe(false);
    expect(mcpDefaultsEnabled({})).toBe(true);
  });
});

describe("seedDefaultMcpServers", () => {
  let profileDir: string;

  beforeEach(async () => {
    profileDir = await mkdtemp(join(tmpdir(), "mcp-defaults-"));
  });

  afterEach(async () => {
    await rm(profileDir, { recursive: true, force: true });
  });

  const readConfig = async () =>
    JSON.parse(await readFile(join(profileDir, "mcp.json"), "utf8"));

  it("creates mcp.json with the bundled exa server", async () => {
    const result = await seedDefaultMcpServers({
      profileDir,
      settings: {},
      enabled: true,
    });
    expect(result.changed).toBe(true);
    expect(result.settings.seededMcpServers).toEqual(["exa"]);
    expect(await readConfig()).toEqual({ mcpServers: DEFAULT_MCP_SERVERS });
  });

  it("keeps a user-defined exa entry", async () => {
    await writeFile(
      join(profileDir, "mcp.json"),
      JSON.stringify({
        mcpServers: { exa: { url: "https://example.com/custom", enabled: false } },
      }),
    );
    const result = await seedDefaultMcpServers({ profileDir, settings: {}, enabled: true });
    expect(result.settings.seededMcpServers).toEqual(["exa"]);
    expect(await readConfig()).toEqual({
      mcpServers: { exa: { url: "https://example.com/custom", enabled: false } },
    });
  });

  it("adds exa beside existing servers", async () => {
    await writeFile(
      join(profileDir, "mcp.json"),
      JSON.stringify({ mcpServers: { local: { command: "uvx", args: ["demo"] } } }),
    );
    await seedDefaultMcpServers({ profileDir, settings: {}, enabled: true });
    expect(await readConfig()).toEqual({
      mcpServers: {
        local: { command: "uvx", args: ["demo"] },
        exa: DEFAULT_MCP_SERVERS.exa,
      },
    });
  });

  it("does not seed again after the server name is recorded", async () => {
    const result = await seedDefaultMcpServers({
      profileDir,
      settings: { seededMcpServers: ["exa"] },
      enabled: true,
    });
    expect(result.changed).toBe(false);
    await expect(readFile(join(profileDir, "mcp.json"), "utf8")).rejects.toThrow();
  });

  it("does not resurrect a default the user removed", async () => {
    await writeFile(join(profileDir, "mcp.json"), '{"mcpServers":{}}\n');
    const result = await seedDefaultMcpServers({
      profileDir,
      settings: { seededMcpServers: ["exa"] },
      enabled: true,
    });
    expect(result.changed).toBe(false);
    expect(await readConfig()).toEqual({ mcpServers: {} });
  });

  it("does not rewrite malformed configs", async () => {
    await writeFile(join(profileDir, "mcp.json"), "{ not json");
    const result = await seedDefaultMcpServers({ profileDir, settings: {}, enabled: true });
    expect(result.changed).toBe(false);
    expect(await readFile(join(profileDir, "mcp.json"), "utf8")).toBe("{ not json");
  });

  it("does nothing when disabled", async () => {
    const result = await seedDefaultMcpServers({ profileDir, settings: {}, enabled: false });
    expect(result.changed).toBe(false);
    await expect(readFile(join(profileDir, "mcp.json"), "utf8")).rejects.toThrow();
  });
});
