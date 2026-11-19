import { describe, expect, it } from "vitest";
import { summarizeMcpServers } from "./mcp-config";

describe("summarizeMcpServers", () => {
  it("describes servers without leaking command or env values", () => {
    const summary = summarizeMcpServers({
      mcpServers: {
        "local-tools": {
          command: "uvx",
          args: ["mcp-server"],
          env: { TOKEN: "secret" },
          description: "Local helper",
        },
        search: { url: "https://mcp.example.com/sse", type: "sse", enabled: false },
      },
    });
    expect(summary).toEqual([
      {
        name: "local-tools",
        transport: "stdio",
        enabled: true,
        description: "Local helper",
      },
      { name: "search", transport: "sse", enabled: false },
    ]);
    expect(JSON.stringify(summary)).not.toContain("secret");
  });

  it("ignores malformed configs", () => {
    expect(summarizeMcpServers(undefined)).toEqual([]);
    expect(summarizeMcpServers({ mcpServers: [] })).toEqual([]);
    expect(summarizeMcpServers({ mcpServers: { bad: "value" } })).toEqual([]);
  });
});
