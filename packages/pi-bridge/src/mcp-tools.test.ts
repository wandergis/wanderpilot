import { describe, expect, it } from "vitest";
import { mcpToolsFor } from "./mcp-tools";

const tools = [
  {
    name: "mcp__exa__web_fetch_exa",
    description: " Read a page.\n\nBest for: reading known URLs.",
  },
  { name: "mcp__exa__web_search_exa", description: "Search the web." },
  { name: "mcp__my__srv__run", description: "Only for my__srv." },
  { name: "mcp__exafoo__escape" },
  { name: "mcp__exa" },
  { name: "bash", description: "Not MCP." },
];

describe("mcpToolsFor", () => {
  it("strips the server prefix and keeps descriptions", () => {
    expect(mcpToolsFor("exa", tools)).toEqual([
      { name: "web_fetch_exa", description: "Read a page." },
      { name: "web_search_exa", description: "Search the web." },
    ]);
  });

  it("matches configured names exactly, including ones that contain __", () => {
    expect(mcpToolsFor("my__srv", tools)).toEqual([
      { name: "run", description: "Only for my__srv." },
    ]);
  });

  it("returns nothing for an unconnected or unknown server", () => {
    expect(mcpToolsFor("idle", tools)).toEqual([]);
  });
});
