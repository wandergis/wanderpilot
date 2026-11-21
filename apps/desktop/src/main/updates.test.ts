import { describe, expect, it, vi } from "vitest";
import { checkForUpdate, isNewer, normalizeVersion, parseRelease } from "./updates";

describe("normalizeVersion", () => {
  it("strips a leading v", () => {
    expect(normalizeVersion("v1.2.3")).toBe("1.2.3");
    expect(normalizeVersion("V1.2.3")).toBe("1.2.3");
  });

  it("leaves a bare version alone", () => {
    expect(normalizeVersion(" 0.1.0 ")).toBe("0.1.0");
  });
});

describe("isNewer", () => {
  it("compares segment by segment, not as strings", () => {
    // The whole reason this is not `candidate > current` on strings: "0.10.0"
    // sorts before "0.9.0" lexically.
    expect(isNewer("0.10.0", "0.9.0")).toBe(true);
    expect(isNewer("0.9.0", "0.10.0")).toBe(false);
  });

  it("treats the same version as not newer", () => {
    expect(isNewer("1.2.3", "1.2.3")).toBe(false);
    expect(isNewer("v1.2.3", "1.2.3")).toBe(false);
  });

  it("does not offer a downgrade", () => {
    expect(isNewer("0.9.0", "1.0.0")).toBe(false);
  });

  it("ignores a pre-release suffix when comparing", () => {
    expect(isNewer("1.2.0-beta.2", "1.1.0")).toBe(true);
  });

  it("counts missing segments as zero", () => {
    expect(isNewer("1.2", "1.2.0")).toBe(false);
    expect(isNewer("1.2.1", "1.2")).toBe(true);
  });
});

describe("parseRelease", () => {
  it("reads a GitHub release payload", () => {
    const parsed = parseRelease({
      tag_name: "v0.2.0",
      name: "0.2.0 — plugins",
      html_url: "https://github.com/o/r/releases/tag/v0.2.0",
      body: "notes",
      published_at: "2026-11-01T00:00:00Z",
    });
    expect(parsed).toEqual({
      version: "0.2.0",
      url: "https://github.com/o/r/releases/tag/v0.2.0",
      name: "0.2.0 — plugins",
      notes: "notes",
      publishedAt: "2026-11-01T00:00:00Z",
    });
  });

  it("falls back to the name when there is no tag", () => {
    expect(parseRelease({ name: "v1.0.0" })?.version).toBe("1.0.0");
  });

  it("rejects a payload with no usable version", () => {
    expect(parseRelease({})).toBeUndefined();
    expect(parseRelease({ tag_name: "nightly" })).toBeUndefined();
    expect(parseRelease(null)).toBeUndefined();
    expect(parseRelease("nope")).toBeUndefined();
  });
});

describe("checkForUpdate", () => {
  const release = (version: string) =>
    new Response(JSON.stringify({ tag_name: `v${version}`, html_url: "https://x/y" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  it("reports an update when the feed is newer", async () => {
    const fetch = vi.fn(async () => release("0.2.0"));
    const status = await checkForUpdate({ current: "0.1.0", fetch });
    expect(status.available).toBe(true);
    expect(status.latest?.version).toBe("0.2.0");
    expect(status.error).toBeUndefined();
  });

  it("stays quiet when the running build is current", async () => {
    const fetch = vi.fn(async () => release("0.1.0"));
    const status = await checkForUpdate({ current: "0.1.0", fetch });
    expect(status.available).toBe(false);
  });

  it("reports 404 as its own reason, separate from other HTTP failures", async () => {
    // A private repository answers 404 to anonymous callers exactly like a
    // repository with no releases does. Both mean "you cannot be told about an
    // update", and neither is a network problem.
    const notFound = await checkForUpdate({
      current: "0.1.0",
      fetch: vi.fn(async () => new Response("", { status: 404 })),
    });
    expect(notFound.available).toBe(false);
    expect(notFound.error).toBe("notfound");

    const serverError = await checkForUpdate({
      current: "0.1.0",
      fetch: vi.fn(async () => new Response("", { status: 500 })),
    });
    expect(serverError.error).toBe("http");
  });

  it("survives an offline machine", async () => {
    const fetch = vi.fn(async () => {
      throw new Error("ENOTFOUND");
    });
    const status = await checkForUpdate({ current: "0.1.0", fetch });
    expect(status.available).toBe(false);
    expect(status.error).toBe("network");
  });

  it("reports a malformed payload instead of throwing", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ hello: 1 }), { status: 200 }));
    const status = await checkForUpdate({ current: "0.1.0", fetch });
    expect(status.available).toBe(false);
    expect(status.error).toBe("parse");
  });

  it("gives up rather than hanging on a slow host", async () => {
    const fetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    ) as unknown as typeof globalThis.fetch;
    const status = await checkForUpdate({ current: "0.1.0", fetch, timeoutMs: 25 });
    expect(status.error).toBe("network");
  });
});