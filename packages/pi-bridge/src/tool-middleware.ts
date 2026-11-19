import type {
  PluginToolAfterResult,
  PluginToolBeforeResult,
  PluginToolCall,
  PluginToolOutcome,
} from "@pi-workbench/plugin-api";
import type { PluginToolMiddlewareContribution } from "@pi-workbench/plugin-host";

export interface ToolBeforeOutcome {
  block?: boolean;
  reason?: string;
  terminate?: boolean;
  /** Present only when a middleware replaced the arguments. */
  args?: Record<string, unknown>;
}

export const middlewareMatches = (
  middleware: { tools?: string[] },
  toolName: string,
): boolean => !middleware.tools || middleware.tools.includes(toolName);

/**
 * Runs every `before` handler in order. A later handler sees the arguments a
 * previous one returned, so redaction and rewriting compose predictably.
 */
export async function runToolMiddlewareBefore(
  middleware: readonly PluginToolMiddlewareContribution[],
  call: PluginToolCall,
): Promise<ToolBeforeOutcome | undefined> {
  let args = call.args;
  let changed = false;
  for (const item of middleware) {
    if (!item.before || !middlewareMatches(item, call.name)) continue;
    const decision = ((await item.before({ ...call, args })) ?? undefined) as
      | PluginToolBeforeResult
      | undefined;
    if (!decision) continue;
    if (decision.block) {
      return {
        block: true,
        reason: decision.reason ?? `Blocked by ${item.pluginId}`,
        terminate: decision.terminate,
      };
    }
    if (decision.args && typeof decision.args === "object") {
      args = decision.args;
      changed = true;
    }
  }
  return changed ? { args } : undefined;
}

/**
 * Runs every `after` handler in order and merges their patches. Each handler
 * sees the outcome produced by the previous one.
 */
export async function runToolMiddlewareAfter(
  middleware: readonly PluginToolMiddlewareContribution[],
  outcome: PluginToolOutcome,
): Promise<PluginToolAfterResult | undefined> {
  let current = outcome;
  const patch: PluginToolAfterResult = {};
  let patched = false;
  for (const item of middleware) {
    if (!item.after || !middlewareMatches(item, outcome.name)) continue;
    const next = ((await item.after(current)) ?? undefined) as PluginToolAfterResult | undefined;
    if (!next) continue;
    if (next.text !== undefined) {
      patch.text = next.text;
      current = { ...current, text: next.text };
    }
    if (next.details !== undefined) {
      patch.details = next.details;
      current = { ...current, details: next.details };
    }
    if (next.isError !== undefined) {
      patch.isError = next.isError;
      current = { ...current, isError: next.isError };
    }
    patched = true;
  }
  return patched ? patch : undefined;
}
