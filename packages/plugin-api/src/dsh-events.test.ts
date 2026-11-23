import { describe, expect, it } from "vitest";
import { createDshEventsService } from "./dsh-client-runtime";

describe("ctx.on payloads", () => {
  it("hands theme handlers the shape they read, not the host's own value", () => {
    // The aquarium does: on("theme/change", (next) => next.active.colorScheme).
    // The host emits its own theme id string, so forwarding it verbatim threw
    // "Cannot read properties of undefined (reading 'colorScheme')".
    const seen: unknown[] = [];
    const service = createDshEventsService({
      subscribe: (_name, listener) => {
        listener("some-host-theme-id");
        return () => {};
      },
      payload: () => ({ active: { colorScheme: "dark" } }),
    }) as { on: (name: string, listener: (payload: unknown) => void) => () => void };

    service.on("theme/change", (payload) => seen.push(payload));
    expect(seen).toEqual([{ active: { colorScheme: "dark" } }]);
  });

  it("fills in the host payload for an event with no builder", () => {
    const seen: unknown[] = [];
    const service = createDshEventsService({
      subscribe: (_name, listener) => {
        listener({ anything: true });
        return () => {};
      },
    }) as { on: (name: string, listener: (payload: unknown) => void) => () => void };

    service.on("locale/change", (payload) => seen.push(payload));
    expect(seen).toEqual([{ anything: true }]);
  });

  it("never fires for an event outside the allowlist", () => {
    let called = false;
    const service = createDshEventsService({
      subscribe: () => {
        called = true;
        return () => {};
      },
    }) as { on: (name: string, listener: () => void) => () => void };

    service.on("session/delete", () => {});
    expect(called).toBe(false);
  });
});
