import type { McpServerSummary } from "@pi-workbench/plugin-api";

/**
 * Reduces `mcp.json` to display-safe summaries. Server commands, args and
 * environment variables stay in the main process so the renderer can show
 * which servers Pi will load without exposing credentials.
 */
export function summarizeMcpServers(config: unknown): McpServerSummary[] {
  if (!isRecord(config)) return [];
  const servers = config.mcpServers;
  if (!isRecord(servers)) return [];

  const result: McpServerSummary[] = [];
  for (const [name, entry] of Object.entries(servers)) {
    if (!isRecord(entry)) continue;
    const summary: McpServerSummary = {
      name,
      transport: transportOf(entry),
      enabled: entry.enabled !== false,
    };
    if (typeof entry.description === "string" && entry.description.trim()) {
      summary.description = entry.description.trim().slice(0, 160);
    }
    result.push(summary);
  }
  return result.sort((left, right) => left.name.localeCompare(right.name));
}

function transportOf(entry: Record<string, unknown>): McpServerSummary["transport"] {
  const declared = typeof entry.type === "string" ? entry.type.toLowerCase() : "";
  if (declared === "sse" || declared === "http" || declared === "stdio") return declared;
  if (typeof entry.url === "string") return entry.url.startsWith("http") ? "http" : "unknown";
  if (typeof entry.command === "string") return "stdio";
  return "unknown";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
