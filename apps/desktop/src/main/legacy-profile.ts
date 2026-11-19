import { cpSync, existsSync, readdirSync, renameSync, rmSync } from "node:fs";

export interface AdoptDeps {
  exists: (path: string) => boolean;
  isEmpty: (path: string) => boolean;
  move: (from: string, to: string) => void;
}

export const adoptDeps: AdoptDeps = {
  exists: existsSync,
  isEmpty: (path) => readdirSync(path).length === 0,
  move: (from, to) => {
    try {
      renameSync(from, to);
    } catch {
      // Different volumes: copy then drop the source, mirroring a rename.
      cpSync(from, to, { recursive: true });
      rmSync(from, { recursive: true, force: true });
    }
  },
};

/**
 * Takes over the profile folder written by a previous product name.
 *
 * Renaming the app changes `app.getPath("userData")`, which silently moves every session and
 * setting to a new folder. When the new location has no profile yet, the old one is adopted
 * instead of starting empty.
 */
export function adoptLegacyProfile(
  target: string,
  legacy: string,
  deps: AdoptDeps = adoptDeps,
): boolean {
  if (target === legacy) return false;
  if (deps.exists(target) && !deps.isEmpty(target)) return false;
  if (!deps.exists(legacy)) return false;
  deps.move(legacy, target);
  return true;
}
