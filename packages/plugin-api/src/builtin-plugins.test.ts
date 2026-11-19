import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { validateManifest } from "./manifest";
import { parsePluginNls } from "./nls";

const builtinDir = resolve(import.meta.dirname, "..", "..", "..", "plugins", "builtin");

function placeholders(value: unknown, found = new Set<string>()): Set<string> {
  if (typeof value === "string") {
    const match = /^%([A-Za-z0-9_.-]+)%$/.exec(value);
    if (match?.[1]) found.add(match[1]);
  } else if (Array.isArray(value)) {
    for (const item of value) placeholders(item, found);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) placeholders(item, found);
  }
  return found;
}

/**
 * Guards the shipped plugins: every directory must carry a valid manifest and
 * every declared skill must resolve to a SKILL.md with frontmatter. Manifest
 * placeholders must resolve through a sibling plugin.nls.json in both locales,
 * otherwise the packaged plugin list shows raw `%key%` text.
 */
describe("builtin plugins", () => {
  it("ship valid manifests and skill files", async () => {
    const entries = await readdir(builtinDir, { withFileTypes: true });
    const pluginDirs = entries.filter((entry) => entry.isDirectory());
    expect(pluginDirs.length).toBeGreaterThan(10);

    for (const dir of pluginDirs) {
      const root = join(builtinDir, dir.name);
      const manifestPath = join(root, "plugin.json");
      if (!existsSync(manifestPath)) continue;
      const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
      const result = validateManifest(manifest);
      expect(result.errors, `${dir.name} manifest`).toEqual([]);
      expect(result.ok).toBe(true);

      const keys = placeholders(manifest);
      if (keys.size > 0) {
        const nlsPath = join(root, "plugin.nls.json");
        expect(existsSync(nlsPath), `${dir.name}: plugin.nls.json`).toBe(true);
        const nls = parsePluginNls(JSON.parse(await readFile(nlsPath, "utf8")));
        for (const locale of ["en", "zh-CN"] as const) {
          for (const key of keys) {
            expect(nls?.[locale]?.[key], `${dir.name}: ${locale} "${key}"`).toBeTruthy();
          }
        }
      }

      for (const relative of result.manifest?.contributes.skills ?? []) {
        const skillRoot = join(root, relative);
        expect(existsSync(skillRoot), `${dir.name}: skills path ${relative}`).toBe(true);
        const skillDirs = await readdir(skillRoot, { withFileTypes: true });
        const files = await Promise.all(
          skillDirs
            .filter((entry) => entry.isDirectory())
            .map(async (entry) => {
              const file = join(skillRoot, entry.name, "SKILL.md");
              return { name: entry.name, file, content: existsSync(file) ? await readFile(file, "utf8") : "" };
            }),
        );
        for (const skill of files) {
          expect(skill.content, `${dir.name}/${skill.name}: SKILL.md`).toMatch(
            /^---\n[\s\S]*?name:\s*\S+/,
          );
          expect(skill.content).toMatch(/description:\s*\S+/);
        }
      }
    }
  });
});
