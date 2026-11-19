import { basename } from "node:path";
import { tmpdir } from "node:os";
import type { ChatItem, TokenUsage } from "@pi-workbench/plugin-api";

const MAX_TEXT = 8000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function contentText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (!isRecord(block)) continue;
    if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
    if (block.type === "thinking" && typeof block.thinking === "string") parts.push(block.thinking);
  }
  return parts.join("\n").trim();
}

function usageOf(value: unknown): TokenUsage | undefined {
  if (!isRecord(value)) return undefined;
  const num = (key: string) => (typeof value[key] === "number" ? (value[key] as number) : 0);
  const total =
    typeof value.totalTokens === "number"
      ? value.totalTokens
      : num("input") + num("output") + num("cacheWrite");
  if (total <= 0) return undefined;
  const cost =
    isRecord(value.cost) && typeof value.cost.total === "number" ? value.cost.total : 0;
  return {
    input: num("input"),
    output: num("output"),
    cacheRead: num("cacheRead"),
    cacheWrite: num("cacheWrite"),
    totalTokens: total,
    cost,
  };
}

/** Epoch millis from either the message's numeric timestamp or the entry's ISO stamp. */
function timeOf(message: unknown, entry: Record<string, unknown>): number {
  if (isRecord(message) && typeof message.timestamp === "number") return message.timestamp;
  const iso = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : Number.NaN;
  return Number.isFinite(iso) ? iso : Date.now();
}

/**
 * Finds the transcript file pi-subagents writes for one background agent.
 *
 * The path comes from the `Agent` tool's own result text (`Agent ID` +
 * `Output file`), so nothing reads package internals. The caller still checks
 * that the file is a `pi-subagents-*` output inside the OS temp directory.
 */
export function subagentOutputPath(items: readonly ChatItem[], id: string): string | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item?.kind !== "tool" || item.name !== "Agent") continue;
    const output = String(item.output ?? "");
    if (!output.includes(id)) continue;
    const file = /Output file:\s*(.+)/.exec(output)?.[1]?.trim();
    if (file) return file;
  }
  return undefined;
}

/** Guard against a transcript path escaping the temp directory or another agent's file. */
export function isSubagentOutputPath(path: string, id: string): boolean {
  return path.startsWith(tmpdir()) && basename(path) === `${id}.output`;
}

/**
 * Rebuilds the child's conversation as the same `ChatItem[]` the main stream
 * renders, so a subagent can open in the identical message/tool UI instead of
 * a bespoke inspector. Tool results are paired back onto their call by
 * `toolCallId`; thinking stays on the assistant item.
 */
export function parseSubagentChat(raw: string): ChatItem[] {
  const items: ChatItem[] = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(entry)) continue;
    const message = isRecord(entry.message) ? entry.message : undefined;
    if (!message) continue;
    const role = typeof message.role === "string" ? message.role : entry.type;
    const at = timeOf(message, entry);
    const content = message.content;

    if (role === "user") {
      const text = contentText(content);
      if (text) {
        items.push({
          kind: "user",
          id: `sub-user-${items.length}`,
          text: text.slice(0, MAX_TEXT),
          timestamp: at,
        });
      }
      continue;
    }

    if (role === "assistant") {
      if (!Array.isArray(content)) {
        const text = contentText(content);
        if (text) {
          items.push({
            kind: "assistant",
            id: `sub-assistant-${items.length}`,
            text: text.slice(0, MAX_TEXT),
            thinking: "",
            streaming: false,
            usage: usageOf(message.usage),
            timestamp: at,
          });
        }
        continue;
      }
      const textParts: string[] = [];
      const thinkingParts: string[] = [];
      const calls: Array<{ id: string; name: string; args: Record<string, unknown> }> = [];
      for (const block of content) {
        if (!isRecord(block)) continue;
        if (block.type === "thinking" && typeof block.thinking === "string") {
          if (block.thinking.trim()) thinkingParts.push(block.thinking.trim());
        } else if (block.type === "text" && typeof block.text === "string") {
          if (block.text.trim()) textParts.push(block.text.trim());
        } else if (block.type === "toolCall" || block.type === "tool_call") {
          const name =
            typeof block.name === "string"
              ? block.name
              : typeof block.toolName === "string"
                ? block.toolName
                : "tool";
          const args = block.arguments ?? block.input;
          calls.push({
            id: typeof block.id === "string" ? block.id : `sub-call-${items.length}-${calls.length}`,
            name,
            args: isRecord(args) ? args : {},
          });
        }
      }
      const text = textParts.join("\n").trim();
      const thinking = thinkingParts.join("\n").trim();
      if (text || thinking) {
        items.push({
          kind: "assistant",
          id: `sub-assistant-${items.length}`,
          text: text.slice(0, MAX_TEXT),
          thinking: thinking.slice(0, MAX_TEXT),
          streaming: false,
          usage: usageOf(message.usage),
          timestamp: at,
        });
      }
      for (const call of calls) {
        items.push({
          kind: "tool",
          id: `sub-tool-${call.id}`,
          callId: call.id,
          name: call.name,
          args: call.args,
          status: "running",
          output: "",
          timestamp: at,
        });
      }
      continue;
    }

    if (role === "toolResult" || role === "tool") {
      const text = contentText(content);
      const callId = typeof message.toolCallId === "string" ? message.toolCallId : undefined;
      const target = callId
        ? items.find((item) => item.kind === "tool" && item.callId === callId)
        : undefined;
      if (target?.kind === "tool") {
        target.status = message.isError === true ? "error" : "ok";
        target.output = text.slice(0, MAX_TEXT);
        target.durationMs =
          typeof message.durationMs === "number" ? message.durationMs : undefined;
      } else {
        items.push({
          kind: "notice",
          id: `sub-result-${items.length}`,
          text: `${String(message.toolName ?? "tool")}: ${text}`.slice(0, MAX_TEXT),
          tone: message.isError === true ? "error" : "info",
          timestamp: at,
        });
      }
    }
  }
  return items;
}
