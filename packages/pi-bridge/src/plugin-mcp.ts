import type { PluginMcpServerContribution } from "@wanderpilot/plugin-api";

/** Pi limits MCP server names to 1-64 characters of `[a-zA-Z0-9_-]`. */
const NAME_MAX = 64;

const sanitize = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "");

/**
 * Resolves the name Pi sees for a plugin-declared MCP server.
 *
 * Namespacing keeps two plugins — or a plugin and the user's own `mcp.json` —
 * from silently sharing one connection. MCP tool names become
 * `mcp__<server>__<tool>`, so the result is kept ASCII, short and dash-joined.
 */
export function pluginMcpName(pluginId: string, id: string): string {
  const suffix = sanitize(id) || "server";
  const prefix = sanitize(pluginId) || "plugin";
  const full = `plugin-${prefix}-${suffix}`;
  if (full.length <= NAME_MAX) return full;
  // Keep the tail, which carries the server id, and trim the plugin prefix.
  const keep = NAME_MAX - "plugin-".length - suffix.length - 1;
  return `plugin-${prefix.slice(0, Math.max(keep, 1))}-${suffix}`.slice(0, NAME_MAX);
}

export interface RegisteredPluginMcp {
  name: string;
  pluginId: string;
  config: Record<string, unknown>;
}

/** Builds the Pi registration payload; transport-specific fields are dropped. */
export function pluginMcpConfig(server: PluginMcpServerContribution): RegisteredPluginMcp {
  const base: Record<string, unknown> = {};
  if (server.description) base.description = server.description;
  if (server.exposure) base.exposure = server.exposure;

  const config =
    server.transport === "http"
      ? {
          ...base,
          url: server.url,
          ...(server.headers ? { headers: server.headers } : {}),
        }
      : {
          ...base,
          command: server.command,
          ...(server.args && server.args.length > 0 ? { args: server.args } : {}),
          ...(server.env ? { env: server.env } : {}),
        };

  return {
    name: pluginMcpName(server.pluginId ?? "plugin", server.id),
    pluginId: server.pluginId ?? "plugin",
    config,
  };
}

/** Signature of a registration, so an unchanged server keeps its connection. */
export const mcpSignature = (entry: RegisteredPluginMcp): string => JSON.stringify(entry.config);

/**
 * Names to register and unregister for the next sync.
 *
 * Registration is a diff because Pi connects on register and closes on
 * unregister: re-registering everything on every plugin toggle would drop and
 * reconnect servers that did not change. A changed config is unregistered first
 * so the new command or URL is what connects.
 */
export function planMcpSync(
  registered: ReadonlyMap<string, string>,
  desired: RegisteredPluginMcp[],
): { register: RegisteredPluginMcp[]; unregister: string[] } {
  const wanted = new Map(desired.map((entry) => [entry.name, entry]));
  const unregister = new Set<string>();
  for (const name of registered.keys()) {
    if (!wanted.has(name)) unregister.add(name);
  }
  const register = desired.filter((entry) => {
    const current = registered.get(entry.name);
    if (current === undefined) return true;
    if (current === mcpSignature(entry)) return false;
    unregister.add(entry.name);
    return true;
  });
  return { register, unregister: Array.from(unregister) };
}