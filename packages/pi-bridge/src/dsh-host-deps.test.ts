import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { installHostDependencies, writeDependencyRecord } from "./dsh-host-deps";

async function temp(prefix: string): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

/** A package directory with the given manifest. */
async function pkg(files: Record<string, string>): Promise<string> {
  const dir = await temp("dsh-deps-src-");
  for (const [name, body] of Object.entries(files)) {
    const path = join(dir, name);
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, body, "utf8");
  }
  return dir;
}

describe("host dependency install", () => {
  it("reports no work for a package with no dependencies", async () => {
    // Not an error: a host half that only imports node builtins needs nothing.
    const source = await pkg({
      "package.json": JSON.stringify({ name: "bare", version: "1.0.0" }),
    });
    const target = await temp("dsh-deps-dst-");
    const result = await installHostDependencies({ target, source });
    expect(result).toEqual({ declared: 0, installed: false, reason: "no dependencies" });
    expect(existsSync(join(target, "node_modules"))).toBe(false);
  });

  it("reports a missing manifest instead of throwing", async () => {
    // The import must not fail because a package ships no manifest; the client
    // half is still usable.
    const source = await temp("dsh-deps-nomanifest-");
    const target = await temp("dsh-deps-dst-");
    const result = await installHostDependencies({ target, source });
    expect(result.reason).toBe("no package.json");
  });

  it("copies the manifest into the target before installing", async () => {
    // npm installs relative to the manifest in its cwd. Without the copy it
    // installs into an empty directory and creates nothing.
    const source = await pkg({
      "package.json": JSON.stringify({
        name: "needs-one",
        version: "1.0.0",
        dependencies: { "is-number": "^7.0.0" },
      }),
    });
    const target = await temp("dsh-deps-dst-");
    await installHostDependencies({ target, source });
    expect(existsSync(join(target, "package.json"))).toBe(true);
    const copied = JSON.parse(await readFile(join(target, "package.json"), "utf8")) as {
      name?: string;
    };
    expect(copied.name).toBe("needs-one");
  }, 150_000);

  it("writes a record of the attempt", async () => {
    const target = await temp("dsh-deps-dst-");
    await writeDependencyRecord(target, { declared: 2, installed: false, reason: "offline" });
    const record = JSON.parse(await readFile(join(target, ".dsh-deps.json"), "utf8")) as {
      reason?: string;
    };
    expect(record.reason).toBe("offline");
  });
});