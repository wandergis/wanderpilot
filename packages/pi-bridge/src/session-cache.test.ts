import { appendFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  invalidateSessionListCache,
  listSessionsCached,
  resetSessionListCacheForTest,
} from "./session-cache";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "wander-session-cache-"));
  resetSessionListCacheForTest();
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("listSessionsCached", () => {
  it("reuses parsed summaries while the directory fingerprint is unchanged", async () => {
    await writeFile(join(dir, "a.jsonl"), "{}\n");
    const loader = vi.fn(async () => []);
    await listSessionsCached("/project", dir, loader);
    await listSessionsCached("/project", dir, loader);
    await listSessionsCached("/project", dir, loader);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("reloads after a session file is appended to", async () => {
    const file = join(dir, "a.jsonl");
    await writeFile(file, "{}\n");
    const loader = vi.fn(async () => []);
    await listSessionsCached("/project", dir, loader);
    await appendFile(file, "{}\n");
    await listSessionsCached("/project", dir, loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("keeps workspaces separate and shares concurrent requests", async () => {
    await writeFile(join(dir, "a.jsonl"), "{}\n");
    const loader = vi.fn(
      async () => new Promise<never[]>((done) => setTimeout(() => done([]), 10)),
    );
    await Promise.all([
      listSessionsCached("/a", dir, loader),
      listSessionsCached("/a", dir, loader),
    ]);
    await listSessionsCached("/b", dir, loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("invalidates explicitly", async () => {
    await writeFile(join(dir, "a.jsonl"), "{}\n");
    const loader = vi.fn(async () => []);
    await listSessionsCached("/project", dir, loader);
    invalidateSessionListCache(dir);
    await listSessionsCached("/project", dir, loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
