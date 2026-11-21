import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import {
  annotateSubmoduleTree,
  GitService,
  parseCommitNumstat,
  parseGitLog,
  parseGitStatus,
  parseGitmodulesConfig,
  parseSubmoduleStatus,
  parseWorktreeList,
  submodulePathFromUrl,
  worktreeSlug,
} from "./git";

const exec = promisify(execFile);

async function git(cwd: string, ...args: string[]): Promise<void> {
  await exec("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
    cwd,
  });
}

describe("parseGitStatus", () => {
  it("reads branch tracking and changed files", () => {
    const status = parseGitStatus(
      [
        "# branch.oid 1234567",
        "# branch.head feat/codex-parity",
        "# branch.upstream origin/feat/codex-parity",
        "# branch.ab +2 -1",
        "1 M. N... 100644 100644 100644 abc def src/app.ts",
        "1 .M N... 100644 100644 100644 abc def src/ui with space.ts",
        "? notes.md",
      ].join("\0") + "\0",
    );
    expect(status.branch).toBe("feat/codex-parity");
    expect(status.ahead).toBe(2);
    expect(status.behind).toBe(1);
    expect(status.files).toEqual([
      { path: "src/app.ts", index: "M", worktree: "." },
      { path: "src/ui with space.ts", index: ".", worktree: "M" },
      { path: "notes.md", index: "?", worktree: "?" },
    ]);
  });

  it("keeps the new path for renames", () => {
    const status = parseGitStatus(
      "2 R. N... 100644 100644 100644 abc def R100 new/name.ts\0old/name.ts\0",
    );
    expect(status.files).toEqual([{ path: "new/name.ts", index: "R", worktree: "." }]);
  });

  it("marks detached heads", () => {
    expect(parseGitStatus("# branch.head (detached)\0").branch).toBe("detached");
  });
});

describe("parseGitLog", () => {
  it("splits hash, subject, author and date", () => {
    const output = [
      ["abc1234", "feat: 第一版", "wandergis", "2 hours ago"].join("\0"),
      ["def5678", "fix: 第二版", "wandergis", "3 days ago"].join("\0"),
    ].join("\n");
    const log = parseGitLog(output);
    expect(log).toHaveLength(2);
    expect(log[1]).toEqual({
      hash: "def5678",
      subject: "fix: 第二版",
      author: "wandergis",
      when: "3 days ago",
    });
  });
});

describe("parseCommitNumstat", () => {
  it("reads text and binary file stats", () => {
    expect(parseCommitNumstat("12\t3\tsrc/app.ts\n-\t-\tlogo.png\n")).toEqual([
      { path: "src/app.ts", additions: 12, deletions: 3 },
      { path: "logo.png", additions: null, deletions: null },
    ]);
  });
});

describe("worktreeSlug", () => {
  it("keeps slashes for feature branches and strips unsafe characters", () => {
    expect(worktreeSlug("Feat/Login Flow")).toBe("feat/login-flow");
    expect(worktreeSlug("  fix: crash!! ")).toBe("fix-crash");
    expect(worktreeSlug("../../etc/passwd")).toBe("etc-passwd");
  });

  it("falls back to a timestamped task name", () => {
    const now = new Date(2026, 2, 4, 9, 5);
    expect(worktreeSlug("   ", now)).toBe("task-304-0905");
  });
});

describe("parseWorktreeList", () => {
  it("marks the first checkout as main and strips the refs prefix", () => {
    const trees = parseWorktreeList(
      [
        "worktree /repo",
        "HEAD 1111111",
        "branch refs/heads/main",
        "",
        "worktree /repo-feature",
        "HEAD 2222222",
        "branch refs/heads/feat/login",
        "",
        "worktree /repo-detached",
        "HEAD 3333333",
        "detached",
        "",
      ].join("\n"),
    );
    expect(trees.map(({ path, branch, detached, main }) => ({ path, branch, detached, main }))).toEqual([
      { path: "/repo", branch: "main", detached: false, main: true },
      { path: "/repo-feature", branch: "feat/login", detached: false, main: false },
      { path: "/repo-detached", branch: "", detached: true, main: false },
    ]);
  });
});

