import type {
  PluginCompletionMessage,
  PluginCompletionRequest,
  PluginCompletionResult,
} from "@wanderpilot/plugin-api";
import type { Api, AssistantMessage, Message, Model } from "@earendil-works/pi-ai";

/**
 * Bounds for `services.agent.complete`.
 *
 * A plugin gets one bounded request, not a turn: it cannot attach tools, read
 * the transcript, or stream into the conversation. Everything here exists so a
 * single misbehaving plugin cannot spend the user's quota or block the engine.
 */
export const COMPLETION_LIMITS = {
  maxMessages: 16,
  maxMessageChars: 8000,
  maxTotalChars: 24000,
  maxSystemChars: 8000,
  defaultMaxTokens: 512,
  maxMaxTokens: 4096,
  callsPerWindow: 8,
  windowMs: 60_000,
  timeoutMs: 60_000,
} as const;

export interface NormalizedCompletion {
  model?: { provider: string; id: string };
  system?: string;
  messages: PluginCompletionMessage[];
  maxTokens: number;
  temperature?: number;
}

export class CompletionBudget {
  private readonly calls = new Map<string, number[]>();

  constructor(
    private readonly limit: number = COMPLETION_LIMITS.callsPerWindow,
    private readonly windowMs: number = COMPLETION_LIMITS.windowMs,
    private readonly now: () => number = Date.now,
  ) {}

  /** Reserves one call; throws when the plugin already used its budget. */
  take(pluginId: string): void {
    const at = this.now();
    const recent = (this.calls.get(pluginId) ?? []).filter((stamp) => at - stamp < this.windowMs);
    if (recent.length >= this.limit) {
      throw new Error(
        `completion budget exhausted: ${this.limit} calls per ${Math.round(this.windowMs / 1000)}s`,
      );
    }
    recent.push(at);
    this.calls.set(pluginId, recent);
  }
}

const fail = (message: string): never => {
  throw new Error(`invalid completion request: ${message}`);
};

/** Validates and clamps a request before it reaches a provider. */
export function normalizeCompletionRequest(request: PluginCompletionRequest): NormalizedCompletion {
  if (!request || typeof request !== "object") fail("expected an object");
  const messages = Array.isArray(request.messages) ? request.messages : fail("messages must be an array");
  if (messages.length === 0) fail("messages must not be empty");
  if (messages.length > COMPLETION_LIMITS.maxMessages) {
    fail(`at most ${COMPLETION_LIMITS.maxMessages} messages`);
  }

  let total = 0;
  const normalized: PluginCompletionMessage[] = messages.map((message, index) => {
    const role = message?.role;
    if (role !== "user" && role !== "assistant") fail(`messages[${index}].role must be user or assistant`);
    const content = typeof message.content === "string" ? message.content : fail(`messages[${index}].content must be a string`);
    if (content.length === 0) fail(`messages[${index}].content must not be empty`);
    if (content.length > COMPLETION_LIMITS.maxMessageChars) {
      fail(`messages[${index}].content exceeds ${COMPLETION_LIMITS.maxMessageChars} characters`);
    }
    total += content.length;
    return { role, content };
  });
  if (total > COMPLETION_LIMITS.maxTotalChars) {
    fail(`conversation exceeds ${COMPLETION_LIMITS.maxTotalChars} characters`);
  }

  const system = request.system;
  if (system !== undefined && typeof system !== "string") fail("system must be a string");
  if (typeof system === "string" && system.length > COMPLETION_LIMITS.maxSystemChars) {
    fail(`system exceeds ${COMPLETION_LIMITS.maxSystemChars} characters`);
  }

  const model = request.model;
  if (model !== undefined) {
    if (!model || typeof model.provider !== "string" || typeof model.id !== "string") {
      fail("model must be { provider, id }");
    }
    if (!model.provider || !model.id) fail("model.provider and model.id must not be empty");
  }

  const requested = Number.isFinite(request.maxTokens)
    ? Math.trunc(request.maxTokens as number)
    : COMPLETION_LIMITS.defaultMaxTokens;
  const maxTokens = Math.min(Math.max(requested, 1), COMPLETION_LIMITS.maxMaxTokens);

  let temperature: number | undefined;
  if (request.temperature !== undefined) {
    if (!Number.isFinite(request.temperature)) fail("temperature must be a number");
    temperature = Math.min(Math.max(request.temperature as number, 0), 2);
  }

  return {
    ...(model ? { model: { provider: model.provider, id: model.id } } : {}),
    ...(typeof system === "string" && system.trim() ? { system } : {}),
    messages: normalized,
    maxTokens,
    ...(temperature === undefined ? {} : { temperature }),
  };
}

/** Joins the text blocks of one assistant message; thinking and tools are dropped. */
export function completionText(message: Pick<AssistantMessage, "content">): string {
  return message.content
    .filter((block): block is { type: "text"; text: string } => block.type === "text")
    .map((block) => block.text)
    .join("")
    .trim();
}

export function completionResult(
  message: AssistantMessage,
  model: { provider: string; id: string },
): PluginCompletionResult {
  if (message.stopReason === "error") {
    throw new Error("provider returned an error");
  }
  if (message.stopReason === "aborted") {
    throw new Error("completion aborted");
  }
  return {
    text: completionText(message),
    model: { provider: message.provider ?? model.provider, id: message.model ?? model.id },
    usage: { input: message.usage?.input ?? 0, output: message.usage?.output ?? 0 },
    stopReason: message.stopReason,
    truncated: message.stopReason === "length",
  };
}
/**
 * Turns the plugin's plain text history into Pi messages.
 *
 * An assistant entry has to look like a real assistant message, because Pi's
 * message type carries the model that produced it. The completion is not part
 * of the session, so the provenance is the model handling this request and the
 * usage counters stay zero.
 */
export function toPiMessages(
  messages: PluginCompletionMessage[],
  model: Pick<Model<Api>, "api" | "provider" | "id">,
): Message[] {
  const zero = {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
  return messages.map((message) =>
    message.role === "user"
      ? { role: "user" as const, content: message.content, timestamp: 0 }
      : {
          role: "assistant" as const,
          content: [{ type: "text" as const, text: message.content }],
          api: model.api,
          provider: model.provider,
          model: model.id,
          usage: zero,
          stopReason: "stop" as const,
          timestamp: 0,
        },
  );
}
