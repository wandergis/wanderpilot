import { createHash } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalogEntryPath, readCatalog, verifyCatalogChecksums } from "./catalog";

const withRegistry = async (plugins: unknown) => {
  const root = await mkdtemp(join(tmpdir(), "wander-catalog-"));
  await mkdir(join(root, "plugins"), { recursive: true });
  await writeFile(join(root, "plugins", "registry.json"), JSON.stringify({ version: 1, plugins }));
  return root;
};

describe("catalog", () => {
  it("reads valid entries and keeps category and version", async () => {
    const root = await withRegistry([
      {
        id: "example.focus",
        name: "Focus Studio",
        description: "Timer",
        category: "Productivity",
        version: "0.2.0",
        path: "plugins/example-focus",
      },
    ]);
    const { entries, notes } = await readCatalog(root);
    expect(notes).toEqual([]);
    expect(entries).toHaveLength(1);
    expect(entries[0].category).toBe("Productivity");
    expect(catalogEntryPath(root, entries[0])).toBe(join(root, "plugins/example-focus"));
  });

  it("drops entries that escape the app root, duplicate ids or missing fields", async () => {
    const root = await withRegistry([
      { id: "good.one", name: "Good", description: "", path: "plugins/example-focus" },
      { id: "bad.escape", name: "Escape", description: "", path: "../outside" },
      { id: "good.one", name: "Duplicate", description: "", path: "plugins/example-focus" },
      { id: "Bad Id", name: "Invalid", description: "", path: "plugins/example-focus" },
      { id: "no.path", name: "No path", description: "" },
    ]);
    const { entries, notes } = await readCatalog(root);
    expect(entries.map((entry) => entry.id)).toEqual(["good.one"]);
    expect(notes).toHaveLength(4);
  });

  it("keeps supported locale overrides and drops unknown locales", async () => {
    const root = await withRegistry([
      {
        id: "example.focus",
        name: "Focus Studio",
        description: "Timer",
        category: "Productivity",
        path: "plugins/example-focus",
        nls: {
          "zh-CN": { name: "专注工作室", description: "专注计时器", category: "效率" },
          fr: { name: "Studio Focus" },
        },
      },
    ]);
    const { entries } = await readCatalog(root);
    expect(entries[0]?.nls).toEqual({
      "zh-CN": { name: "专注工作室", description: "专注计时器", category: "效率" },
    });
  });

  it("returns an empty catalog when no registry is packaged", async () => {
    const root = await mkdtemp(join(tmpdir(), "wander-catalog-empty-"));
    const { entries, notes } = await readCatalog(root);
    expect(entries).toEqual([]);
    expect(notes[0]).toMatch(/No registry/);
  });

  it("reads trust metadata and ignores malformed checksums", async () => {
    const root = await withRegistry([
      {
        id: "trusted.demo",
        name: "Trusted",
        description: "",
        path: "plugins/trusted",
        minAppVersion: "^0.1.0",
        apiVersion: "1.0",
        capabilities: ["fs", "not-real"],
        checksums: { "plugin.json": "a".repeat(64), "../escape": "b".repeat(64) },
        signature: "sig",
        changelog: "First release",
      },
    ]);
    const { entries, notes } = await readCatalog(root);
    expect(entries[0]).toMatchObject({
      minAppVersion: "^0.1.0",
      apiVersion: "1.0",
      capabilities: ["fs"],
      signature: "sig",
      changelog: "First release",
    });
    expect(entries[0]?.checksums).toEqual({ "plugin.json": "a".repeat(64) });
    expect(notes.some((note) => /invalid checksum/i.test(note))).toBe(true);
  });

  it("verifies declared checksums before install", async () => {
    const root = await mkdtemp(join(tmpdir(), "wander-catalog-hash-"));
    const dir = join(root, "plugins", "trusted");
    await mkdir(dir, { recursive: true });
    const content = "{}";
    await writeFile(join(dir, "plugin.json"), content);
    const hash = createHash("sha256").update(content).digest("hex");
    const entry = {
      id: "trusted.demo",
      name: "Trusted",
      description: "",
      category: "Plugins",
      path: "plugins/trusted",
      checksums: { "plugin.json": hash },
    };
    await expect(verifyCatalogChecksums(dir, entry)).resolves.toBeUndefined();
    await expect(
      verifyCatalogChecksums(dir, { ...entry, checksums: { "plugin.json": "b".repeat(64) } }),
    ).rejects.toThrow(/Checksum mismatch/);
    await expect(
      verifyCatalogChecksums(dir, {
        ...entry,
        checksums: { "../escape": "b".repeat(64) },
      }),
    ).rejects.toThrow(/escapes the plugin folder/);
  });
});
