import { mkdtemp, mkdir, rm, writeFile, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error plugin modules ship as plain ESM, outside the workspace tsconfig
import { listSessionFiles, scanSessionFile, scanSessions } from "./usage-scan.mjs";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "usage-scan-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Builds a session file the way Pi writes one. */
const line = (entry: Record<string, unknown>) => JSON.stringify(entry) + "\n";

function sessionBody(
  over: {
    usage?: Record<string, unknown>;
    cwd?: string;
    model?: string;
    userText?: string;
    /** Session names in write order; Pi appends one per rename. */
    names?: string[];
  } = {},
) {
  return (
    line({ type: "session", id: "s1", timestamp: "2026-11-21T10:00:00.000Z", cwd: over.cwd ?? "/work/app" }) +
    (over.names ?? []).map((name) => line({ type: "session_info", name })).join("") +
    line({ type: "model_change", provider: "magpie", modelId: over.model ?? "deepseek-flash" }) +
    line({
      type: "message",
      id: "u1",
      timestamp: "2026-11-21T10:00:02.000Z",
      message: {
        role: "user",
        content: [{ type: "text", text: over.userText ?? "Refactor the auth middleware to use the new token" }],
      },
    }) +
    line({
      type: "message",
      id: "m1",
      timestamp: "2026-11-21T10:00:05.000Z",
      message: {
        role: "assistant",
        usage: over.usage ?? { input: 1000, output: 50, cacheRead: 900, cacheWrite: 0, cost: { total: 0.002 } },
      },
    })
  );
}

describe("scanSessionFile", () => {
  it("reads usage, provider and model from a session", async () => {
    const file = join(dir, "a.jsonl");
    await writeFile(file, sessionBody());
    const samples = await scanSessionFile(file);
    expect(samples).toHaveLength(1);
    expect(samples[0]).toMatchObject({
      input: 1000,
      output: 50,
      cacheRead: 900,
      provider: "magpie",
      model: "deepseek-flash",
      cwd: "/work/app",
    });
    // Timestamps become epoch millis, which the windows compare against.
    expect(samples[0].at).toBe(Date.parse("2026-11-21T10:00:05.000Z"));
  });

  it("ignores user messages and assistant messages without usage", async () => {
    const file = join(dir, "b.jsonl");
    await writeFile(
      file,
      line({ type: "message", timestamp: "2026-11-21T10:00:00.000Z", message: { role: "user" } }) +
      line({ type: "message", timestamp: "2026-11-21T10:00:01.000Z", message: { role: "assistant" } }),
    );
    expect(await scanSessionFile(file)).toEqual([]);
  });

  /**
   * A killed app leaves the last line half-written. Losing the whole file
   * because of one bad tail would silently drop that session's spending.
   */
  it("survives a truncated final line", async () => {
    const file = join(dir, "c.jsonl");
    await writeFile(file, sessionBody() + '{"type":"message","message":{"role":"assis');
    const samples = await scanSessionFile(file);
    expect(samples).toHaveLength(1);
  });

  it("survives a malformed line in the middle", async () => {
    const file = join(dir, "d.jsonl");
    await writeFile(file, sessionBody() + "not json\n" + sessionBody());
    expect(await scanSessionFile(file)).toHaveLength(2);
  });

  it("follows a mid-session model switch", async () => {
    const file = join(dir, "e.jsonl");
    await writeFile(
      file,
      sessionBody({ model: "first" }) +
      line({ type: "model_change", provider: "other", modelId: "second" }) +
      line({
        type: "message",
        timestamp: "2026-11-21T11:00:00.000Z",
        message: { role: "assistant", usage: { input: 10, output: 1 } },
      }),
    );
    const samples = await scanSessionFile(file);
    expect(samples.map((s: any) => s.model)).toEqual(["first", "second"]);
    expect(samples[1].provider).toBe("other");
  });

  it("handles a file with no trailing newline", async () => {
    const file = join(dir, "f.jsonl");
    await writeFile(file, sessionBody().trimEnd());
    expect(await scanSessionFile(file)).toHaveLength(1);
  });
});

describe("listSessionFiles", () => {
  it("finds sessions in nested date folders and ignores other files", async () => {
    await mkdir(join(dir, "2026-11"), { recursive: true });
    await writeFile(join(dir, "2026-11", "a.jsonl"), "");
    await writeFile(join(dir, "b.jsonl"), "");
    await writeFile(join(dir, "notes.txt"), "");
    const files = await listSessionFiles(dir);
    expect(files.map((f: string) => f.slice(dir.length + 1)).sort()).toEqual([
      join("2026-11", "a.jsonl"),
      "b.jsonl",
    ]);
  });

  it("returns nothing for a missing directory", async () => {
    expect(await listSessionFiles(join(dir, "nope"))).toEqual([]);
  });
});

describe("scanSessions index", () => {
  it("reuses the cache for unchanged files and re-reads changed ones", async () => {
    const file = join(dir, "a.jsonl");
    await writeFile(file, sessionBody());
    const indexPath = join(dir, "index.json");

    const first = await scanSessions({ sessionDir: dir, indexPath });
    expect(first).toMatchObject({ scanned: 1, reused: 0 });
    expect(first.samples).toHaveLength(1);

    const second = await scanSessions({ sessionDir: dir, indexPath });
    expect(second).toMatchObject({ scanned: 0, reused: 1 });
    expect(second.samples).toHaveLength(1);

    // Pi appends; the size change invalidates just this file.
    await appendFile(
      file,
      line({
        type: "message",
        timestamp: "2026-11-21T12:00:00.000Z",
        message: { role: "assistant", usage: { input: 5, output: 1 } },
      }),
    );
    const third = await scanSessions({ sessionDir: dir, indexPath });
    expect(third).toMatchObject({ scanned: 1, reused: 0 });
    expect(third.samples).toHaveLength(2);
  });

  it("discards a cache written by an older shape", async () => {
    const file = join(dir, "a.jsonl");
    await writeFile(file, sessionBody());
    const indexPath = join(dir, "index.json");
    await writeFile(indexPath, JSON.stringify({ version: 999, files: { [file]: { stamp: "x", samples: [] } } }));
    const result = await scanSessions({ sessionDir: dir, indexPath });
    expect(result.samples).toHaveLength(1);
    expect(result.scanned).toBe(1);
  });

  it("survives an unreadable index", async () => {
    const file = join(dir, "a.jsonl");
    await writeFile(file, sessionBody());
    const indexPath = join(dir, "index.json");
    await writeFile(indexPath, "{ broken");
    const result = await scanSessions({ sessionDir: dir, indexPath });
    expect(result.samples).toHaveLength(1);
  });

  it("works without an index path", async () => {
    await writeFile(join(dir, "a.jsonl"), sessionBody());
    const result = await scanSessions({ sessionDir: dir });
    expect(result.samples).toHaveLength(1);
  });

  it("keeps the first user message as the session name", async () => {
    const file = join(dir, "a.jsonl");
    await writeFile(file, sessionBody({ userText: "Why does the diff panel scroll jump" }));
    const [sample] = await scanSessionFile(file);
    expect(sample.userText).toBe("Why does the diff panel scroll jump");
  });

  it("joins multi-part user text and collapses whitespace", async () => {
    const file = join(dir, "a.jsonl");
    await writeFile(
      file,
      line({ type: "session", id: "s1", timestamp: "2026-11-21T10:00:00.000Z", cwd: "/work/app" }) +
        line({
          type: "message",
          id: "u1",
          timestamp: "2026-11-21T10:00:02.000Z",
          message: {
            role: "user",
            content: [
              { type: "text", text: "first part" },
              { type: "image", data: "…" },
              { type: "text", text: "  second\n part " },
            ],
          },
        }) +
        line({
          type: "message",
          id: "m1",
          timestamp: "2026-11-21T10:00:05.000Z",
          message: { role: "assistant", usage: { input: 10, output: 5, cost: { total: 0.001 } } },
        }),
    );
    const [sample] = await scanSessionFile(file);
    expect(sample.userText).toBe("first part second part");
  });

  it("leaves userText unset when the first turn is not text", async () => {
    const file = join(dir, "a.jsonl");
    await writeFile(
      file,
      line({ type: "session", id: "s1", timestamp: "2026-11-21T10:00:00.000Z", cwd: "/work/app" }) +
        line({
          type: "message",
          id: "u1",
          timestamp: "2026-11-21T10:00:02.000Z",
          message: { role: "user", content: [{ type: "image", data: "…" }] },
        }) +
        line({
          type: "message",
          id: "m1",
          timestamp: "2026-11-21T10:00:05.000Z",
          message: { role: "assistant", usage: { input: 10, output: 5, cost: { total: 0.001 } } },
        }),
    );
    const [sample] = await scanSessionFile(file);
    expect(sample.userText).toBeUndefined();
  });

  it("prefers Pi's session name over the first message", async () => {
    const file = join(dir, "a.jsonl");
    await writeFile(
      file,
      sessionBody({ userText: "用一个词说明 typeof null 返回什么", names: ["typeof null 的返回值"] }),
    );
    const [sample] = await scanSessionFile(file);
    expect(sample.sessionName).toBe("typeof null 的返回值");
    // The first message is still carried, for the fallback and for search.
    expect(sample.userText).toContain("typeof null");
  });

  it("uses the last session_info, which is how a rename lands", async () => {
    const file = join(dir, "a.jsonl");
    await writeFile(file, sessionBody({ names: ["旧的标题", "新的标题"] }));
    const [sample] = await scanSessionFile(file);
    expect(sample.sessionName).toBe("新的标题");
  });

  it("ignores an empty session_info name", async () => {
    const file = join(dir, "a.jsonl");
    await writeFile(file, sessionBody({ names: ["   "] }));
    const [sample] = await scanSessionFile(file);
    expect(sample.sessionName).toBeUndefined();
  });

  it("reads a name that was appended after the turn it names", async () => {
    // This is the real ordering: Pi writes the session_info entry when the name is
    // set, which happens after the first turn has ended — so it comes after every
    // sample in the file. Stamping the name while samples were built always missed
    // it.
    const file = join(dir, "a.jsonl");
    await writeFile(file, sessionBody({ userText: "typeof null?" }) + line({ type: "session_info", name: "typeof null 的返回值" }));
    const [sample] = await scanSessionFile(file);
    expect(sample.sessionName).toBe("typeof null 的返回值");
  });

  it("aggregates across several session files", async () => {
    await writeFile(join(dir, "a.jsonl"), sessionBody());
    await writeFile(join(dir, "b.jsonl"), sessionBody());
    const result = await scanSessions({ sessionDir: dir });
    expect(result.samples).toHaveLength(2);
  });
});