import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { promisify } from "node:util";
import { basename, join, resolve } from "node:path";
import type {
  GitCommitDetail,
  GitCommitEntry,
  GitFileEntry,
  GitStatus,
  SubmoduleAddOptions,
  SubmoduleInfo,
  WorktreeAddOptions,
  WorktreeInfo,
} from "@pi-workbench/plugin-api";

const exec = promisify(execFile);

/**
 * Parses `git status --porcelain=v2 --branch -z` output. Rename records carry
 * the original path in the next NUL-separated token, so the split has to
 * happen before the record regex runs.
 */
export function parseGitStatus(output: string): GitStatus {
  const status: GitStatus = { repo: true, ahead: 0, behind: 0, files: [] };
  const tokens = output.split("\0");

  for (const token of tokens) {
    if (!token) continue;
    if (token.startsWith("# branch.head ")) {
      const head = token.slice("# branch.head ".length).trim();
      status.branch = head === "(detached)" ? "detached" : head;
      continue;
    }
    if (token.startsWith("# branch.upstream ")) {
      status.upstream = token.slice("# branch.upstream ".length).trim();
      continue;
    }
    if (token.startsWith("# branch.ab ")) {
      const match = token.match(/\+(\d+) -(\d+)/);
      if (match) {
        status.ahead = Number(match[1]);
        status.behind = Number(match[2]);
      }
      continue;
    }
    if (token.startsWith("1 ")) {
      const match = token.match(/^1 (.)(.) \S+ \S+ \S+ \S+ \S+ \S+ (.+)$/s);
      if (match) status.files.push(fileEntry(match[3]!, match[1]!, match[2]!));
      continue;
    }
    if (token.startsWith("2 ")) {
      const match = token.match(/^2 (.)(.) \S+ \S+ \S+ \S+ \S+ \S+ \S+ (.+)$/s);
      if (match) status.files.push(fileEntry(match[3]!, match[1]!, match[2]!));
      continue;
    }
    if (token.startsWith("u ")) {
      const match = token.match(/^u (.)(.) (?:\S+ ){8}(.+)$/s);
      if (match) status.files.push(fileEntry(match[3]!, match[1]!, match[2]!));
      continue;
    }
    if (token.startsWith("? ")) {
      status.files.push({ path: token.slice(2), index: "?", worktree: "?" });
    }
  }

  return status;
}

function fileEntry(path: string, index: string, worktree: string): GitFileEntry {
  return { path, index, worktree };
}

/** Parses NUL-separated `<hash>\0<subject>\0<author>\0<relative date>` pairs. */
export function parseGitLog(output: string, limit = 15): GitCommitEntry[] {
  const commits: GitCommitEntry[] = [];
  for (const record of output.split("\n")) {
    if (!record.trim()) continue;
    const [hash, subject, author, when] = record.split("\0");
    if (!hash || subject === undefined || author === undefined || when === undefined) continue;
    commits.push({
      hash: hash.trim(),
      subject: subject.trim(),
      author: author.trim(),
      when: when.trim(),
    });
    if (commits.length >= limit) break;
  }
  return commits;
}

/** Parses `git show --numstat --format=` rows; binary files report `-` counts. */
export function parseCommitNumstat(output: string) {
  return output
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => {
      const [additions, deletions, ...rest] = line.split("\t");
      return {
        path: rest.join("\t"),
        additions: additions === "-" ? null : Number(additions),
        deletions: deletions === "-" ? null : Number(deletions),
      };
    });
}

