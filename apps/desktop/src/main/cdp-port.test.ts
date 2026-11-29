import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  cdpPortFile,
  DEFAULT_CDP_PORT,
  isPortFree,
  pickCdpPort,
  recordCdpPort,
} from "./cdp-port";

/**
 * The search is what keeps a second instance debuggable, and `isPortFree` is the
 * one part that has to talk to the OS — so it gets a real socket instead of a mock.
 */

const quiet = (port: number) => Promise.resolve(port !== DEFAULT_CDP_PORT);

describe("pickCdpPort", () => {
  it("keeps the preferred port when it is free", async () => {
    expect(await pickCdpPort(DEFAULT_CDP_PORT, () => Promise.resolve(true))).toBe(
      DEFAULT_CDP_PORT,
    );
  });

  it("steps up past a taken port", async () => {
    // The second-instance case.
    expect(await pickCdpPort(DEFAULT_CDP_PORT, quiet)).toBe(DEFAULT_CDP_PORT + 1);
  });

  it("walks past a run of taken ports", async () => {
    // The predicate answers "is it free", so a taken range is `false`.
    const free = (port: number) => Promise.resolve(port < 9333 || port > 9336);
    expect(await pickCdpPort(DEFAULT_CDP_PORT, free)).toBe(9337);
  });

  it("honours a non-default preference and searches up from it", async () => {
    expect(await pickCdpPort(9400, () => Promise.resolve(true))).toBe(9400);
    expect(await pickCdpPort(9400, (port) => Promise.resolve(port !== 9400))).toBe(9401);
  });

  it("returns the preferred port when the whole range is taken", async () => {
    // Chromium then fails to bind and the app runs without CDP — the same
    // outcome as before, and better than claiming a port something else owns.
    expect(await pickCdpPort(DEFAULT_CDP_PORT, () => Promise.resolve(false))).toBe(
      DEFAULT_CDP_PORT,
    );
  });

  it("does not search past ten ports", async () => {
    const seen: number[] = [];
    await pickCdpPort(DEFAULT_CDP_PORT, (port) => {
      seen.push(port);
      return Promise.resolve(false);
    });
    expect(seen).toHaveLength(11);
    expect(seen.at(-1)).toBe(DEFAULT_CDP_PORT + 10);
  });
});

describe("isPortFree", () => {
  let held: ReturnType<typeof createServer> | undefined;

  afterEach(() => {
    held?.close();
    held = undefined;
  });

  it("is false when something is listening", async () => {
    held = createServer();
    await new Promise<void>((resolve) => held!.listen(0, "127.0.0.1", () => resolve()));
    const port = (held.address() as { port: number }).port;
    expect(await isPortFree(port)).toBe(false);
  });

  it("is true after that listener closes", async () => {
    held = createServer();
    await new Promise<void>((resolve) => held!.listen(0, "127.0.0.1", () => resolve()));
    const port = (held.address() as { port: number }).port;
    await new Promise<void>((resolve) => held!.close(() => resolve()));
    held = undefined;
    expect(await isPortFree(port)).toBe(true);
  });


it("does not leave its own probe socket bound", async () => {
    // A probe that forgets to close makes every later probe of the same port say
    // "busy", which would make the app drift upward one port per launch.
    const port = DEFAULT_CDP_PORT + 90;
    expect(await isPortFree(port)).toBe(true);
    expect(await isPortFree(port)).toBe(true);
  });
});

describe("recorded port", () => {
  let dir: string | undefined;

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it("writes the port where the tools look for it", () => {
    dir = mkdtempSync(join(tmpdir(), "cdp-port-"));
    recordCdpPort(dir, 9334);
    expect(readFileSync(cdpPortFile(dir), "utf8").trim()).toBe("9334");
  });

  it("does not throw when the directory cannot be written", () => {
    // An unwritable data directory must not stop the app from starting.
    expect(() => recordCdpPort("/definitely/not/writable", 9333)).not.toThrow();
  });
});
