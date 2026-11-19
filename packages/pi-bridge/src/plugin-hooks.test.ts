import { describe, expect, it } from "vitest";
import type { PluginHookName } from "@pi-workbench/plugin-api";
import type { PluginHookContribution } from "@pi-workbench/plugin-host";
import {
  collectContextInjections,
  collectProviderHeaders,
  hasHook,
  rewriteProviderPayload,
  runBeforeCompactHooks,
  runHookObservers,
  summarizeContextMessages,
} from "./plugin-hooks";

const hook = (
  name: PluginHookName,
  run: (payload: unknown) => unknown,
  pluginId = "test.plugin",
): PluginHookContribution => ({
  pluginId,
  name,
  run: async (payload) => run(payload),
});

describe("plugin hooks", () => {
  it("summarizes roles and keeps only text blocks", () => {
    const messages = summarizeContextMessages([
      { role: "user", content: "hello", timestamp: 1 },
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "hidden" },
          { type: "text", text: "visible" },
          { type: "toolCall", id: "t1", name: "bash", input: {} },
        ],
        timestamp: 2,
      },
      { role: "system", content: "rules", timestamp: 3 },
      {
        role: "toolResult",
        toolCallId: "t1",
        toolName: "bash",
        content: [{ type: "text", text: "done" }],
        isError: false,
        timestamp: 4,
      },
    ] as never);
    expect(messages).toEqual([
      { role: "user", text: "hello" },
      { role: "assistant", text: "visible" },
      { role: "system", text: "rules" },
      { role: "tool", text: "done" },
    ]);
  });

  it("collects context injections, skipping empty and capped at eight", () => {
    const hooks = [
      hook("context", () => ({
        append: [
          { role: "user", text: "  " },
          { role: "user", text: "one" },
          { role: "assistant", text: "ignored" },
        ],
      })),
      hook("context", () => ({
        append: Array.from({ length: 10 }, (_, index) => ({
          role: "user",
          text: `extra-${index}`,
        })),
      })),
      hook("beforeProviderRequest", () => ({ should: "not run" })),
    ];
    return collectContextInjections(hooks, { messages: [] }).then((injected) => {
      expect(injected).toHaveLength(8);
      expect(injected[0]).toEqual({ role: "user", text: "one" });
      expect(injected[1]).toEqual({ role: "user", text: "extra-0" });
    });
  });

  it("chains provider payload rewrites and ignores empty results", async () => {
    const hooks = [
      hook("beforeProviderRequest", (payload) => ({
        ...(payload as { payload: Record<string, unknown> }).payload,
        temperature: 0.2,
      })),
      hook("beforeProviderRequest", () => undefined),
      hook("beforeProviderRequest", (payload) => ({
        ...(payload as { payload: Record<string, unknown> }).payload,
        max_tokens: 64,
      })),
    ];
    await expect(
      rewriteProviderPayload(hooks, { payload: { model: "m" } }),
    ).resolves.toEqual({ model: "m", temperature: 0.2, max_tokens: 64 });
  });

  it("merges headers in order and lets null delete a header", async () => {
    const hooks = [
      hook("beforeProviderHeaders", () => ({ "x-trace": "abc", authorization: null })),
      hook("beforeProviderHeaders", () => ({ "x-trace": "def" })),
    ];
    await expect(
      collectProviderHeaders(hooks, { authorization: "Bearer token", "x-base": "1" }),
    ).resolves.toEqual({ authorization: null, "x-base": "1", "x-trace": "def" });
  });

  it("cancels compaction when any handler asks and keeps the last instructions", async () => {
    const hooks = [
      hook("sessionBeforeCompact", () => ({ customInstructions: "keep decisions" })),
      hook("sessionBeforeCompact", () => ({ cancel: true })),
      hook("sessionBeforeCompact", () => ({ customInstructions: "keep files" })),
    ];
    await expect(
      runBeforeCompactHooks(hooks, { reason: "threshold", willRetry: false, tokensBefore: 10 }),
    ).resolves.toEqual({ cancel: true, customInstructions: "keep files" });
  });

  it("runs observers in registration order and reports hook presence", async () => {
    const seen: string[] = [];
    const hooks = [
      hook("sessionCompact", () => seen.push("first")),
      hook("sessionCompact", () => seen.push("second")),
    ];
    expect(hasHook(hooks, "sessionCompact")).toBe(true);
    expect(hasHook(hooks, "context")).toBe(false);
    await runHookObservers(hooks, "sessionCompact", { reason: "manual" });
    expect(seen).toEqual(["first", "second"]);
  });
});
