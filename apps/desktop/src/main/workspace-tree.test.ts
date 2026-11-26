import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { collectWorkspacePaths } from "./workspace-tree";

const roots: string[] = [];

async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "wander-tree-"));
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
  await writeFile(join(root, ".gitignore"), "", "utf8");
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

describe("workspace tree view options", () => {
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it("hides dot-entries by default but keeps the allowlisted config files", async () => {
    const root = await fixture();
    const paths = await collectWorkspacePaths(root);
    expect(paths).toContain(".pi/settings.json");
    expect(paths).toContain(".gitignore");
    expect(paths).not.toContain(".secret");
  });

  it("shows dot-entries when asked", async () => {
    const root = await fixture();
    const paths = await collectWorkspacePaths(root, { showHidden: true });
    expect(paths).toContain(".secret");
    expect(paths).toContain(".pi/");
  });

  it("honours .gitignore, including a negation", async () => {
    const root = await fixture();
    await writeFile(join(root, ".gitignore"), "coverage/\n*.log\n!keep.log\n", "utf8");
    await mkdir(join(root, "coverage"), { recursive: true });
    await writeFile(join(root, "coverage", "report.html"), "", "utf8");
    await writeFile(join(root, "app.log"), "", "utf8");
    await writeFile(join(root, "keep.log"), "", "utf8");

    const hidden = await collectWorkspacePaths(root);
    expect(hidden).not.toContain("coverage/");
    expect(hidden).not.toContain("app.log");
    // A later negation wins, exactly like git.
    expect(hidden).toContain("keep.log");

    const shown = await collectWorkspacePaths(root, { respectGitignore: false });
    expect(shown).toContain("coverage/");
    expect(shown).toContain("app.log");
  });

  it("applies a nested .gitignore only below its own folder", async () => {
    const root = await fixture();
    await writeFile(join(root, ".gitignore"), "", "utf8");
    await mkdir(join(root, "packages", "app", "coverage"), { recursive: true });
    await writeFile(join(root, "packages", "app", ".gitignore"), "coverage\n", "utf8");
    await mkdir(join(root, "coverage"), { recursive: true });

    const paths = await collectWorkspacePaths(root);
    expect(paths).not.toContain("packages/app/coverage/");
    // The root `coverage/` is not covered by that nested rule.
    expect(paths).toContain("coverage/");
  });

  /**
   * The walk used to stop at six levels, and a folder just below the cut looked
   * empty with nothing explaining why. Real layouts go deeper than that — this
   * project has files at thirteen.
   */
  it("reaches files deeper than six levels", async () => {
    const root = await fixture();
    // Nine levels: comfortably past the old six-level cut, so the assertion fails
    // if the limit ever goes back.
    const deep = join(root, "modules", "app", "src", "features", "billing", "forms", "fields", "advanced");
    await mkdir(deep, { recursive: true });
    await writeFile(join(deep, "leaf.ts"), "", "utf8");

    const paths = await collectWorkspacePaths(root);
    expect(paths).toContain(
      "modules/app/src/features/billing/forms/fields/advanced/leaf.ts",
    );
  });

  it("still honours an explicit depth limit when one is given", async () => {
    const root = await fixture();
    const deep = join(root, "a", "b", "c", "d");
    await mkdir(deep, { recursive: true });
    await writeFile(join(deep, "leaf.txt"), "", "utf8");

    const paths = await collectWorkspacePaths(root, { maxDepth: 2, respectGitignore: false });
    expect(paths).not.toContain("a/b/c/d/leaf.txt");
  });
});
