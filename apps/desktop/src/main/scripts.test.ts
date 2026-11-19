import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { discoverProjectScripts } from "./scripts";

const made: string[] = [];

async function workspace(files: Record<string, unknown | string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "workbench-scripts-"));
  made.push(root);
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    await mkdir(join(full, ".."), { recursive: true });
    await writeFile(
      full,
      typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`,
    );
  }
  return root;
}

afterEach(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("discoverProjectScripts", () => {
  it("reads the root package and pnpm workspace packages", async () => {
    const root = await workspace({
      "package.json": {
        name: "workbench",
        packageManager: "pnpm@10.13.1",
        scripts: { dev: "vite", build: "tsc && vite build" },
      },
      "pnpm-workspace.yaml": 'packages:\n  - "apps/*"\n  - "packages/*"\n',
      "apps/desktop/package.json": { name: "@demo/desktop", scripts: { start: "electron ." } },
      "packages/empty/package.json": { name: "@demo/empty" },
      "node_modules/junk/package.json": { name: "junk", scripts: { bad: "exit 1" } },
    });

    const packages = await discoverProjectScripts(root);
    expect(packages.map((entry) => entry.relativeDir)).toEqual(["", "apps/desktop"]);
    expect(packages[0]).toMatchObject({
      name: "workbench",
      manager: "pnpm",
      scripts: [
        { name: "dev", command: "vite" },
        { name: "build", command: "tsc && vite build" },
      ],
    });
    expect(packages[1].dir).toBe(join(root, "apps/desktop"));
    expect(packages[1].scripts).toEqual([{ name: "start", command: "electron ." }]);
  });

  it("falls back to one level of child packages when the root has none", async () => {
    const root = await workspace({
      "service/package.json": { name: "service", scripts: { test: "vitest" } },
      "web/package.json": { name: "web", scripts: { dev: "next dev" } },
      "web/yarn.lock": "",
      "docs/readme.md": "# docs",
    });

    const packages = await discoverProjectScripts(root);
    expect(packages.map((entry) => entry.relativeDir)).toEqual(["service", "web"]);
    expect(packages.every((entry) => entry.manager === "npm")).toBe(true);
  });

  it("honours package.json workspaces and the lockfile manager", async () => {
    const root = await workspace({
      "package.json": {
        name: "root",
        workspaces: ["packages/*"],
        scripts: { lint: "eslint ." },
      },
      "packages/ui/package.json": { name: "ui", scripts: { build: "tsc" } },
      "bun.lockb": "",
    });

    const packages = await discoverProjectScripts(root);
    expect(packages.map((entry) => entry.relativeDir)).toEqual(["", "packages/ui"]);
    expect(packages[1].manager).toBe("bun");
  });

  it("returns nothing for a folder without package.json", async () => {
    const root = await workspace({ "README.md": "# empty" });
    expect(await discoverProjectScripts(root)).toEqual([]);
  });
});
