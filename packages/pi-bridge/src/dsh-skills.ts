/**
 * Reading SKILL.md files out of a dsh package.
 *
 * A dsh skill is a folder with a SKILL.md whose frontmatter carries the name and
 * description, plus whatever files the body references. Collecting them means
 * parsing that frontmatter and resolving the references, which has nothing to do
 * with the client-plugin path — hence its own file.
 */

import { existsSync } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import type { DshSkillAsset } from "./dsh-import-types";
import { slug } from "./dsh-shared";

/** Directories never worth walking into. */
const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", ".cache"]);

export async function collectSkills(root: string): Promise<DshSkillAsset[]> {
  if (!existsSync(root)) return [];
  const files = await walk(root, (path) => basename(path) === "SKILL.md", 4);
  const skills: DshSkillAsset[] = [];
  const seen = new Set<string>();
  for (const path of files) {
    const text = await readFile(path, "utf8").catch(() => "");
    if (!text.trim()) continue;
    const meta = parseFrontmatter(text);
    const name = slug(meta.name || basename(dirname(path)));
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const skillDir = dirname(path);
    skills.push({
      name,
      description: meta.description ?? "",
      path,
      assets: await referencedAssets(skillDir, text),
    });
  }
  return skills;
}

function parseFrontmatter(text: string): { name?: string; description?: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) return {};
  const result: { name?: string; description?: string } = {};
  for (const line of match[1]!.split(/\r?\n/)) {
    const field = /^(name|description):\s*(.*)$/.exec(line);
    if (!field) continue;
    const value = field[2]!.trim().replace(/^['"]|['"]$/g, "");
    if (value) result[field[1] as "name" | "description"] = value;
  }
  return result;
}

/**
 * SKILL.md bodies often point at package-level folders such as `kb/`. Copy
 * those folders next to the skill so the imported plugin remains self-contained.
 */
async function referencedAssets(skillDir: string, text: string): Promise<string[]> {
  const skillRoot = resolve(skillDir);
  const pkgRoot = findPackageRoot(skillRoot);
  if (!pkgRoot) return [];
  const assets = new Set<string>();
  for (const match of text.matchAll(/`([^`\n]{2,160})`/g)) {
    const raw = match[1]!.trim().replace(/[),.;:]+$/, "");
    if (!raw || /^(https?:|mailto:|@|\/|~)/.test(raw) || raw.includes("..")) continue;
    if (raw.includes(" ") && !raw.endsWith("/")) continue;
    const first = raw.split(/[/\\]/)[0]!;
    for (const candidate of [
      join(pkgRoot, raw),
      join(skillDir, raw),
      join(pkgRoot, first),
      join(skillDir, first),
    ]) {
      if (!existsSync(candidate)) continue;
      const resolved = resolve(candidate);
      if (resolved === skillRoot || resolved.startsWith(`${skillRoot}${sep}`)) break;
      assets.add(relative(pkgRoot, resolved));
      break;
    }
  }
  const sorted = [...assets].sort((left, right) => left.length - right.length);
  return sorted.filter(
    (asset) => !sorted.some((other) => other !== asset && asset.startsWith(`${other}${sep}`)),
  );
}

function findPackageRoot(start: string): string | undefined {
  let current = start;
  for (let depth = 0; depth < 6; depth += 1) {
    if (existsSync(join(current, "package.json"))) return current;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return undefined;
}

async function walk(
  root: string,
  match: (path: string) => boolean,
  depth: number,
): Promise<string[]> {
  if (depth < 0 || !existsSync(root)) return [];
  const info = await stat(root).catch(() => undefined);
  if (!info) return [];
  if (info.isFile()) return match(root) ? [root] : [];
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const result: string[] = [];
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory()) result.push(...(await walk(path, match, depth - 1)));
    else if (match(path)) result.push(path);
  }
  return result;
}
