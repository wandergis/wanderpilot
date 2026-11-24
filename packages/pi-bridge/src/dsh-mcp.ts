/**
 * MCP servers carried by a dsh profile.
 *
 * Two directions: reading them out of `cordis.patch.yml` during a scan, and
 * merging them into the workbench's own `mcp.json` on import. Both are about
 * shape translation between two config formats and share nothing with package
 * scanning, which is why they moved out of dsh-import.ts.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseDocument } from "yaml";
import { assertValidMcpEntry } from "./mcp-json";
import { isRecord, readJson } from "./dsh-shared";
import type { DshImportItem, DshMcpAsset } from "./dsh-import-types";

export async function scanMcpConfig(path: string, profile: string): Promise<DshImportItem[]> {
  if (!existsSync(path)) return [];
  const text = await readFile(path, "utf8").catch(() => "");
  if (!text.trim()) return [];
  let parsed: unknown;
  try {
    const doc = parseDocument(text, { prettyErrors: false });
    parsed = doc.toJS({ maxAliasCount: 100 });
  } catch {
    return [];
  }
  const entries = new Map<string, DshMcpAsset>();
  const seen = new WeakSet<object>();
  const visit = (node: unknown, context: string): void => {
    if (!isRecord(node) && !Array.isArray(node)) return;
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) visit(item, context);
      return;
    }
    const name = typeof node.name === "string" ? node.name : "";
    const id = typeof node.id === "string" ? node.id : "";
    const mcpContext = /mcp/i.test(`${context} ${name} ${id}`);
    for (const key of ["mcpServers", "servers"] as const) {
      const value = node[key];
      if (!isRecord(value)) continue;
      if (key === "servers" && !mcpContext) continue;
      for (const [serverName, entry] of Object.entries(value)) {
        const normalized = normalizeMcpEntry(entry);
        if (normalized) entries.set(serverName, { name: serverName, entry: normalized, source: path });
      }
    }
    const childContext = mcpContext ? `${context} mcp` : context;
    for (const [key, value] of Object.entries(node)) visit(value, `${childContext} ${key}`);
  };
  visit(parsed, "");
  return [...entries.values()].map((asset) => {
    const command = typeof asset.entry.command === "string" ? asset.entry.command : "";
    const url = typeof asset.entry.url === "string" ? asset.entry.url : "";
    return {
      id: `mcp:${profile}:${asset.name}`,
      kind: "mcp" as const,
      classification: "auto" as const,
      name: asset.name,
      description: command || url,
      profile,
      path: asset.source,
      reasons: ["dsh mcp-manager 配置可直接合并进工作台 mcp.json，下次会话启动时生效。"],
      contents: [command ? `stdio · ${command}` : `http · ${url}`],
      mcp: [asset],
    };
  });
}

export function normalizeMcpEntry(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  const transport = typeof value.transport === "string" ? value.transport : "";
  const command = typeof value.command === "string" ? value.command.trim() : "";
  const url = typeof value.url === "string" ? value.url.trim() : "";
  const entry: Record<string, unknown> = {
    type: transport === "stdio" || command ? "stdio" : "streamable-http",
  };
  if (value.enabled === false) entry.enabled = false;
  if (command) {
    entry.command = command;
    if (Array.isArray(value.args)) {
      const args = value.args.filter((arg): arg is string => typeof arg === "string");
      if (args.length > 0) entry.args = args;
    }
    if (isStringMap(value.env)) entry.env = { ...value.env };
    if (typeof value.cwd === "string" && value.cwd) entry.cwd = value.cwd;
  } else if (/^https?:\/\//.test(url)) {
    entry.url = url;
    if (isStringMap(value.headers)) entry.headers = { ...value.headers };
  } else {
    return undefined;
  }
  if (typeof value.toolCallTimeoutMs === "number" && value.toolCallTimeoutMs > 0) {
    entry.timeout = Math.max(1, Math.ceil(value.toolCallTimeoutMs / 1000));
  }
  if (isRecord(value.oauth)) entry.oauth = value.oauth;
  return entry;
}

export async function mergeDshMcp(
  profileDir: string,
  entries: DshMcpAsset[],
  overwrite = false,
): Promise<{ merged: string[]; skipped: string[] }> {
  const path = join(profileDir, "mcp.json");
  const config = (await readJson(path)) ?? {};
  const servers = isRecord(config.mcpServers) ? { ...config.mcpServers } : {};
  const merged: string[] = [];
  const skipped: string[] = [];
  for (const entry of entries) {
    if (servers[entry.name] !== undefined && !overwrite) {
      skipped.push(entry.name);
      continue;
    }
    assertValidMcpEntry(entry.name, entry.entry);
    servers[entry.name] = entry.entry;
    merged.push(entry.name);
  }
  if (merged.length > 0) {
    await mkdir(profileDir, { recursive: true });
    await writeFile(
      path,
      `${JSON.stringify({ ...config, mcpServers: servers }, null, 2)}\n`,
      "utf8",
    );
  }
  return { merged, skipped };
}

function isStringMap(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((item) => typeof item === "string");
}
