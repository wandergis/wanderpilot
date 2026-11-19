import type { AgentContextCache, AgentContextPart, AgentContextPartKind } from "@pi-workbench/plugin-api";

/**
 * Local estimate of what fills the model's context window. Pi reports the real
 * prompt token count after each response; the parts below explain where those
 * tokens went, using the same chars/4 heuristic Pi uses for compaction.
 */
export interface ContextBreakdownInput {
  messages: readonly ContextMessage[];
  tools?: readonly ContextTool[];
  activeToolNames?: readonly string[];
  usageTokens?: number | null;
}

export interface ContextMessage {
  role?: string;
  content?: string | readonly ContextBlock[];
  sections?: Record<string, string | null>;
  toolsAdded?: unknown;
  toolName?: string;
  summary?: string;
  command?: string;
  output?: string;
  usage?: { input?: number; cacheRead?: number; cacheWrite?: number };
}

export interface ContextBlock {
  type?: string;
  text?: string;
  thinking?: string;
  name?: string;
  arguments?: unknown;
}

export interface ContextTool {
  name: string;
  description?: string;
  parameters?: unknown;
  promptGuidelines?: readonly string[];
  reachesTools?: unknown;
}

export interface ContextBreakdown {
  parts: AgentContextPart[];
  cache: AgentContextCache | null;
}

const ORDER: AgentContextPartKind[] = [
  "system",
  "tools",
  "skills",
  "memory",
  "files",
  "results",
  "chat",
];

/** Pi counts one image as 4800 chars, i.e. 1200 tokens. */
const IMAGE_TOKENS = 1200;

const tokens = (text: string) => Math.ceil(text.length / 4);
const tokensOfChars = (chars: number) => Math.ceil(chars / 4);

const stringify = (value: unknown) => JSON.stringify(value ?? null);

function contentChars(content: ContextMessage["content"]): { chars: number; images: number } {
  if (typeof content === "string") return { chars: content.length, images: 0 };
  let chars = 0;
  let images = 0;
  for (const block of content ?? []) {
    if (block.type === "text" && block.text) chars += block.text.length;
    else if (block.type === "thinking" && block.thinking) chars += block.thinking.length;
    else if (block.type === "image") images += 1;
  }
  return { chars, images };
}

/** Named prompt sections that belong outside the generic system bucket. */
const SECTION_KIND: Record<string, AgentContextPartKind> = {
  skills: "skills",
  tools: "tools",
  project_context: "memory",
  addendum: "memory",
  memory: "memory",
};

/**
 * Scale estimates so they add up to the provider-reported prompt tokens while
 * keeping each part's share. Largest remainder keeps the total exact.
 */
function normalize(parts: AgentContextPart[], usageTokens: number | null | undefined): AgentContextPart[] {
  const total = parts.reduce((sum, part) => sum + part.tokens, 0);
  if (!usageTokens || usageTokens <= 0 || total <= 0 || total === usageTokens) return parts;
  const scale = usageTokens / total;
  const wanted = parts.map((part) => part.tokens * scale);
  const result = wanted.map((value) => Math.max(0, Math.floor(value)));
  let left = usageTokens - result.reduce((sum, value) => sum + value, 0);
  const order = wanted
    .map((value, index) => [value - Math.floor(value), index] as const)
    .toSorted((a, b) => b[0] - a[0]);
  for (let index = 0; left > 0 && order.length > 0; index = (index + 1) % order.length, left -= 1) {
    result[order[index][1]] += 1;
  }
  return parts.map((part, index) => ({ kind: part.kind, tokens: result[index] }));
}

export function estimateContextBreakdown(input: ContextBreakdownInput): ContextBreakdown {
  const raw: Record<AgentContextPartKind, number> = {
    system: 0,
    tools: 0,
    skills: 0,
    memory: 0,
    files: 0,
    results: 0,
    chat: 0,
  };
  const sections = new Map<string, string>();
  let systemChars = 0;
  const declaredTools = new Map<string, unknown>();
  let cache: AgentContextCache | null = null;

  for (const message of input.messages) {
    if (message.role === "system") {
      const content = contentChars(message.content);
      systemChars += content.chars;
      for (const [name, value] of Object.entries(message.sections ?? {})) {
        if (value === null) sections.delete(name);
        else sections.set(name, value);
      }
      if (Array.isArray(message.toolsAdded)) {
        for (const tool of message.toolsAdded) {
          if (tool && typeof tool === "object" && "name" in tool) {
            declaredTools.set(String(tool.name), tool);
          }
        }
      } else if (message.toolsAdded) {
        declaredTools.set("__payload__", message.toolsAdded);
      }
      continue;
    }
    if (message.role === "user") {
      const content = contentChars(message.content);
      raw.chat += tokensOfChars(content.chars);
      raw.files += content.images * IMAGE_TOKENS;
      continue;
    }
    if (message.role === "assistant") {
      let chars = 0;
      for (const block of Array.isArray(message.content) ? message.content : []) {
        if (block.type === "text" && block.text) chars += block.text.length;
        else if (block.type === "thinking" && block.thinking) chars += block.thinking.length;
        else if (block.type === "toolCall") {
          chars += (block.name?.length ?? 0) + stringify(block.arguments).length;
        }
      }
      raw.chat += tokensOfChars(chars);
      const usage = message.usage;
      const total = (usage?.input ?? 0) + (usage?.cacheRead ?? 0) + (usage?.cacheWrite ?? 0);
      if (usage && total > 0) cache = { read: usage.cacheRead ?? 0, total };
      continue;
    }
    if (message.role === "toolResult") {
      const content = contentChars(message.content);
      const kind = message.toolName === "read" ? "files" : "results";
      raw[kind] += tokensOfChars(content.chars);
      raw.files += content.images * IMAGE_TOKENS;
      continue;
    }
    if (message.role === "bashExecution") {
      raw.results += tokens(`${message.command ?? ""}${message.output ?? ""}`);
      continue;
    }
    if (message.role === "branchSummary" || message.role === "compactionSummary") {
      raw.chat += tokens(message.summary ?? "");
      continue;
    }
    if (message.role === "custom") {
      raw.results += tokensOfChars(contentChars(message.content).chars);
    }
  }

  raw.system += tokensOfChars(systemChars);
  for (const [name, value] of sections) {
    raw[SECTION_KIND[name] ?? "system"] += tokens(value);
  }

  if (declaredTools.size > 0) {
    raw.tools += tokens(stringify([...declaredTools.values()]));
  } else {
    const active = new Set(input.activeToolNames ?? input.tools?.map((tool) => tool.name) ?? []);
    for (const tool of input.tools ?? []) {
      if (input.activeToolNames && !active.has(tool.name)) continue;
      raw.tools += tokens(
        stringify({
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
          promptGuidelines: tool.promptGuidelines,
          reachesTools: tool.reachesTools,
        }),
      );
    }
  }

  const parts = normalize(
    ORDER.map((kind) => ({ kind, tokens: raw[kind] })).filter((part) => part.tokens > 0),
    input.usageTokens,
  );
  return { parts, cache };
}
