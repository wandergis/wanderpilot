import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { archiveImports, readImport } from "./import-drop";

let dataDir = "";

/** Minimal stand-in for the plugin's validator. */
const normalize = (raw: unknown) => {
  const entry = raw as { id?: unknown; baseUrl?: unknown } | undefined;
  if (!entry || typeof entry.id !== "string" || !entry.id) {
    return { errors: ["id is required"] };
  }
  if (typeof entry.baseUrl !== "string" || !entry.baseUrl) {
    return { errors: ["baseUrl is required"] };
  }
  return { errors: [], provider: { id: entry.id } };
};

const write = async (name: string, value: unknown) => {
  await mkdir(join(dataDir, "import"), { recursive: true });
  await writeFile(join(dataDir, "import", name), JSON.stringify(value));
};

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "wp-import-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe("readImport", () => {
  it("does nothing when the drop folder is absent", async () => {
    const { outcome } = await readImport({ dataDir, existing: [], normalize });
    expect(outcome.changed).toBe(false);
    expect(outcome.files).toEqual([]);
  });

  it("accepts the object form and reports what it added", async () => {
    await write("a.json", {
      providers: [{ id: "one", baseUrl: "http://x/v1" }],
      model: { provider: "one", id: "m" },
    });
    const { outcome, providers, model } = await readImport({ dataDir, existing: [], normalize });
    expect(outcome.added).toEqual(["one"]);
    expect(providers).toHaveLength(1);
    expect(model).toEqual({ provider: "one", id: "m" });
  });

  it("accepts a bare array, which an agent may reasonably write", async () => {
    await write("b.json", [{ id: "one", baseUrl: "http://x/v1" }]);
    const { outcome } = await readImport({ dataDir, existing: [], normalize });
    expect(outcome.added).toEqual(["one"]);
  });

  it("never overwrites a provider that already exists", async () => {
    // The person configured this one by hand; an agent's guess must not replace it.
    await write("c.json", { providers: [{ id: "mine", baseUrl: "http://new/v1" }] });
    const { outcome, providers } = await readImport({ dataDir, existing: ["mine"], normalize });
    expect(outcome.added).toEqual([]);
    expect(outcome.skipped).toEqual(["mine"]);
    expect(providers).toEqual([]);
  });

  it("reports a rejected provider instead of writing it", async () => {
    await write("d.json", { providers: [{ id: "bad" }] });
    const { outcome, providers } = await readImport({ dataDir, existing: [], normalize });
    expect(providers).toEqual([]);
    expect(outcome.errors.join(" ")).toContain("baseUrl is required");
  });

  it("reports malformed JSON and leaves the file in place", async () => {
    await mkdir(join(dataDir, "import"), { recursive: true });
    await writeFile(join(dataDir, "import", "broken.json"), "{ not json");
    const { outcome } = await readImport({ dataDir, existing: [], normalize });
    expect(outcome.errors.join(" ")).toContain("not valid JSON");
    expect(outcome.files).toEqual(["broken.json"]);
  });

  it("reads several files and keeps the first model request", async () => {
    await write("1.json", { providers: [{ id: "a", baseUrl: "http://x" }], model: { provider: "a", id: "m" } });
    await write("2.json", { providers: [{ id: "b", baseUrl: "http://y" }], model: { provider: "b", id: "n" } });
    const { outcome, model } = await readImport({ dataDir, existing: [], normalize });
    expect(outcome.added).toEqual(["a", "b"]);
    expect(model).toEqual({ provider: "a", id: "m" });
  });
});

describe("archiveImports", () => {
  it("moves a processed file out of the drop folder", async () => {
    await write("e.json", { providers: [] });
    await archiveImports(dataDir, ["e.json"]);
    const { outcome } = await readImport({ dataDir, existing: [], normalize });
    // The drop folder now holds only `imported/`, so nothing is read again.
    expect(outcome.files).toEqual([]);
  });

  it("is a no-op for an empty list", async () => {
    await expect(archiveImports(dataDir, [])).resolves.toBeUndefined();
  });
});
