import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { SkillOrigin } from "@pi-workbench/plugin-api";

/**
 * Classifies a skill by the root it was found under. Pi reports every local
 * skill as `source: "local"`, and it auto-discovers `~/.agents/skills` plus the
 * `.agents/skills` of the project and its ancestors, so the Skills page needs
 * the directory itself to tell those apart.
 */
export function skillOriginOf(
  baseDir: string,
  options: {
    cwd: string;
    profileDir: string;
    pluginRoots: string[];
    homeDir?: string;
  },
): SkillOrigin {
  const target = resolve(baseDir);
  const home = resolve(options.homeDir ?? homedir());
  if (isWithin(join(home, ".agents"), target)) return "shared";
  if (isWithin(resolve(options.profileDir), target)) return "profile";
  if (projectRoots(options.cwd, home).some((root) => isWithin(root, target))) return "project";
  if (options.pluginRoots.some((root) => isWithin(resolve(root), target))) return "plugin";
  // Anything else was declared in the app profile's settings (`skills` paths),
  // so it belongs to the app rather than a separate user-facing category.
  return "profile";
}

/** `.pi/skills` plus every project `.agents/skills`, never the home copy. */
function projectRoots(cwd: string, home: string): string[] {
  const homeAgents = join(home, ".agents", "skills");
  const roots = [join(resolve(cwd), ".pi")];
  let current = resolve(cwd);
  for (;;) {
    const agents = join(current, ".agents", "skills");
    if (agents !== homeAgents) roots.push(agents);
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return roots;
}

function isWithin(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}
