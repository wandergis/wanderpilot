import { describe, expect, it } from "vitest";
import {
  COMPLETION_LIMITS,
  CompletionBudget,
  completionResult,
  completionText,
  normalizeCompletionRequest,
  toPiMessages,
} from "./plugin-completion";
import type { AssistantMessage, Model } from "@earendil-works/pi-ai";

const model = { api: "openai-completions", provider: "magpie", id: "glm-5" } as Model<"openai-completions">;

const message = (overrides: Partial<AssistantMessage> = {}): AssistantMessage =>
  ({
    role: "assistant",
    content: [{ type: "text", text: "hello" }],
    api: "openai-completions",
    provider: "magpie",
    model: "glm-5",
    usage: {
      input: 12,
      output: 3,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 15,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: 0,
    ...overrides,
  }) as AssistantMessage;

describe("normalizeCompletionRequest", () => {
  it("keeps a minimal request and applies the default budget", () => {
    const normalized = normalizeCompletionRequest({
      messages: [{ role: "user", content: "hi" }],
    });
    expect(normalized.messages).toHaveLength(1);
    expect(normalized.maxTokens).toBe(COMPLETION_LIMITS.defaultMaxTokens);
    expect(normalized.system).toBeUndefined();
    expect(normalized.model).toBeUndefined();
  });

  it("clamps the token budget and temperature instead of trusting them", () => {
    const normalized = normalizeCompletionRequest({
      messages: [{ role: "user", content: "hi" }],
      maxTokens: 999_999,
      temperature: 9,
    });
    expect(normalized.maxTokens).toBe(COMPLETION_LIMITS.maxMaxTokens);
    expect(normalized.temperature).toBe(2);
    expect(
      normalizeCompletionRequest({ messages: [{ role: "user", content: "hi" }], maxTokens: 0 })
        .maxTokens,
    ).toBe(1);
  });

  it("drops a blank system prompt but keeps a real one", () => {
    expect(
      normalizeCompletionRequest({ messages: [{ role: "user", content: "hi" }], system: "   " })
        .system,
    ).toBeUndefined();
    expect(
      normalizeCompletionRequest({ messages: [{ role: "user", content: "hi" }], system: "be brief" })
        .system,
    ).toBe("be brief");
  });

  it("rejects shapes that would let a plugin smuggle a turn in", () => {
    expect(() => normalizeCompletionRequest({ messages: [] })).toThrow(/must not be empty/);
    expect(() =>
      normalizeCompletionRequest({
        messages: Array.from({ length: COMPLETION_LIMITS.maxMessages + 1 }, () => ({
          role: "user" as const,
          content: "x",
        })),
      }),
    ).toThrow(/at most/);
    expect(() =>
      normalizeCompletionRequest({ messages: [{ role: "tool" as never, content: "x" }] }),
    ).toThrow(/role/);
    expect(() =>
      normalizeCompletionRequest({
        messages: [{ role: "user", content: "x".repeat(COMPLETION_LIMITS.maxMessageChars + 1) }],
      }),
    ).toThrow(/exceeds/);
    expect(() =>
      normalizeCompletionRequest({
        messages: [{ role: "user", content: "" }],
      }),
    ).toThrow(/must not be empty/);
    expect(() =>
      normalizeCompletionRequest({
        messages: [{ role: "user", content: "x" }],
        model: { provider: "", id: "" },
      }),
    ).toThrow(/must not be empty/);
  });

  it("caps the whole conversation, not just one message", () => {
    const chunk = "x".repeat(COMPLETION_LIMITS.maxMessageChars);
    expect(() =>
      normalizeCompletionRequest({
        messages: Array.from({ length: 4 }, () => ({ role: "user" as const, content: chunk })),
      }),
    ).toThrow(/conversation exceeds/);
  });
});

describe("CompletionBudget", () => {
  it("allows the configured calls per window and then refuses", () => {
    let now = 0;
    const budget = new CompletionBudget(2, 1000, () => now);
    budget.take("a");
    now = 10;
    budget.take("a");
    expect(() => budget.take("a")).toThrow(/budget exhausted/);
    // Another plugin keeps its own allowance.
    expect(() => budget.take("b")).not.toThrow();
    // The window rolls over.
    now = 1500;
    expect(() => budget.take("a")).not.toThrow();
  });
});

describe("completion results", () => {
  it("keeps only text blocks", () => {
    const text = completionText({
      content: [
        { type: "thinking", thinking: "hmm" },
        { type: "text", text: "a" },
        { type: "text", text: "b" },
      ],
    } as unknown as AssistantMessage);
    expect(text).toBe("ab");
  });

  it("reports the model, usage and truncation", () => {
    expect(completionResult(message(), model)).toEqual({
      text: "hello",
      model: { provider: "magpie", id: "glm-5" },
      usage: { input: 12, output: 3 },
      stopReason: "stop",
      truncated: false,
    });
    expect(completionResult(message({ stopReason: "length" }), model).truncated).toBe(true);
  });

  it("turns provider failures into errors", () => {
    expect(() => completionResult(message({ stopReason: "error" }), model)).toThrow(/error/);
    expect(() => completionResult(message({ stopReason: "aborted" }), model)).toThrow(/aborted/);
  });

  it("replays plugin history as Pi messages", () => {
    const messages = toPiMessages(
      [
        { role: "user", content: "hi" },
        { role: "assistant", content: "hello" },
      ],
      model,
    );
    expect(messages[0]).toEqual({ role: "user", content: "hi", timestamp: 0 });
    expect(messages[1]).toMatchObject({
      role: "assistant",
      content: [{ type: "text", text: "hello" }],
      provider: "magpie",
      model: "glm-5",
      stopReason: "stop",
    });
  });
});