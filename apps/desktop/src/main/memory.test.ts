import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "./memory";

const on = { global: true, project: true };
const workspaceA = "/tmp/workbench-memory-a";
const workspaceB = "/tmp/workbench-memory-b";

describe("MemoryStore", () => {
  let root: string;
  let store: MemoryStore;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "wander-memory-"));
    store = new MemoryStore(join(root, "memory"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("keeps global and project facts apart", async () => {
    await store.add({ scope: "global", text: "Prefers pnpm." }, workspaceA, on);
    await store.add({ scope: "project", text: "Run pnpm test." }, workspaceA, on);

    const a = await store.snapshot(workspaceA, on);
    const b = await store.snapshot(workspaceB, on);
    expect(a.global.map((entry) => entry.text)).toEqual(["Prefers pnpm."]);
    expect(a.project.map((entry) => entry.text)).toEqual(["Run pnpm test."]);
    expect(b.project).toEqual([]);
    expect(a.projectPath).toBe(workspaceA);
  });

  it("groups every visible workspace and marks the current one", async () => {
    await store.add({ scope: "project", text: "Run pnpm test." }, workspaceA, on);
    await store.add({ scope: "project", text: "Uses PostGIS." }, workspaceB, on);

    const snapshot = await store.projects([workspaceA, workspaceB], workspaceB, true);
    expect(snapshot.projects.map((project) => project.name)).toEqual([
      "workbench-memory-a",
      "workbench-memory-b",
    ]);
    expect(snapshot.projects.map((project) => project.entries.length)).toEqual([1, 1]);
    expect(snapshot.projects.map((project) => project.current)).toEqual([false, true]);
    expect(snapshot.currentPath).toBe(workspaceB);
  });

  it("persists a readable Markdown file", async () => {
    await store.add({ scope: "project", text: "Keep the UI dense." }, workspaceA, on);
    const file = await readFile(store.projectPath(workspaceA), "utf8");
    expect(file).toContain("# WanderPilot memory");
    expect(file).toContain("- Keep the UI dense. <!-- id: m_");
  });

  it("dedupes, updates, removes and clears", async () => {
    await store.add({ scope: "global", text: "Reply in Chinese." }, workspaceA, on);
    await store.add({ scope: "global", text: "reply in chinese." }, workspaceA, on);
    let snapshot = await store.snapshot(workspaceA, on);
    expect(snapshot.global).toHaveLength(1);

    const id = snapshot.global[0]!.id;
    snapshot = await store.update(
      "global",
      id,
      { text: "Reply in Simplified Chinese.", title: "Language", category: "preference" },
      workspaceA,
      on,
    );
    expect(snapshot.global[0]?.text).toBe("Reply in Simplified Chinese.");
    expect(snapshot.global[0]?.title).toBe("Language");
    expect(snapshot.global[0]?.category).toBe("preference");
    expect(snapshot.global[0]?.updatedAt).toBeGreaterThan(0);

    snapshot = await store.update(
      "global",
      id,
      { title: "", category: null },
      workspaceA,
      on,
    );
    expect(snapshot.global[0]?.title).toBeUndefined();
    expect(snapshot.global[0]?.category).toBeUndefined();

    snapshot = await store.remove("global", id, workspaceA, on);
    expect(snapshot.global).toEqual([]);

    await store.add({ scope: "global", text: "One more." }, workspaceA, on);
    snapshot = await store.clear("global", workspaceA, on);
    expect(snapshot.global).toEqual([]);
  });

  it("builds a prompt block only for enabled scopes", async () => {
    await store.add({ scope: "global", text: "Prefers pnpm." }, workspaceA, on);
    await store.add({ scope: "project", text: "Uses Electron 43." }, workspaceA, on);

    const both = await store.promptBlock(workspaceA, on);
    expect(both).toContain('<scope name="global">');
    expect(both).toContain('<scope name="project" path="/tmp/workbench-memory-a">');

    const globalOnly = await store.promptBlock(workspaceA, { global: true, project: false });
    expect(globalOnly).toContain("Prefers pnpm.");
    expect(globalOnly).not.toContain("Uses Electron 43.");

    const none = await store.promptBlock(workspaceA, { global: false, project: false });
    expect(none).toBe("");
  });

  it("adds extractor candidates with titles and skips duplicates", async () => {
    await store.addMany(
      [
        {
          scope: "global",
          title: "Language",
          category: "preference",
          text: "Replies in Simplified Chinese.",
        },
        {
          scope: "project",
          title: "Package manager",
          category: "convention",
          text: "This repo uses pnpm for installs.",
        },
        {
          scope: "project",
          text: "This repo uses pnpm for installs!",
        },
      ],
      workspaceA,
      on,
    );
    let snapshot = await store.snapshot(workspaceA, on);
    expect(snapshot.global[0]).toMatchObject({
      title: "Language",
      category: "preference",
      source: "auto",
    });
    expect(snapshot.project).toHaveLength(1);

    snapshot = await store.addMany(
      [{ scope: "project", text: "This repo uses pnpm for installs." }],
      workspaceA,
      on,
    );
    expect(snapshot.project).toHaveLength(1);
  });

  it("reports the auto capture flag in snapshots", async () => {
    const onSnapshot = await store.snapshot(workspaceA, on, true);
    const offSnapshot = await store.snapshot(workspaceA, on, false);
    expect(onSnapshot.autoCapture).toBe(true);
    expect(offSnapshot.autoCapture).toBe(false);
  });
});
