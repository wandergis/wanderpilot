import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_THEME_ID, parseWorkbenchTheme } from "@wanderpilot/plugin-api";

const themesDir = join(import.meta.dirname, "themes");
const curatedDir = join(themesDir, "curated");

const loadDir = async (dir: string, prefix = "") => {
  const files = (await readdir(dir)).filter((file) => file.endsWith(".json")).sort();
  return Promise.all(
    files.map(async (file) => {
      const raw = JSON.parse(await readFile(join(dir, file), "utf8"));
      return { file: `${prefix}${file}`, result: parseWorkbenchTheme(raw) };
    }),
  );
};

const loadThemes = async () => [
  ...(await loadDir(themesDir)),
  ...(await loadDir(curatedDir, "curated/")),
];

describe("builtin theme files", () => {
  it("parses every shipped theme", async () => {
    const themes = await loadThemes();
    expect(
      themes.filter(({ file }) => !file.startsWith("curated/")).map(({ file }) => file),
    ).toEqual([
      "carbon-ember.json",
      "dsh-cyber-green.json",
      "dsh-holo-parchment.json",
      "github-dark.json",
      "github-light.json",
      "paper-ink.json",
      "tidepool.json",
    ]);
    expect(themes.filter(({ file }) => file.startsWith("curated/"))).toHaveLength(18);
    for (const { file, result } of themes) {
      expect(result.errors, file).toEqual([]);
      expect(result.theme?.id, file).toBeTruthy();
    }
  });

  it("keeps the Codex GitHub accents and surfaces", async () => {
    const themes = Object.fromEntries(
      (await loadThemes()).map(({ result }) => [result.theme?.id, result.theme]),
    );
    expect(themes["github-light"]?.appearance).toBe("light");
    expect(themes["github-light"]?.colors).toMatchObject({
      canvas: "#ffffff",
      text: "#1f2328",
      accent: "#0969da",
      success: "#1a7f37",
      danger: "#cf222e",
    });
    expect(themes["github-dark"]?.appearance).toBe("dark");
    expect(themes["github-dark"]?.colors).toMatchObject({
      canvas: "#0d1117",
      text: "#e6edf3",
      accent: "#1f6feb",
      success: "#3fb950",
      danger: "#f85149",
    });
  });

  it("ships the declared default theme", async () => {
    const ids = (await loadThemes()).map(({ result }) => result.theme?.id);
    expect(ids).toContain(DEFAULT_THEME_ID);
  });
});