describe("parseWorktreeList markers", () => {
  it("reads HEAD, lock and prune state", () => {
    const trees = parseWorktreeList(
      [
        "worktree /repo",
        "HEAD 1111111111111111111111111111111111111111",
        "branch refs/heads/main",
        "",
        "worktree /repo-gone",
        "HEAD 2222222222222222222222222222222222222222",
        "detached",
        "locked needs review",
        "prunable gitdir file points to non-existent location",
      ].join("\n"),
    );
    expect(trees[0]).toMatchObject({ main: true, head: "1111111111111111111111111111111111111111" });
    expect(trees[1]).toMatchObject({
      main: false,
      detached: true,
      locked: true,
      prunable: true,
      head: "2222222222222222222222222222222222222222",
    });
  });
});

describe("parseSubmoduleStatus", () => {
  it("maps the leading marker to initialization and drift", () => {
    const rows = parseSubmoduleStatus(
      [
        " abc1234def libs/ok (v1.0.0)",
        "-def456abc libs/missing",
        "+123abc456 libs/moved (heads/main)",
        "U789def012 libs/conflict",
        "not a status line",
      ].join("\n"),
    );
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({
      path: "libs/ok",
      sha: "abc1234def",
      describe: "v1.0.0",
      uninitialized: false,
      modified: false,
      conflict: false,
    });
    expect(rows[1]).toMatchObject({ path: "libs/missing", uninitialized: true });
    expect(rows[2]).toMatchObject({ path: "libs/moved", modified: true, describe: "heads/main" });
    expect(rows[3]).toMatchObject({ path: "libs/conflict", conflict: true });
  });
});

describe("parseGitmodulesConfig", () => {
  it("groups url and branch by declared path", () => {
    const map = parseGitmodulesConfig(
      [
        "submodule.lib.path vendor/lib",
        "submodule.lib.url https://example.com/lib.git",
        "submodule.lib.branch main",
        "submodule.other.path libs/other",
        "submodule.other.url ../other",
      ].join("\n"),
    );
    expect(map.get("vendor/lib")).toEqual({ url: "https://example.com/lib.git", branch: "main" });
    expect(map.get("libs/other")).toEqual({ url: "../other", branch: undefined });
  });

  it("derives a folder name from the url", () => {
    expect(submodulePathFromUrl("https://example.com/libs/foo.git")).toBe("foo");
    expect(submodulePathFromUrl("git@example.com:libs/bar.git")).toBe("bar");
    expect(submodulePathFromUrl("../vendor/baz/")).toBe("baz");
  });
});

describe("annotateSubmoduleTree", () => {
  it("computes depth, nearest parent and nested count", () => {
    const rows = annotateSubmoduleTree([
      { path: "vendor/lib" },
      { path: "vendor/lib/vendor/dep" },
      { path: "vendor/lib/vendor/dep/deeper" },
      { path: "vendor/libx" },
      { path: "tools/x" },
    ]);
    expect(rows[0]).toMatchObject({ depth: 0, parent: undefined, nested: 2 });
    expect(rows[1]).toMatchObject({ depth: 1, parent: "vendor/lib", nested: 1 });
    expect(rows[2]).toMatchObject({ depth: 2, parent: "vendor/lib/vendor/dep", nested: 0 });
    expect(rows[3]).toMatchObject({ depth: 0, parent: undefined, nested: 0 });
    expect(rows[4]).toMatchObject({ depth: 0, parent: undefined, nested: 0 });
  });
});

