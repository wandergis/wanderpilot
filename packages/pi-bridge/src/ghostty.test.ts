import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ghosttyThemeDirs,
  ghosttyThemeToWorkbench,
  parseHerdrTheme,
  parseGhosttyTheme,
  scanGhosttyThemes,
} from "./ghostty";

const cleanups: string[] = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const tempDir = async () => {
  const dir = await mkdtemp(join(tmpdir(), "ghostty-theme-"));
  cleanups.push(dir);
  return dir;
};

const DARK = `# night
background = #101216
foreground = #d7dce5
selection-background = #2b3340
cursor-color = #8ab4ff
palette = 0=#010203
palette = 1=#ff5f5f
palette = 2=#5fd75f
palette = 3=#e5c07b
palette = 4=#61afef
palette = 5=#c678dd
palette = 6=#56b6c2
palette = 7=#c8ccd4
`;

describe("ghostty theme files", () => {
  it("reads background, foreground, selection and palette slots", () => {
    const palette = parseGhosttyTheme("Night", DARK);
    expect(palette).toMatchObject({
      name: "Night",
      background: "#101216",
      foreground: "#d7dce5",
      selection: "#2b3340",
      cursor: "#8ab4ff",
    });
    expect(palette?.ansi[0]).toBe("#010203");
    expect(palette?.ansi[4]).toBe("#61afef");
    expect(palette?.ansi[15]).toBe("#ffffff");
  });

  it("fills a missing selection and rejects files without bg/fg", () => {
    const palette = parseGhosttyTheme("NoSelection", "background=#000000\nforeground=#ffffff\n");
    expect(palette?.selection).toMatch(/^#[0-9a-f]{6}$/);
    expect(parseGhosttyTheme("Broken", "background=#000000\n")).toBeUndefined();
  });

  it("turns a dark palette into workbench tokens", () => {
    const theme = ghosttyThemeToWorkbench(parseGhosttyTheme("Night", DARK)!);
    expect(theme.id).toBe("ghostty-night");
    expect(theme.source).toBe("ghostty");
    expect(theme.appearance).toBe("dark");
    expect(theme.colors.canvas).toBe("#101216");
    expect(theme.colors.text).toBe("#d7dce5");
    expect(theme.colors.accent).toBe("#61afef");
    expect(theme.colors.danger).toBe("#ff5f5f");
    expect(theme.colors.success).toBe("#5fd75f");
    expect(theme.typography).toBeUndefined();
  });

  it("detects light backgrounds", () => {
    const theme = ghosttyThemeToWorkbench(
      parseGhosttyTheme("Day", "background=#fbfbfb\nforeground=#202124\n")!,
    );
    expect(theme.appearance).toBe("light");
    // ANSI black must not leak into the code surface of a light palette.
    expect(theme.colors.codeBg).not.toBe("#000000");
    expect(theme.colors.shadow).toContain("rgba");
  });

  it("reads herdr's cached JSON palettes", () => {
    const palette = parseHerdrTheme(
      "Synthwave",
      JSON.stringify({
        background: "#000000",
        foreground: "#dad9c7",
        selection: "#19cde6",
        cursor: "#19cde6",
        ansi: ["#000000", "#f6188f"],
      }),
    );
    expect(palette).toMatchObject({
      background: "#000000",
      foreground: "#dad9c7",
      selection: "#19cde6",
    });
    expect(palette?.ansi[1]).toBe("#f6188f");
    expect(palette?.ansi[15]).toBe("#ffffff");
    expect(parseHerdrTheme("Broken", "{}")).toBeUndefined();
  });

  it("scans directories, lets earlier folders win and sorts by name", async () => {
    const user = await tempDir();
    const bundled = await tempDir();
    await writeFile(join(user, "Solarized"), DARK);
    await writeFile(join(bundled, "Solarized"), DARK.replace("#101216", "#000000"));
    await writeFile(join(bundled, "Amber"), DARK);
    await writeFile(
      join(bundled, "Curated.json"),
      JSON.stringify({ background: "#000000", foreground: "#ffffff" }),
    );
    await writeFile(join(bundled, "notes.txt"), "not a theme");
    await mkdir(join(bundled, "nested"));
    const themes = await scanGhosttyThemes({ dirs: [user, bundled] });
    expect(themes.map((theme) => theme.name)).toEqual(["Amber", "Curated", "Solarized"]);
    expect(themes.find((theme) => theme.name === "Solarized")?.colors.canvas).toBe("#101216");
  });

  it("orders ghostty, user and app theme folders", () => {
    const dirs = ghosttyThemeDirs({
      home: "/Users/demo",
      platform: "darwin",
      env: { GHOSTTY_RESOURCES_DIR: "/opt/ghostty", XDG_DATA_DIRS: "/usr/share" },
    });
    expect(dirs[0]).toBe("/opt/ghostty/themes");
    expect(dirs[1]).toBe("/Users/demo/.config/herdr-app/themes");
    expect(dirs).toContain("/Users/demo/.config/ghostty/themes");
    expect(dirs).toContain("/Applications/Ghostty.app/Contents/Resources/ghostty/themes");
    expect(dirs).toContain("/usr/share/ghostty/themes");
  });
});
