import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Diagnostics } from "./diagnostics";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "wp-diag-"));
});

afterEach(async () => {
  // Writes are queued; removing the directory first would race the chain and
  // fail with ENOTEMPTY.
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
});

describe("recording", () => {
  it("keeps entries newest last", async () => {
    const diag = new Diagnostics({ dir });
    diag.record({ message: "first" });
    diag.record({ message: "second" });
    expect(diag.entries().map((e) => e.message)).toEqual(["first", "second"]);
  });

  it("defaults to error level and unknown source", async () => {
    const diag = new Diagnostics({ dir });
    const entry = diag.record({ message: "boom" });
    expect(entry.level).toBe("error");
    expect(entry.source).toBe("unknown");
  });

  it("keeps the stack from an Error", async () => {
    const diag = new Diagnostics({ dir });
    const entry = diag.recordError(new TypeError("bad length"), { source: "renderer" });
    expect(entry.source).toBe("renderer");
    expect(entry.message).toBe("bad length");
    expect(entry.detail).toContain("bad length");
  });

  it("accepts a non-Error thrown value", async () => {
    const diag = new Diagnostics({ dir });
    const entry = diag.recordError("just a string");
    expect(entry.message).toBe("just a string");
  });

  it("drops empty context keys", async () => {
    const diag = new Diagnostics({ dir });
    const entry = diag.record({
      message: "x",
      context: { plugin: "example.demo", session: undefined, empty: "" },
    });
    expect(entry.context).toEqual({ plugin: "example.demo" });
  });

  it("caps an enormous message instead of storing it whole", async () => {
    const diag = new Diagnostics({ dir });
    const entry = diag.record({ message: "x".repeat(100_000) });
    expect(entry.message.length).toBeLessThanOrEqual(4000);
  });

  it("ages out old entries but keeps the total", async () => {
    const diag = new Diagnostics({ dir });
    for (let i = 0; i < 520; i++) diag.record({ message: `e${i}` });
    expect(diag.entries()).toHaveLength(500);
    expect(diag.snapshot().total).toBe(520);
    // The oldest survivors should be the tail, not the head.
    expect(diag.entries()[0].message).toBe("e20");
  });
});

describe("persistence", () => {
  it("writes entries to disk", async () => {
    const diag = new Diagnostics({ dir });
    diag.record({ message: "persisted", source: "main" });
    // The write is queued; wait for the chain to drain.
    await vi.waitFor(async () => {
      const text = await readFile(diag.path, "utf8").catch(() => "");
      expect(text).toContain("persisted");
    });
  });

  it("keeps a stack attached to its line", async () => {
    const diag = new Diagnostics({ dir });
    diag.recordError(new Error("with stack"));
    await vi.waitFor(async () => {
      const text = await readFile(diag.path, "utf8");
      expect(text).toContain("with stack");
      expect(text).toMatch(/\n +at /);
    });
  });

  it("does not throw when the directory cannot be written", async () => {
    // A file where the directory should be: mkdir will fail.
    const blocked = join(dir, "blocked");
    await writeFile(blocked, "x", "utf8");
    const diag = new Diagnostics({ dir: join(blocked, "nested") });
    expect(() => diag.record({ message: "still fine" })).not.toThrow();
    // The in-memory ring survives even though the disk write could not.
    expect(diag.entries()[0].message).toBe("still fine");
  });

  it("rotates when the file grows past the limit", async () => {
    const diag = new Diagnostics({ dir });
    await writeFile(diag.path, "x".repeat(2 * 1024 * 1024 + 10), "utf8");
    diag.record({ message: "after rotation" });
    await vi.waitFor(async () => {
      const current = await readFile(diag.path, "utf8").catch(() => "");
      expect(current).toContain("after rotation");
      const rotated = await stat(`${diag.path}.1`).catch(() => undefined);
      expect(rotated?.size).toBeGreaterThan(0);
    });
  });

  it("clears both files", async () => {
    const diag = new Diagnostics({ dir });
    diag.record({ message: "will go" });
    await vi.waitFor(async () => {
      expect(await readFile(diag.path, "utf8").catch(() => "")).toContain("will go");
    });
    await diag.clear();
    expect(diag.entries()).toHaveLength(0);
    expect(await readFile(diag.path, "utf8").catch(() => "")).toBe("");
  });
});

describe("report", () => {
  it("leads with the version, so a pasted stack is identifiable", () => {
    const diag = new Diagnostics({ dir, version: "0.3.1" });
    diag.record({ message: "boom" });
    const report = diag.buildReport();
    expect(report).toContain("version: 0.3.1");
    expect(report).toContain("platform:");
    expect(report).toContain("boom");
  });

  it("says so when there is nothing to report", () => {
    const diag = new Diagnostics({ dir });
    expect(diag.buildReport()).toContain("(no entries)");
  });

  it("includes caller-supplied context", () => {
    const diag = new Diagnostics({ dir });
    const report = diag.buildReport({ workspace: "/tmp/x", model: "qwen3" });
    expect(report).toContain("workspace: /tmp/x");
    expect(report).toContain("model: qwen3");
  });

  it("writes the report to a file", async () => {
    const diag = new Diagnostics({ dir, version: "9.9.9" });
    diag.record({ message: "boom" });
    const path = await diag.writeReport({ workspace: "/w" });
    const text = await readFile(path, "utf8");
    expect(text).toContain("version: 9.9.9");
    expect(text).toContain("/w");
  });
});

describe("subscribe", () => {
  it("notifies on record and clear", async () => {
    const diag = new Diagnostics({ dir });
    const seen: number[] = [];
    const off = diag.subscribe((snap) => seen.push(snap.entries.length));
    diag.record({ message: "a" });
    await diag.clear();
    off();
    diag.record({ message: "b" });
    await diag.flush();
    expect(seen).toEqual([1, 0]);
  });

  it("survives a throwing subscriber", async () => {
    const diag = new Diagnostics({ dir });
    diag.subscribe(() => {
      throw new Error("subscriber blew up");
    });
    expect(() => diag.record({ message: "x" })).not.toThrow();
  });
});

describe("privacy", () => {
  it("has no upload path", async () => {
    // Guards the product promise: diagnostics must never gain a network call.
    // Matching the prose would trip on the comments that explain *why* there is
    // none, so this looks for actual request APIs and URL literals.
    const source = await readFile(join(__dirname, "diagnostics.ts"), "utf8");
    const code = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/\bfetch\s*\(|net\.request|https?\.request|axios\./);
    expect(code).not.toMatch(/["'`]https?:\/\//);
  });
});