describe("GitService.addWorktree", () => {
  it("creates a linked worktree on a fresh branch", async () => {
    const root = await mkdtemp(join(tmpdir(), "wander-worktree-"));
    const parent = join(root, "trees");
    await mkdir(parent, { recursive: true });
    await writeFile(join(root, "file.txt"), "hello\n", "utf8");
    await git(root, "init", "-q");
    await git(root, "add", "-A");
    await git(root, "commit", "-q", "-m", "init");

    const service = new GitService(root);
    const result = await service.addWorktree(parent, { name: "feat/demo" });
    expect(result.branch).toBe("feat/demo");
    expect((await stat(result.path)).isDirectory()).toBe(true);
    expect((await stat(join(result.path, "file.txt"))).isFile()).toBe(true);

    await expect(service.addWorktree(parent, { name: "feat/demo" })).rejects.toThrow(
      /already exists/,
    );

    const trees = await service.listWorktrees();
    expect(trees).toHaveLength(2);
    expect(trees[0]).toMatchObject({ path: await realpath(root), main: true });
    expect(trees[1]).toMatchObject({ path: result.path, branch: "feat/demo", main: false });

    await expect(service.removeWorktree(root)).rejects.toThrow(/main worktree/);
    const remaining = await service.removeWorktree(result.path);
    expect(remaining).toHaveLength(1);
    await expect(stat(result.path)).rejects.toThrow();

    await rm(root, { recursive: true, force: true });
  });

  it("checks out an existing branch in a separate folder", async () => {
    const root = await mkdtemp(join(tmpdir(), "wander-worktree-branch-"));
    const parent = join(root, "trees");
    await mkdir(parent, { recursive: true });
    await writeFile(join(root, "file.txt"), "hello\n", "utf8");
    await git(root, "init", "-q");
    await git(root, "add", "-A");
    await git(root, "commit", "-q", "-m", "init");
    await git(root, "branch", "review/one");

    const service = new GitService(root);
    const result = await service.addWorktree(parent, { branch: "review/one" });
    expect(result.branch).toBe("review/one");
    expect(result.path.endsWith("review-one")).toBe(true);
    expect((await stat(join(result.path, "file.txt"))).isFile()).toBe(true);

    const trees = await service.listWorktrees();
    expect(trees.find((tree) => tree.branch === "review/one")?.current).toBe(false);

    await writeFile(join(result.path, "file.txt"), "changed\n", "utf8");
    await expect(service.removeWorktree(result.path)).rejects.toThrow();
    const remaining = await service.removeWorktree(result.path, true);
    expect(remaining).toHaveLength(1);

    await rm(root, { recursive: true, force: true });
  });
});

