import { existsSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** MCP entries a workbench profile starts with. */
export const DEFAULT_MCP_SERVERS: Record<string, Record<string, unknown>> = {
  exa: { url: "https://mcp.exa.ai/mcp" },
};

interface SeedableSettings {
  /**
   * Default server names this profile has already been offered. A name stays
   * here after the user removes the server, so deleting a default is final
   * while newly added defaults still reach existing profiles.
   */
  seededMcpServers?: string[];
}

/**
 * Focused test launches always point `PI_WORKBENCH_DATA_DIR` at a throwaway
 * profile, so they must not start a remote MCP connection. Developers can opt
 * in explicitly, and packaged installs have no override at all.
 */
export function mcpDefaultsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const mode = env.PI_WORKBENCH_MCP_DEFAULTS;
  if (mode === "off") return false;
  if (mode === "force") return true;
  return !env.PI_WORKBENCH_DATA_DIR;
}

/**
 * Merges the bundled MCP defaults into `agent/mcp.json` once per profile. A
 * user-defined entry with the same name always wins, and the seeded-name list
 * keeps a deliberately removed server from coming back on the next launch.
 */
export async function seedDefaultMcpServers(options: {
  profileDir: string;
  settings: SeedableSettings;
  enabled: boolean;
}): Promise<{ settings: SeedableSettings; changed: boolean }> {
  if (!options.enabled) return { settings: options.settings, changed: false };

  const seeded = Array.isArray(options.settings.seededMcpServers)
    ? options.settings.seededMcpServers.filter((name): name is string => typeof name === "string")
    : [];
  const pending = Object.keys(DEFAULT_MCP_SERVERS).filter((name) => !seeded.includes(name));
  if (pending.length === 0) {
    return { settings: options.settings, changed: false };
  }

  const path = join(options.profileDir, "mcp.json");
  let config: Record<string, unknown> = {};
  if (existsSync(path)) {
    try {
      const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
      if (!isRecord(parsed)) return { settings: options.settings, changed: false };
      config = parsed;
    } catch {
      return { settings: options.settings, changed: false };
    }
  }

  if (config.mcpServers !== undefined && !isRecord(config.mcpServers)) {
    return { settings: options.settings, changed: false };
  }
  const servers = isRecord(config.mcpServers) ? { ...config.mcpServers } : {};
  let added = false;
  for (const name of pending) {
    if (name in servers) continue;
    servers[name] = DEFAULT_MCP_SERVERS[name];
    added = true;
  }
  if (added) {
    const temp = `${path}.tmp`;
    await writeFile(temp, `${JSON.stringify({ ...config, mcpServers: servers }, null, 2)}\n`, "utf8");
    await rename(temp, path);
  }
  return {
    settings: { ...options.settings, seededMcpServers: [...seeded, ...pending] },
    changed: true,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
