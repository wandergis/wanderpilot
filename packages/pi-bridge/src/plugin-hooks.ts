import type { ContextEvent } from "@earendil-works/pi-coding-agent";
import type {
  PluginBeforeCompactHookResult,
  PluginCompactHookEvent,
  PluginContextHookEvent,
  PluginContextHookMessage,
  PluginContextHookResult,
  PluginHookName,
  PluginProviderHeadersHookEvent,
  PluginProviderRequestHookEvent,
} from "@pi-workbench/plugin-api";
import type { PluginHookContribution } from "@pi-workbench/plugin-host";

const MAX_INJECTED_MESSAGES = 8;
const MAX_INJECTED_TEXT = 8000;

export const hooksNamed = (
  hooks: readonly PluginHookContribution[],
  name: PluginHookName,
): PluginHookContribution[] => hooks.filter((hook) => hook.name === name);

export const hasHook = (
  hooks: readonly PluginHookContribution[],
  name: PluginHookName,
): boolean => hooks.some((hook) => hook.name === name);

const blockText = (block: unknown): string => {
  if (!block || typeof block !== "object") return "";
  const item = block as { type?: string; text?: string };
  return item.type === "text" ? (item.text ?? "") : "";
};

const contentText = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map(blockText)
    .filter(Boolean)
    .join("\n");
};

/**
 * Conversation summary handed to plugins. System prompts, provider metadata
 * and tool-call plumbing stay inside Pi; plugins only need roles and text.
 */
export function summarizeContextMessages(
  messages: ContextEvent["messages"],
): PluginContextHookMessage[] {
  return messages.map((message) => {
    const rawRole = (message as { role?: string }).role;
    const role =
      rawRole === "toolResult"
        ? "tool"
        : rawRole === "assistant"
          ? "assistant"
          : rawRole === "system"
            ? "system"
            : "user";
    return { role, text: contentText((message as { content?: unknown }).content) };
  });
}

/**
 * Collects user messages plugins want appended for this request only. Results
 * are trimmed, capped and never persisted, so a plugin cannot flood the model.
 */
export async function collectContextInjections(
  hooks: readonly PluginHookContribution[],
  event: PluginContextHookEvent,
): Promise<Array<{ role: "user"; text: string }>> {
  const injected: Array<{ role: "user"; text: string }> = [];
  for (const hook of hooksNamed(hooks, "context")) {
    const result = (await hook.run(event)) as PluginContextHookResult | null | undefined;
    if (!result || !Array.isArray(result.append)) continue;
    for (const item of result.append) {
      if (item?.role !== "user" || typeof item.text !== "string") continue;
      const text = item.text.trim();
      if (!text) continue;
      injected.push({ role: "user", text: text.slice(0, MAX_INJECTED_TEXT) });
      if (injected.length >= MAX_INJECTED_MESSAGES) return injected;
    }
  }
  return injected;
}

/** Chains provider payload rewrites; the last non-empty result wins. */
export async function rewriteProviderPayload(
  hooks: readonly PluginHookContribution[],
  event: PluginProviderRequestHookEvent,
): Promise<unknown> {
  let payload = event.payload;
  for (const hook of hooksNamed(hooks, "beforeProviderRequest")) {
    const next = await hook.run({ ...event, payload });
    if (next !== undefined && next !== null) payload = next;
  }
  return payload;
}

/**
 * Merges header patches. `null` deletes a header, matching Pi's own contract;
 * plugins see the merged result so later handlers can override earlier ones.
 */
export async function collectProviderHeaders(
  hooks: readonly PluginHookContribution[],
  headers: Record<string, string | null>,
): Promise<Record<string, string | null>> {
  let merged = { ...headers };
  for (const hook of hooksNamed(hooks, "beforeProviderHeaders")) {
    const patch = (await hook.run({
      headers: { ...merged },
    } satisfies PluginProviderHeadersHookEvent)) as Record<string, string | null> | null | undefined;
    if (!patch || typeof patch !== "object") continue;
    const next = { ...merged };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || typeof value === "string") next[key] = value;
    }
    merged = next;
  }
  return merged;
}

/** Any handler may cancel; the last non-empty custom instruction wins. */
export async function runBeforeCompactHooks(
  hooks: readonly PluginHookContribution[],
  event: PluginCompactHookEvent,
): Promise<PluginBeforeCompactHookResult | undefined> {
  let cancel = false;
  let customInstructions: string | undefined;
  for (const hook of hooksNamed(hooks, "sessionBeforeCompact")) {
    const result = (await hook.run(event)) as PluginBeforeCompactHookResult | null | undefined;
    if (!result) continue;
    if (result.cancel) cancel = true;
    if (typeof result.customInstructions === "string" && result.customInstructions.trim()) {
      customInstructions = result.customInstructions;
    }
  }
  if (!cancel && !customInstructions) return undefined;
  return { cancel: cancel || undefined, customInstructions };
}

/** Fire-and-forget observers; results are ignored by design. */
export async function runHookObservers(
  hooks: readonly PluginHookContribution[],
  name: PluginHookName,
  event: unknown,
): Promise<void> {
  for (const hook of hooksNamed(hooks, name)) {
    await hook.run(event);
  }
}