describe("GitService submodules", () => {
  it("adds, deinitializes and re-initializes a local submodule", async () => {
    const lib = await mkdtemp(join(tmpdir(), "wander-sub-lib-"));
    await writeFile(join(lib, "lib.txt"), "lib\n", "utf8");
    await git(lib, "init", "-q");
    await git(lib, "add", "-A");
    await git(lib, "commit", "-q", "-m", "init");

    const root = await mkdtemp(join(tmpdir(), "wander-sub-root-"));
    await writeFile(join(root, "app.txt"), "app\n", "utf8");
    await git(root, "init", "-q");
    await git(root, "add", "-A");
    await git(root, "commit", "-q", "-m", "init");

    const previous = process.env.GIT_ALLOW_PROTOCOL;
    process.env.GIT_ALLOW_PROTOCOL = "file";
    try {
      const service = new GitService(root);
      expect(await service.listSubmodules()).toEqual([]);

      const added = await service.addSubmodule({ url: lib, path: "vendor/lib" });
      expect(added).toHaveLength(1);
      expect(added[0]).toMatchObject({
        path: "vendor/lib",
        url: lib,
        initialized: true,
        modified: false,
        conflict: false,
        dirty: false,
      });
      expect(added[0].shortSha).toHaveLength(7);

      await git(root, "submodule", "deinit", "-f", "vendor/lib");
      const deinitialized = await service.listSubmodules();
      expect(deinitialized[0]).toMatchObject({ initialized: false, path: "vendor/lib" });

      const updated = await service.updateSubmodules(["vendor/lib"]);
      expect(updated[0]).toMatchObject({ initialized: true });
      expect((await stat(join(root, "vendor/lib/lib.txt"))).isFile()).toBe(true);

      expect(await service.syncSubmodules()).toHaveLength(1);
    } finally {
      if (previous === undefined) delete process.env.GIT_ALLOW_PROTOCOL;
      else process.env.GIT_ALLOW_PROTOCOL = previous;
      await rm(root, { recursive: true, force: true });
      await rm(lib, { recursive: true, force: true });
    }
  });

  it("moves the checkout to the remote branch tip with update --remote", async () => {
    const lib = await mkdtemp(join(tmpdir(), "wander-sub-remote-lib-"));
    await writeFile(join(lib, "lib.txt"), "one\n", "utf8");
    await git(lib, "init", "-q");
    await git(lib, "add", "-A");
    await git(lib, "commit", "-q", "-m", "init");

    const root = await mkdtemp(join(tmpdir(), "wander-sub-remote-root-"));
    await writeFile(join(root, "app.txt"), "app\n", "utf8");
    await git(root, "init", "-q");
    await git(root, "add", "-A");
    await git(root, "commit", "-q", "-m", "init");

    const previous = process.env.GIT_ALLOW_PROTOCOL;
    process.env.GIT_ALLOW_PROTOCOL = "file";
    try {
      const service = new GitService(root);
      const [recorded] = await service.addSubmodule({ url: lib, path: "vendor/lib" });
      expect(recorded).toMatchObject({ initialized: true, modified: false });
      await git(root, "commit", "-q", "-m", "add submodule");

      await writeFile(join(lib, "lib.txt"), "two\n", "utf8");
      await git(lib, "add", "-A");
      await git(lib, "commit", "-q", "-m", "second");
      const remoteHead = (await exec("git", ["rev-parse", "HEAD"], { cwd: lib })).stdout.trim();
      expect(remoteHead).not.toBe(recorded!.sha);

      const [moved] = await service.updateSubmodulesRemote(["vendor/lib"]);
      expect(moved).toMatchObject({ sha: remoteHead, initialized: true, modified: true });
      const checkout = await exec("git", ["-C", join(root, "vendor/lib"), "rev-parse", "HEAD"]);
      expect(checkout.stdout.trim()).toBe(remoteHead);

      const staged = await exec("git", ["-C", root, "diff", "--cached", "--name-only"]);
      expect(staged.stdout.trim()).toBe("");
      const dirty = await exec("git", ["-C", root, "status", "--porcelain", "vendor/lib"]);
      expect(dirty.stdout.trim()).toBe("M vendor/lib");
    } finally {
      if (previous === undefined) delete process.env.GIT_ALLOW_PROTOCOL;
      else process.env.GIT_ALLOW_PROTOCOL = previous;
      await rm(root, { recursive: true, force: true });
      await rm(lib, { recursive: true, force: true });
    }
  });
});

describe("GitService.commitDetail", () => {
  it("returns metadata, per-file stats and the patch", async () => {
    const root = await mkdtemp(join(tmpdir(), "wander-commit-"));
    await writeFile(join(root, "a.txt"), "one\n", "utf8");
    await git(root, "init", "-q");
    await git(root, "add", "-A");
    await git(root, "commit", "-q", "-m", "feat: first");
    await writeFile(join(root, "a.txt"), "one\ntwo\n", "utf8");
    await git(root, "add", "-A");
    await git(root, "commit", "-q", "-m", "fix: second", "-m", "body line");

    const service = new GitService(root);
    const [entry] = await service.log(1);
    const detail = await service.commitDetail(entry!.hash);
    expect(detail.subject).toBe("fix: second");
    expect(detail.body).toContain("body line");
    expect(detail.fullHash).toHaveLength(40);
    expect(detail.files).toEqual([{ path: "a.txt", additions: 1, deletions: 0 }]);
    expect(detail.patch).toContain("+two");

    await expect(service.commitDetail("--help")).rejects.toThrow(/Invalid commit hash/);
    await rm(root, { recursive: true, force: true });
  });
});