/** Parses `git worktree list --porcelain` blocks; the first entry is the main checkout. */
export function parseWorktreeList(output: string): WorktreeInfo[] {
  const trees: WorktreeInfo[] = [];
  for (const block of output.split("\n\n")) {
    const lines = block.split("\n").filter(Boolean);
    const path = lines.find((line) => line.startsWith("worktree "))?.slice("worktree ".length);
    if (!path) continue;
    const branch = lines.find((line) => line.startsWith("branch "))?.slice("branch ".length);
    const head = lines.find((line) => line.startsWith("HEAD "))?.slice("HEAD ".length);
    trees.push({
      path,
      branch: branch ? branch.replace(/^refs\/heads\//, "") : "",
      detached: lines.includes("detached"),
      main: trees.length === 0,
      head,
      locked: lines.some((line) => line === "locked" || line.startsWith("locked ")),
      prunable: lines.some((line) => line === "prunable" || line.startsWith("prunable ")),
    });
  }
  return trees;
}

/**
 * Parses `git submodule status --recursive`. The leading marker is a space for
 * a clean checkout, `-` for a folder that was never initialized, `+` when the
 * checked-out commit differs from the index, and `U` for a conflict.
 */
export function parseSubmoduleStatus(output: string): Array<{
  path: string;
  sha: string;
  describe?: string;
  uninitialized: boolean;
  modified: boolean;
  conflict: boolean;
}> {
  const rows: Array<{
    path: string;
    sha: string;
    describe?: string;
    uninitialized: boolean;
    modified: boolean;
    conflict: boolean;
  }> = [];
  for (const raw of output.split("\n")) {
    if (raw.length < 3) continue;
    const mark = raw[0];
    if (mark !== " " && mark !== "-" && mark !== "+" && mark !== "U") continue;
    const match = raw.slice(1).match(/^([0-9a-f]{4,64})\s+(.+?)(?:\s+\((.+)\))?$/);
    if (!match) continue;
    rows.push({
      sha: match[1],
      path: match[2],
      describe: match[3],
      uninitialized: mark === "-",
      modified: mark === "+",
      conflict: mark === "U",
    });
  }
  return rows;
}

/** Maps `.gitmodules` entries from path to the url and branch they declare. */
export function parseGitmodulesConfig(output: string) {
  const names = new Map<string, { path?: string; url?: string; branch?: string }>();
  for (const line of output.split("\n")) {
    const match = line.match(/^submodule\.(.+)\.(path|url|branch)\s+(.+)$/);
    if (!match) continue;
    const [, name, key, value] = match;
    const entry = names.get(name) ?? {};
    entry[key as "path" | "url" | "branch"] = value.trim();
    names.set(name, entry);
  }
  const byPath = new Map<string, { url?: string; branch?: string }>();
  for (const entry of names.values()) {
    if (entry.path) byPath.set(entry.path, { url: entry.url, branch: entry.branch });
  }
  return byPath;
}

/**
 * Adds the shape `submodule status --recursive` flattens away: depth, nearest
 * ancestor and how many entries sit below each path. Prefix matching uses a
 * trailing slash so `vendor/libx` never nests under `vendor/lib`.
 */
export function annotateSubmoduleTree<T extends { path: string }>(
  entries: T[],
): Array<T & { depth: number; parent?: string; nested: number }> {
  const paths = entries.map((entry) => entry.path);
  return entries.map((entry) => {
    const ancestors = paths.filter(
      (candidate) => candidate !== entry.path && entry.path.startsWith(`${candidate}/`),
    );
    const parent = ancestors.toSorted((a, b) => b.length - a.length)[0];
    const nested = paths.filter(
      (candidate) => candidate !== entry.path && candidate.startsWith(`${entry.path}/`),
    ).length;
    return { ...entry, depth: ancestors.length, parent, nested };
  });
}

/** Derives `vendor/foo` from `https://host/vendor/foo.git`. */
export function submodulePathFromUrl(url: string): string {
  const trimmed = url.trim().replace(/[/\\]+$/, "").replace(/\.git$/i, "");
  return basename(trimmed.replace(/\\/g, "/"));
}

export class GitService {
  constructor(private readonly cwd: string) {}

  async status(): Promise<GitStatus> {
    const probe = await this.run(["rev-parse", "--show-toplevel"]);
    if (probe.code !== 0) {
      return { repo: false, ahead: 0, behind: 0, files: [] };
    }
    const result = await this.run(["status", "--porcelain=v2", "--branch", "-z"]);
    if (result.code !== 0) throw new Error(result.stderr.trim() || "git status failed");
    return parseGitStatus(result.stdout);
  }

  async diff(path: string, staged: boolean): Promise<string> {
    const args = ["diff", "--no-color", "--no-ext-diff", "-U3"];
    if (staged) args.push("--cached");
    args.push("--", path);
    const result = await this.run(args);
    if (result.code !== 0) throw new Error(result.stderr.trim() || "git diff failed");
    return result.stdout;
  }

  async stage(paths: string[]): Promise<GitStatus> {
    await this.mustRun(["add", "-A", "--", ...paths]);
    return this.status();
  }

  async unstage(paths: string[]): Promise<GitStatus> {
    await this.mustRun(["reset", "-q", "HEAD", "--", ...paths]);
    return this.status();
  }

  async commit(message: string): Promise<{ output: string; status: GitStatus }> {
    const text = message.trim();
    if (!text) throw new Error("Commit message is empty");
    const output = await this.mustRun(["commit", "-m", text]);
    return { output: output.trim(), status: await this.status() };
  }

  async log(limit = 15): Promise<GitCommitEntry[]> {
    const result = await this.run([
      "log",
      `-n${limit}`,
      "--pretty=format:%h%x00%s%x00%an%x00%ar",
    ]);
    if (result.code !== 0) return [];
    return parseGitLog(result.stdout, limit);
  }

  async commitDetail(ref: string): Promise<GitCommitDetail> {
    const rev = ref.trim();
    if (!/^[0-9a-f]{4,40}$/i.test(rev)) throw new Error("Invalid commit hash.");
    const meta = await this.run([
      "show",
      "-s",
      "--no-color",
      "--format=%H%x00%h%x00%s%x00%an%x00%ae%x00%ar%x00%b",
      rev,
    ]);
    if (meta.code !== 0) throw new Error(meta.stderr.trim() || "git show failed");
    const [fullHash, shortHash, subject, author, email, when, body] = meta.stdout.split("\0");
    const numstat = await this.run(["show", "--numstat", "--format=", "--no-color", rev]);
    const patch = await this.run([
      "show",
      "--no-color",
      "--no-ext-diff",
      "--format=",
      "-U3",
      rev,
    ]);
    if (patch.code !== 0) throw new Error(patch.stderr.trim() || "git show --patch failed");
    return {
      hash: (shortHash ?? rev).trim(),
      fullHash: (fullHash ?? rev).trim(),
      subject: (subject ?? "").trim(),
      author: (author ?? "").trim(),
      email: email?.trim() || undefined,
      when: (when ?? "").trim(),
      body: body?.trim() || undefined,
      files: parseCommitNumstat(numstat.stdout),
      patch: patch.stdout,
    };
  }

  async init(): Promise<GitStatus> {
    await this.mustRun(["init", "-q"]);
    return this.status();
  }

  async branches(): Promise<string[]> {
    const result = await this.run([
      "for-each-ref",
      "--format=%(refname:short)",
      "--sort=-committerdate",
      "refs/heads",
    ]);
    if (result.code !== 0) return [];
    return result.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  }

  /**
   * Adds a linked worktree on a fresh branch and returns its path. The branch
   * defaults to `worktree/<slug>`; a name containing `/` is used verbatim so
   * `feat/login` stays a normal feature branch. Pass `branch` to check out an
   * existing local branch instead of creating one.
   */
  async addWorktree(
    parentDir: string,
    options: WorktreeAddOptions = {},
  ): Promise<{ path: string; branch: string }> {
    const root = (await this.mustRun(["rev-parse", "--show-toplevel"])).trim();
    if (options.branch?.trim()) {
      const branch = options.branch.trim();
      const branchExists = await this.run([
        "rev-parse",
        "--verify",
        "-q",
        `refs/heads/${branch}`,
      ]);
      if (branchExists.code !== 0) throw new Error(`Branch ${branch} does not exist.`);
      const folder = `${basename(root)}-${worktreeSlug(branch).replaceAll("/", "-")}`;
      const path = join(parentDir, folder);
      if (existsSync(path)) throw new Error(`Worktree folder already exists: ${path}`);
      await this.mustRun(["worktree", "add", path, branch]);
      return { path: await realpath(path), branch };
    }
    const branchProbe = await this.run(["symbolic-ref", "--short", "-q", "HEAD"]);
    if (branchProbe.code !== 0 || !branchProbe.stdout.trim()) {
      throw new Error("Cannot create a worktree from a detached HEAD.");
    }
    const slug = worktreeSlug(options.name ?? "");
    const branch = slug.includes("/") ? slug : `worktree/${slug}`;
    const exists = await this.run(["rev-parse", "--verify", "-q", `refs/heads/${branch}`]);
    if (exists.code === 0) {
      throw new Error(`Branch ${branch} already exists.`);
    }
    const path = join(parentDir, `${basename(root)}-${slug.replaceAll("/", "-")}`);
    if (existsSync(path)) {
      throw new Error(`Worktree folder already exists: ${path}`);
    }
    await this.mustRun(["worktree", "add", "-b", branch, path, "HEAD"]);
    return { path: await realpath(path), branch };
  }

  async listWorktrees(): Promise<WorktreeInfo[]> {
    const result = await this.run(["worktree", "list", "--porcelain"]);
    if (result.code !== 0) return [];
    const trees = parseWorktreeList(result.stdout);
    const self = await realpath(this.cwd).catch(() => resolve(this.cwd));
    return Promise.all(
      trees.map(async (tree) => {
        const path = await realpath(tree.path).catch(() => tree.path);
        // `git worktree remove` also refuses untracked files, so count them.
        const dirty = tree.prunable ? false : await this.isDirty(path, true);
        return { ...tree, path, dirty, current: resolve(path) === resolve(self) };
      }),
    );
  }

  /** Removes a linked worktree; the main checkout and the active folder are refused. */
  async removeWorktree(path: string, force = false): Promise<WorktreeInfo[]> {
    const target = await realpath(path).catch(() => resolve(path));
    const trees = await this.listWorktrees();
    const entry = trees.find((tree) => resolve(tree.path) === target);
    if (!entry) throw new Error("Not a linked worktree of this repository.");
    if (entry.main) throw new Error("The main worktree cannot be removed.");
    await this.mustRun(["worktree", "remove", ...(force ? ["--force"] : []), entry.path]);
    return this.listWorktrees();
  }

  /** Drops records whose folder disappeared or whose gitdir was deleted. */
  async pruneWorktrees(): Promise<WorktreeInfo[]> {
    await this.mustRun(["worktree", "prune", "-v"]);
    return this.listWorktrees();
  }

  async listSubmodules(): Promise<SubmoduleInfo[]> {
    const status = await this.run(["submodule", "status", "--recursive"], 60_000);
    if (status.code !== 0) return [];
    const entries = parseSubmoduleStatus(status.stdout);
    if (entries.length === 0) return [];
    const rootProbe = await this.run(["rev-parse", "--show-toplevel"]);
    if (rootProbe.code !== 0) return [];
    const root = rootProbe.stdout.trim();
    const config = await this.run([
      "config",
      "-f",
      ".gitmodules",
      "--get-regexp",
      "^submodule\\..*\\.(path|url|branch)$",
    ]);
    const declared: Map<string, { url?: string; branch?: string }> =
      config.code === 0 ? parseGitmodulesConfig(config.stdout) : new Map();
    return Promise.all(
      annotateSubmoduleTree(entries).map(async (entry) => {
        const extra = declared.get(entry.path);
        const dirty = entry.uninitialized
          ? false
          : await this.isDirty(join(root, entry.path));
        return {
          path: entry.path,
          url: extra?.url ?? "",
          branch: extra?.branch,
          sha: entry.sha,
          shortSha: entry.sha.slice(0, 7),
          depth: entry.depth,
          parent: entry.parent,
          nested: entry.nested,
          initialized: !entry.uninitialized,
          modified: entry.modified,
          conflict: entry.conflict,
          dirty,
          describe: entry.describe,
        } satisfies SubmoduleInfo;
      }),
    );
  }

  /** `submodule update --init --recursive`, for one path or the whole repo. */
  async updateSubmodules(paths?: string[]): Promise<SubmoduleInfo[]> {
    const args = ["submodule", "update", "--init", "--recursive"];
    const targets = (paths ?? []).map((path) => path.trim()).filter(Boolean);
    if (targets.length > 0) args.push("--", ...targets);
    await this.mustRun(args, 300_000);
    return this.listSubmodules();
  }

  /**
   * `submodule update --remote`: checks out each submodule's remote branch tip
   * instead of the recorded commit. The superproject index keeps the old sha,
   * so the move surfaces as a reviewable gitlink change.
   */
  async updateSubmodulesRemote(paths?: string[]): Promise<SubmoduleInfo[]> {
    const args = ["submodule", "update", "--remote", "--init", "--recursive"];
    const targets = (paths ?? []).map((path) => path.trim()).filter(Boolean);
    if (targets.length > 0) args.push("--", ...targets);
    await this.mustRun(args, 300_000);
    return this.listSubmodules();
  }

  async addSubmodule(options: SubmoduleAddOptions): Promise<SubmoduleInfo[]> {
    const url = options.url.trim();
    if (!url) throw new Error("Submodule URL is empty.");
    const target = (options.path?.trim() || submodulePathFromUrl(url)).replace(/\/+$/, "");
    if (!target || target.startsWith("/") || target.split("/").includes("..")) {
      throw new Error("Invalid submodule path.");
    }
    const args = ["submodule", "add"];
    if (options.branch?.trim()) args.push("-b", options.branch.trim());
    args.push(url, target);
    await this.mustRun(args, 300_000);
    return this.listSubmodules();
  }

  async syncSubmodules(): Promise<SubmoduleInfo[]> {
    await this.mustRun(["submodule", "sync", "--recursive"], 60_000);
    return this.listSubmodules();
  }

  /** True when changes exist; `untracked` decides whether `-uno` hides new files. */
  private async isDirty(path: string, untracked = false): Promise<boolean | undefined> {
    const args = ["-C", path, "status", "--porcelain"];
    if (!untracked) args.push("-uno");
    const result = await this.run(args, 8000);
    if (result.code !== 0) return undefined;
    return result.stdout.trim().length > 0;
  }

  private async mustRun(args: string[], timeout = 20_000): Promise<string> {
    const result = await this.run(args, timeout);
    if (result.code !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
    return result.stdout;
  }

  private async run(
    args: string[],
    timeout = 20_000,
  ): Promise<{ code: number; stdout: string; stderr: string }> {
    try {
      const { stdout, stderr } = await exec("git", args, {
        cwd: this.cwd,
        timeout,
        maxBuffer: 24 * 1024 * 1024,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      });
      return { code: 0, stdout, stderr };
    } catch (error) {
      const failure = error as { code?: number; stdout?: string; stderr?: string };
      return {
        code: typeof failure.code === "number" ? failure.code : 1,
        stdout: failure.stdout ?? "",
        stderr: failure.stderr ?? (error instanceof Error ? error.message : String(error)),
      };
    }
  }
}

/** Deterministic, path-safe worktree slug with a timestamp fallback. */
export function worktreeSlug(input: string, now = new Date()): string {
  const segments = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._/-]+/g, "-")
    .split("/")
    .filter(Boolean);
  const safe = segments.filter((segment) => !segment.startsWith("."));
  const cleaned = (safe.length === segments.length ? safe.join("/") : safe.join("-"))
    .replace(/-+/g, "-")
    .replace(/^[-/]+|[-/]+$/g, "")
    .slice(0, 48)
    .replace(/[-/]+$/, "");
  if (cleaned) return cleaned;
  const day = `${now.getMonth() + 1}${String(now.getDate()).padStart(2, "0")}`;
  const time = `${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
  return `task-${day}-${time}`;
}
