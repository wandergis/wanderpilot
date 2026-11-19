import { describe, expect, it } from "vitest";
import {
  attachCheckpoints,
  createTurnDraft,
  recordTurnFile,
  summarizeTurn,
  toStoredCheckpoint,
} from "./checkpoints";

describe("turn file checkpoints", () => {
  it("merges every edit in a turn into one net snapshot", () => {
    const draft = createTurnDraft("user-1", "wire the button", 1000);
    recordTurnFile(draft, "/work/a.ts", "a.ts", "one\n", "two\n");
    recordTurnFile(draft, "/work/a.ts", "a.ts", "two\n", "one\ntwo\nthree\n");

    const [file] = summarizeTurn(draft.files.values());
    expect(file).toMatchObject({ relativePath: "a.ts", status: "modified", additions: 2 });
    expect(draft.files.get("/work/a.ts")?.before).toBe("one\n");
    expect(draft.files.get("/work/a.ts")?.after).toBe("one\ntwo\nthree\n");
  });

  it("keeps a created file's missing baseline", () => {
    const draft = createTurnDraft("user-2", "write a note", 1000);
    recordTurnFile(draft, "/work/note.md", "note.md", undefined, "hello\n");
    const checkpoint = toStoredCheckpoint(draft);
    expect(checkpoint.files[0]).toMatchObject({ status: "created", before: undefined });
    expect(JSON.parse(JSON.stringify(checkpoint)).files[0].before).toBeUndefined();
  });

  it("sorts summaries by path so the UI is stable", () => {
    const draft = createTurnDraft("user-3", "touch two files", 1000);
    recordTurnFile(draft, "/work/z.ts", "z.ts", "a\n", "b\n");
    recordTurnFile(draft, "/work/a.ts", "a.ts", undefined, "a\n");
    expect(summarizeTurn(draft.files.values()).map((file) => file.relativePath)).toEqual([
      "a.ts",
      "z.ts",
    ]);
  });

  it("re-attaches persisted checkpoints to replayed user turns once", () => {
    const checkpoint = toStoredCheckpoint(
      (() => {
        const draft = createTurnDraft("user-9", "rename it", 5000);
        recordTurnFile(draft, "/work/a.ts", "a.ts", "old\n", "new\n");
        return draft;
      })(),
    );
    const items = attachCheckpoints(
      [
        { kind: "user", id: "user-11", text: "rename it", timestamp: 5001 },
        { kind: "user", id: "user-12", text: "rename it", timestamp: 6000 },
      ],
      [checkpoint],
    );
    expect(items[0]).toMatchObject({ files: [{ relativePath: "a.ts" }] });
    expect(items[1]).not.toHaveProperty("files");
  });

  it("does not attach a checkpoint to a different prompt", () => {
    const checkpoint = toStoredCheckpoint(
      (() => {
        const draft = createTurnDraft("user-9", "rename it", 5000);
        recordTurnFile(draft, "/work/a.ts", "a.ts", "old\n", "new\n");
        return draft;
      })(),
    );
    const items = attachCheckpoints(
      [{ kind: "user", id: "user-1", text: "something else", timestamp: 5000 }],
      [checkpoint],
    );
    expect(items[0]).not.toHaveProperty("files");
  });
});
