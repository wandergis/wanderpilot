import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  catalogEntryPath,
  downloadEntryZip,
  fetchCatalog,
  isRemoteEntry,
  parseCatalog,
  readCatalog,
  verifyCatalogChecksums,
} from "./catalog";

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

/**
 * A fetch that answers with one canned response.
 *
 * The catalog's remote path is all about what happens when a server says no, so
 * the tests drive responses rather than a network — anything else would be
 * testing the network.
 */
const respond = (body: string, init: { status?: number; headers?: Record<string, string> } = {}) =>
  (async () =>
    new Response(body, {
      status: init.status ?? 200,
      headers: init.headers ?? {},
    })) as unknown as typeof globalThis.fetch;

const registry = (plugins: unknown[]) => JSON.stringify({ version: 1, plugins });

describe("catalog · remote", () => {
  it("treats only https downloads as remote", () => {
    expect(isRemoteEntry({ download: "https://example.com/a.zip" })).toBe(true);
    // Cleartext is not a smaller kind of secure: the checksum protects bytes, not
    // the decision to install whatever the bytes are.
    expect(isRemoteEntry({ download: "http://example.com/a.zip" })).toBe(false);
    expect(isRemoteEntry({ download: "packages/a.zip" })).toBe(false);
    expect(isRemoteEntry({})).toBe(false);
  });

  it("accepts remote entries and keeps their sha256", async () => {
    const { entries, notes } = parseCatalog(
      registry([
        {
          id: "remote.demo",
          name: "Remote Demo",
          description: "From a URL",
          version: "1.0.0",
          download: "https://example.com/remote-demo-1.0.0.zip",
          sha256: "a".repeat(64),
          size: 1234,
        },
      ]),
      "https://example.com/registry.json",
    );
    expect(notes).toEqual([]);
    expect(entries[0].download).toBe("https://example.com/remote-demo-1.0.0.zip");
    expect(entries[0].sha256).toBe("a".repeat(64));
    expect(entries[0].size).toBe(1234);
  });

  it("rejects a cleartext download instead of installing it", () => {
    const { entries, notes } = parseCatalog(
      registry([
        { id: "insecure", name: "Insecure", description: "", download: "http://example.com/a.zip" },
      ]),
      "x",
    );
    expect(entries).toEqual([]);
    expect(notes[0]).toMatch(/scheme other than https/);
  });

  it("accepts a bundled zip path — the other meaning of `download`", () => {
    // Regression: a validation pass that treated `download` as "must be a
    // remote URL" silently dropped every bundled package, because their value is
    // `packages/x.zip`. The market then showed one entry and looked fine.
    const { entries, notes } = parseCatalog(
      registry([
        {
          id: "bundled.demo",
          name: "Bundled",
          description: "",
          download: "packages/bundled-1.0.0.zip",
          sha256: "a".repeat(64),
        },
      ]),
      "x",
    );
    expect(notes).toEqual([]);
    expect(entries[0].download).toBe("packages/bundled-1.0.0.zip");
    expect(isRemoteEntry(entries[0])).toBe(false);
  });

  it("refuses a download scheme other than https", () => {
    const { entries, notes } = parseCatalog(
      registry([{ id: "ftp", name: "FTP", description: "", download: "ftp://x/a.zip" }]),
      "x",
    );
    expect(entries).toEqual([]);
    expect(notes[0]).toMatch(/scheme other than https/);
  });

  it("refuses a bundled path that escapes", () => {
    const { entries, notes } = parseCatalog(
      registry([{ id: "esc", name: "Esc", description: "", download: "../../x.zip" }]),
      "x",
    );
    expect(entries).toEqual([]);
    expect(notes[0]).toMatch(/outside the app root/);
  });

  it("still refuses a path that escapes the app root", () => {
    const { entries, notes } = parseCatalog(
      registry([{ id: "escape", name: "Escape", description: "", path: "../../etc" }]),
      "x",
    );
    expect(entries).toEqual([]);
    expect(notes[0]).toMatch(/safe relative path/);
  });

  it("never throws when the server fails", async () => {
    await expect(
      fetchCatalog("https://example.com/r.json", { fetch: respond("", { status: 500 }) }),
    ).resolves.toMatchObject({ entries: [] });
    await expect(
      fetchCatalog("https://example.com/r.json", {
        fetch: (async () => {
          throw new Error("offline");
        }) as unknown as typeof globalThis.fetch,
      }),
    ).resolves.toMatchObject({ entries: [] });
  });

  it("refuses a catalog over anything but https", async () => {
    const result = await fetchCatalog("http://example.com/r.json");
    expect(result.entries).toEqual([]);
    expect(result.notes[0]).toMatch(/https/);
  });

  it("refuses a body over the byte limit", async () => {
    const result = await fetchCatalog("https://example.com/r.json", {
      fetch: respond(registry([]), { headers: { "content-length": String(8 * 1024 * 1024) } }),
      maxBytes: 1024,
    });
    expect(result.entries).toEqual([]);
    expect(result.notes[0]).toMatch(/over the limit/);
  });

  it("downloads a zip and verifies it before returning", async () => {
    const body = Buffer.from("zip bytes");
    const good = createHash("sha256").update(body).digest("hex");
    const dir = await mkdtemp(join(tmpdir(), "wander-dl-"));
    const target = join(dir, "pkg.zip");
    const entry = {
      id: "remote.demo",
      name: "Remote",
      description: "",
      category: "Plugins",
      download: "https://example.com/a.zip",
      sha256: good,
    };

    await downloadEntryZip(entry, target, {
      fetch: (async () => new Response(body)) as unknown as typeof globalThis.fetch,
    });
    await expect(readFile(target)).resolves.toEqual(body);

    // A different body under the same name must not reach the caller's path.
    await expect(
      downloadEntryZip(entry, join(dir, "bad.zip"), {
        fetch: (async () => new Response(Buffer.from("tampered"))) as unknown as typeof globalThis.fetch,
      }),
    ).rejects.toThrow(/Checksum mismatch/);
  });

  it("refuses to download a remote entry with no checksum", async () => {
    const dir = await mkdtemp(join(tmpdir(), "wander-dl-"));
    await expect(
      downloadEntryZip(
        {
          id: "no.sha",
          name: "No",
          description: "",
          category: "Plugins",
          download: "https://example.com/a.zip",
        },
        join(dir, "a.zip"),
      ),
    ).rejects.toThrow(/no sha256/);
  });
});
