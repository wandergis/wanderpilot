import type { McpToolInfo } from "@pi-workbench/plugin-api";

/** Pi registers MCP tools as `mcp__<server>__<tool>`; the count is per connected server. */
const mcpPrefix = (server: string) => `mcp__${server}__`;

/**
 * Tools the active session registered for one server. Matching the configured
 * name exactly keeps servers that themselves contain `__` from being confused
 * with each other.
 */
export function mcpToolsFor(
  server: string,
  tools: readonly { name: string; description?: string }[],
): McpToolInfo[] {
  const prefix = mcpPrefix(server);
  return tools
    .filter((tool) => tool.name.startsWith(prefix) && tool.name.length > prefix.length)
    .map((tool) => {
      // Server descriptions put the one-line summary first and the "Best for…"
      // detail after a blank line; a card only needs the summary.
      const description = tool.description
        ?.split(/\n\s*\n/)[0]
        ?.replace(/\s+/g, " ")
        .trim();
      return {
        name: tool.name.slice(prefix.length),
        ...(description
          ? { description: description.length > 240 ? `${description.slice(0, 239)}…` : description }
          : {}),
      };
    })
    .sort((left, right) => left.name.localeCompare(right.name));
}
