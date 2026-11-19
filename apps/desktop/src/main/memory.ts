import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  composeMemoryBlock,
  createMemoryId,
  MEMORY_MAX_ENTRIES,
  parseMemory,
  serializeMemory,
  type MemoryAddInput,
  type MemoryCandidate,
  type MemoryEntry,
  type MemoryInjection,
  type MemoryProjectGroup,
  type MemoryProjectsSnapshot,
  type MemoryScope,
  type MemorySnapshot,
  type MemoryUpdateInput,
} from "@pi-workbench/plugin-api";

const MAX_TEXT = 2_000;

function cleanText(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
}

/** Dedupe key: case, whitespace and trailing punctuation are not meaningful. */
function factKey(text: string): string {
  return cleanText(text).toLowerCase().replace(/[.!?;:,]+$/g, "");
}

/** A wiki card needs a heading; derive one when the writer did not supply it. */
function deriveTitle(text: string): string {
  const words = cleanText(text).split(" ").slice(0, 9).join(" ");
  return (words || cleanText(text)).slice(0, 80);
}

function slugFor(path: string): string {
  const absolute = resolve(path);
  const name = basename(absolute)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  let hash = 0x811c9dc5;
  for (let index = 0; index < absolute.length; index += 1) {
    hash ^= absolute.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${name || "workspace"}-${(hash >>> 0).toString(36)}`;
}

/**
 * File-backed global and per-workspace memory. Facts are plain Markdown lines
 * so users can inspect or hand-edit them without a migration step.
 */
export class MemoryStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly rootDir: string) {}

  globalPath(): string {
    return join(this.rootDir, "global.md");
  }

  projectPath(workspace: string): string {
    return join(this.rootDir, "projects", `${slugFor(workspace)}.md`);
  }

  async snapshot(
    workspace: string,
    injection: MemoryInjection,
    autoCapture = true,
  ): Promise<MemorySnapshot> {
    return this.run(async () => {
      const [global, project] = await Promise.all([
        this.read("global", this.globalPath()),
        this.read("project", this.projectPath(workspace)),
      ]);
      return { global, project, projectPath: resolve(workspace), injection, autoCapture };
    });
  }

  /** Memories for every project currently shown in the sidebar. */
  async projects(
    workspaces: string[],
    currentPath: string,
    autoCapture = true,
  ): Promise<MemoryProjectsSnapshot> {
    return this.run(async () => {
      const current = resolve(currentPath);
      const global = await this.read("global", this.globalPath());
      const seen = new Set<string>();
      const projects: MemoryProjectGroup[] = [];
      for (const workspace of workspaces) {
        const path = resolve(workspace);
        if (seen.has(path)) continue;
        seen.add(path);
        projects.push({
          path,
          name: basename(path),
          entries: await this.read("project", this.projectPath(path)),
          current: path === current,
        });
      }
      return { global, projects, currentPath: current, autoCapture };
    });
  }

  async add(
    input: MemoryAddInput,
    workspace: string,
    injection: MemoryInjection,
    autoCapture = true,
  ): Promise<MemorySnapshot> {
    await this.run(async () => {
      const text = cleanText(input.text);
      if (!text) throw new Error("Memory text is empty.");
      const path = this.pathFor(input.scope, workspace);
      const entries = await this.read(input.scope, path);
      const key = factKey(text);
      if (entries.some((entry) => factKey(entry.text) === key)) return;
      const now = Date.now();
      entries.push({
        id: createMemoryId(now),
        scope: input.scope,
        text,
        title: input.title ? cleanText(input.title).slice(0, 120) : deriveTitle(text),
        category: input.category,
        source: input.source ?? "manual",
        createdAt: now,
        updatedAt: now,
      });
      await this.write(path, entries.slice(-MEMORY_MAX_ENTRIES));
    });
    return this.snapshot(workspace, injection, autoCapture);
  }

  /**
   * Writes extractor candidates in one pass. Both scopes are read once so an
   * auto capture can never interleave with itself across two files.
   */
  async addMany(
    candidates: MemoryCandidate[],
    workspace: string,
    injection: MemoryInjection,
    autoCapture = true,
  ): Promise<MemorySnapshot> {
    await this.run(async () => {
      const now = Date.now();
      for (const scope of ["global", "project"] as const) {
        const scoped = candidates.filter((candidate) => candidate.scope === scope);
        if (scoped.length === 0) continue;
        const path = this.pathFor(scope, workspace);
        const entries = await this.read(scope, path);
        const seen = new Set(entries.map((entry) => factKey(entry.text)));
        let added = 0;
        for (const candidate of scoped) {
          const text = cleanText(candidate.text);
          const key = factKey(text);
          if (!text || seen.has(key)) continue;
          seen.add(key);
          entries.push({
            id: createMemoryId(now + added),
            scope,
            text,
            title: candidate.title ? cleanText(candidate.title).slice(0, 120) : deriveTitle(text),
            category: candidate.category,
            source: "auto",
            createdAt: now,
            updatedAt: now,
          });
          added += 1;
        }
        if (added > 0) await this.write(path, entries.slice(-MEMORY_MAX_ENTRIES));
      }
    });
    return this.snapshot(workspace, injection, autoCapture);
  }

  async update(
    scope: MemoryScope,
    id: string,
    patch: MemoryUpdateInput,
    workspace: string,
    injection: MemoryInjection,
    autoCapture = true,
  ): Promise<MemorySnapshot> {
    await this.run(async () => {
      const path = this.pathFor(scope, workspace);
      const entries = await this.read(scope, path);
      const text = typeof patch.text === "string" ? cleanText(patch.text) : undefined;
      // Clearing the body deletes the entry, matching the old behaviour.
      const next =
        text === ""
          ? entries.filter((entry) => entry.id !== id)
          : entries.map((entry) => {
              if (entry.id !== id) return entry;
              const changed: MemoryEntry = { ...entry, updatedAt: Date.now() };
              if (text) changed.text = text;
              if (patch.title !== undefined) {
                const title = cleanText(patch.title).slice(0, 120);
                if (title) changed.title = title;
                else delete changed.title;
              }
              if (patch.category !== undefined) {
                if (patch.category) changed.category = patch.category;
                else delete changed.category;
              }
              return changed;
            });
      await this.write(path, next);
    });
    return this.snapshot(workspace, injection, autoCapture);
  }

  async remove(
    scope: MemoryScope,
    id: string,
    workspace: string,
    injection: MemoryInjection,
    autoCapture = true,
  ): Promise<MemorySnapshot> {
    await this.run(async () => {
      const path = this.pathFor(scope, workspace);
      const entries = await this.read(scope, path);
      await this.write(
        path,
        entries.filter((entry) => entry.id !== id),
      );
    });
    return this.snapshot(workspace, injection, autoCapture);
  }

  async clear(
    scope: MemoryScope,
    workspace: string,
    injection: MemoryInjection,
    autoCapture = true,
  ): Promise<MemorySnapshot> {
    await this.run(async () => this.write(this.pathFor(scope, workspace), []));
    return this.snapshot(workspace, injection, autoCapture);
  }

  async promptBlock(workspace: string, injection: MemoryInjection): Promise<string> {
    return this.run(async () => {
      const global = await this.read("global", this.globalPath());
      const project = injection.project
        ? await this.read("project", this.projectPath(workspace))
        : [];
      return composeMemoryBlock({ global, project, projectPath: resolve(workspace), injection });
    });
  }

  private pathFor(scope: MemoryScope, workspace: string): string {
    return scope === "global" ? this.globalPath() : this.projectPath(workspace);
  }

  private async read(scope: MemoryScope, path: string): Promise<MemoryEntry[]> {
    if (!existsSync(path)) return [];
    const content = await readFile(path, "utf8");
    return parseMemory(content, scope);
  }

  private async write(path: string, entries: MemoryEntry[]): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, serializeMemory(entries), "utf8");
  }

  /** Serializes mutations so two quick edits never lose one side of the write. */
  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}
