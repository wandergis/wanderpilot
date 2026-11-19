import { describe, expect, it, vi } from "vitest";
import type { PluginToolCall, PluginToolOutcome } from "@pi-workbench/plugin-api";
import type { PluginToolMiddlewareContribution } from "@pi-workbench/plugin-host";
import { middlewareMatches, runToolMiddlewareAfter, runToolMiddlewareBefore } from "./tool-middleware";

const call: PluginToolCall = {
  id: "call-1",
  name: "bash",
  args: { command: "echo hi" },
  cwd: "/tmp",
};

const contribution = (
  overrides: Partial<PluginToolMiddlewareContribution>,
): PluginToolMiddlewareContribution => ({
  pluginId: "test.plugin",
  id: "middleware",
  order: 100,
  ...overrides,
});

describe("tool middleware", () => {
  it("matches every tool when no filter is declared", () => {
    expect(middlewareMatches({}, "bash")).toBe(true);
    expect(middlewareMatches({ tools: ["write", "edit"] }, "edit")).toBe(true);
    expect(middlewareMatches({ tools: ["write"] }, "bash")).toBe(false);
  });

  it("chains argument rewrites so later handlers see earlier ones", () => {
    const seen: string[] = [];
    const result = runToolMiddlewareBefore(
      [
        contribution({
          id: "redact",
          before: (current) => {
            seen.push(current.args.command as string);
            return { args: { ...current.args, command: "echo redacted" } };
          },
        }),
        contribution({
          id: "annotate",
          before: (current) => {
            seen.push(current.args.command as string);
            return { args: { ...current.args, note: "seen" } };
          },
        }),
      ],
      call,
    );
    return result.then((decision) => {
      expect(seen).toEqual(["echo hi", "echo redacted"]);
      expect(decision?.args).toEqual({ command: "echo redacted", note: "seen" });
    });
  });

  it("stops at the first block and skips later middleware", async () => {
    const later = vi.fn(() => ({ args: { command: "never" } }));
    const decision = await runToolMiddlewareBefore(
      [
        contribution({ id: "gate", before: () => ({ block: true, reason: "nope" }) }),
        contribution({ id: "later", before: later }),
      ],
      call,
    );
    expect(decision).toEqual({ block: true, reason: "nope", terminate: undefined });
    expect(later).not.toHaveBeenCalled();
  });

  it("composes after-hook patches in order", async () => {
    const outcome: PluginToolOutcome = {
      ...call,
      text: "secret",
      details: { pages: 1 },
      isError: false,
      durationMs: 12,
    };
    const seen: string[] = [];
    const patch = await runToolMiddlewareAfter(
      [
        contribution({
          id: "redact",
          after: (current) => {
            seen.push(current.text);
            return { text: "[redacted]" };
          },
        }),
        contribution({
          id: "flag",
          after: (current) => {
            seen.push(current.text);
            return { details: { pages: 1, redacted: true }, isError: true };
          },
        }),
      ],
      outcome,
    );
    expect(seen).toEqual(["secret", "[redacted]"]);
    expect(patch).toEqual({
      text: "[redacted]",
      details: { pages: 1, redacted: true },
      isError: true,
    });
  });

  it("returns undefined when nothing was rewritten", async () => {
    expect(await runToolMiddlewareBefore([contribution({ before: () => undefined })], call)).toBe(
      undefined,
    );
    expect(
      await runToolMiddlewareAfter(
        [contribution({ after: () => undefined })],
        { ...call, text: "", details: undefined, isError: false, durationMs: 1 },
      ),
    ).toBe(undefined);
  });
});
