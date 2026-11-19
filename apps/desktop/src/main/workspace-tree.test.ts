import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { collectWorkspacePaths } from "./workspace-tree";

const roots: string[] = [];

async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "piw-tree-"));
  roots.push(root);
  await mkdir(join(root, "src", "ui"), { recursive: true });
  await mkdir(join(root, "node_modules", "dep"), { recursive: true });
  await mkdir(join(root, ".workbench", "check", "sessions"), { recursive: true });
  await mkdir(join(root, ".pi"), { recursive: true });
  await writeFile(join(root, "README.md"), "readme\n", "utf8");
  await writeFile(join(root, "src", "index.ts"), "export {};\n", "utf8");
  await writeFile(join(root, "src", "ui", "view.tsx"), "export {};\n", "utf8");
  await writeFile(join(root, "node_modules", "dep", "index.js"), "", "utf8");
  await writeFile(join(root, ".workbench", "check", "sessions", "run.jsonl"), "{}\n", "utf8");
  await writeFile(join(root, ".pi", "settings.json"), "{}\n", "utf8");
  await writeFile(join(root, ".secret"), "hidden\n", "utf8");
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("collectWorkspacePaths", () => {
  it("returns directories first and keeps trailing slashes", async () => {
    const root = await fixture();
    const paths = await collectWorkspacePaths(root);
    expect(paths).toContain("src/");
    expect(paths).toContain("src/ui/view.tsx");
    expect(paths.indexOf("src/")).toBeLessThan(paths.indexOf("README.md"));
  });

  it("skips dependency directories and unknown dotfiles", async () => {
    const root = await fixture();
    const paths = await collectWorkspacePaths(root);
    expect(paths.some((path) => path.startsWith("node_modules"))).toBe(false);
    expect(paths.some((path) => path.startsWith(".workbench"))).toBe(false);
    expect(paths).not.toContain(".secret");
    expect(paths).toContain(".pi/settings.json");
  });

  it("honours the entry and depth limits", async () => {
    const root = await fixture();
    const shallow = await collectWorkspacePaths(root, { maxDepth: 1 });
    expect(shallow).toContain("src/");
    expect(shallow).not.toContain("src/ui/view.tsx");

    const capped = await collectWorkspacePaths(root, { maxEntries: 2 });
    expect(capped).toHaveLength(2);
  });

  it("keeps sibling folders when one subtree exhausts the budget", async () => {
    const root = await fixture();
    for (let index = 0; index < 40; index += 1) {
      await writeFile(join(root, "src", `module-${index}.ts`), "export {};\n", "utf8");
    }
    await mkdir(join(root, "zeta"));
    const paths = await collectWorkspacePaths(root, { maxEntries: 8 });
    expect(paths).toHaveLength(8);
    expect(paths).toContain("src/");
    expect(paths).toContain("zeta/");
  });

  it("caps one folder's files without dropping its subfolders", async () => {
    const root = await fixture();
    for (let index = 0; index < 6; index += 1) {
      await writeFile(join(root, "src", `file-${index}.ts`), "export {};\n", "utf8");
    }
    const paths = await collectWorkspacePaths(root, { maxFilesPerDir: 2 });
    expect(paths.filter((path) => path.startsWith("src/file-"))).toHaveLength(2);
    expect(paths).toContain("src/ui/");
    expect(paths).toContain("src/ui/view.tsx");
  });
});
