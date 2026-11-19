import { describe, expect, it, vi } from "vitest";
// @ts-expect-error plugin main ships as plain ESM, outside the workspace tsconfig
import { activate } from "./main.mjs";

describe("sessions commands", () => {
  it("returns to the conversation after creating a session", async () => {
    const handlers = new Map<string, () => Promise<unknown>>();
    const create = vi.fn(async () => "session-1");

    activate({
      commands: {
        handle: (id: string, handler: () => Promise<unknown>) => handlers.set(id, handler),
      },
      services: { sessions: { create } },
      ui: { emit: vi.fn() },
    });

    const handler = handlers.get("session.new");
    expect(handler).toBeDefined();
    await expect(handler?.()).resolves.toEqual({
      toast: "New session started",
      refresh: true,
      closeOverlay: true,
    });
    expect(create).toHaveBeenCalledTimes(1);
  });
});
