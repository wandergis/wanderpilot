import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { searchFiles, searchSessions } from "./search";

function line(value: unknown): string {
  return JSON.stringify(value);
}

async function makeDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "wander-search-"));
}

describe("searchSessions", () => {
  it("finds user and assistant text and prefers a session name for the title", async () => {
    const dir = await makeDir();
    await writeFile(
      join(dir, "s1.jsonl"),
      [
        line({ type: "session", id: "s1", cwd: "/tmp/project-one" }),
        line({ type: "message", message: { role: "system", content: "needle in system prompt" } }),
        line({
          type: "message",
          message: {
            role: "user",
            content: [{ type: "text", text: "Please add the needle tool to the runtime." }],
          },
        }),
        line({ type: "session_info", name: "Tool work" }),
      ].join("\n"),
    );
    const hits = await searchSessions(dir, "needle");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      kind: "session",
      id: "s1",
      title: "Tool work",
      cwd: "/tmp/project-one",
    });
    expect(hits[0]?.detail).toContain("needle tool");
  });

  it("ignores system-only matches and unparsable lines", async () => {
    const dir = await makeDir();
    await writeFile(
      join(dir, "s2.jsonl"),
      [
        "not json",
        line({ type: "session", id: "s2" }),
        line({ type: "message", message: { role: "system", content: "secret needle" } }),
        line({ type: "message", message: { role: "assistant", content: "Nothing here." } }),
      ].join("\n"),
    );
    await expect(searchSessions(dir, "needle")).resolves.toEqual([]);
  });

  it("returns recent sessions first and respects the limit", async () => {
    const dir = await makeDir();
    for (const [index, name] of ["older", "newer"].entries()) {
      await writeFile(
        join(dir, `${name}.jsonl`),
        [
          line({ type: "session", id: name }),
          line({ type: "message", message: { role: "user", content: `shared token ${name}` } }),
        ].join("\n"),
      );
      await new Promise((resolve) => setTimeout(resolve, 12 + index * 10));
    }
    const hits = await searchSessions(dir, "shared token", 1);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.id).toBe("newer");
  });
});

describe("searchFiles", () => {
  it("matches inside files with a line number and skips ignored directories", async () => {
    const root = await makeDir();
    await mkdir(join(root, "src"));
    await mkdir(join(root, "node_modules"));
    await writeFile(join(root, "src", "main.ts"), "first\nconst needle = 1;\nlast\n");
    await writeFile(join(root, "node_modules", "dep.ts"), "needle\n");
    await writeFile(join(root, "binary.bin"), Buffer.from([0, 110, 101, 101, 100, 108, 101]));
    const hits = await searchFiles(root, "needle");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ kind: "file", title: "src/main.ts", line: 2 });
    expect(hits[0]?.detail).toContain("const needle = 1;");
  });

  it("ranks filename matches above content matches", async () => {
    const root = await makeDir();
    await writeFile(join(root, "needle.md"), "no match in body\n");
    await writeFile(join(root, "notes.md"), "the needle is mentioned here\n");
    const hits = await searchFiles(root, "needle");
    expect(hits.map((hit) => hit.title)).toEqual(["needle.md", "notes.md"]);
  });
});
