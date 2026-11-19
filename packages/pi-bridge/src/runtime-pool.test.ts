import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  acquireModelRuntime,
  releaseModelRuntime,
  resetModelRuntimesForTest,
} from "./runtime-pool";

const profile = () => mkdtempSync(join(tmpdir(), "pi-runtime-pool-"));

describe("model runtime pool", () => {
  beforeEach(() => resetModelRuntimesForTest());

  it("shares one runtime per profile while an engine holds it", async () => {
    const dir = profile();
    const first = await acquireModelRuntime(dir);
    const second = await acquireModelRuntime(dir);
    expect(second.runtime).toBe(first.runtime);
    expect(first.users).toBe(2);

    releaseModelRuntime(first);
    const third = await acquireModelRuntime(dir);
    expect(third.runtime).toBe(first.runtime);

    releaseModelRuntime(second);
    releaseModelRuntime(third);
  });

  it("creates a fresh runtime after the last lease is released", async () => {
    const dir = profile();
    const first = await acquireModelRuntime(dir);
    releaseModelRuntime(first);

    const second = await acquireModelRuntime(dir);
    expect(second.runtime).not.toBe(first.runtime);
    releaseModelRuntime(second);
  });

  it("keeps separate profiles apart even when both use built-in models", async () => {
    const first = await acquireModelRuntime(profile());
    const second = await acquireModelRuntime(profile());
    expect(second.runtime).not.toBe(first.runtime);
    releaseModelRuntime(first);
    releaseModelRuntime(second);
  });

  it("tracks providers on the lease shared by every engine", async () => {
    const dir = profile();
    const first = await acquireModelRuntime(dir);
    const second = await acquireModelRuntime(dir);
    first.providers.add("focus-lab");
    expect(second.providers.has("focus-lab")).toBe(true);
    releaseModelRuntime(first);
    releaseModelRuntime(second);
  });
});
