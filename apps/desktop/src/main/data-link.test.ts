import { mkdirSync, mkdtempSync, readlinkSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureDataLink, sameLinkTarget } from "./data-link";

describe("ensureDataLink", () => {
  let home: string;
  let dataRoot: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "wp-link-"));
    dataRoot = join(home, "Library", "Application Support", "WanderPilot");
    mkdirSync(dataRoot, { recursive: true });
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it("creates the link on first run", () => {
    const result = ensureDataLink(dataRoot, { home, platform: "darwin" });
    expect(result.created).toBe(true);
    expect(readlinkSync(join(home, ".wanderpilot"))).toBe(dataRoot);
  });

  it("leaves an existing correct link untouched", () => {
    ensureDataLink(dataRoot, { home, platform: "darwin" });
    const second = ensureDataLink(dataRoot, { home, platform: "darwin" });
    expect(second.created).toBe(false);
    expect(second.skipped).toBeUndefined();
  });

  it("refuses to clobber a real directory the user owns", () => {
    // The case that matters: someone already has ~/.wanderpilot for their own
    // purposes, or a stale copy from a previous install.
    const occupied = join(home, ".wanderpilot");
    mkdirSync(occupied);
    writeFileSync(join(occupied, "mine.txt"), "keep me");

    const result = ensureDataLink(dataRoot, { home, platform: "darwin" });

    expect(result.created).toBe(false);
    expect(result.skipped).toBe("occupied");
    expect(existsSync(join(occupied, "mine.txt"))).toBe(true);
  });

  it("refuses to clobber a real file at that path", () => {
    writeFileSync(join(home, ".wanderpilot"), "somebody's notes");
    const result = ensureDataLink(dataRoot, { home, platform: "darwin" });
    expect(result.skipped).toBe("occupied");
  });

  it("re-points a stale link", () => {
    const moved = join(home, "elsewhere");
    mkdirSync(moved);
    ensureDataLink(moved, { home, platform: "darwin" });

    const result = ensureDataLink(dataRoot, { home, platform: "darwin" });

    expect(result.created).toBe(true);
    expect(readlinkSync(join(home, ".wanderpilot"))).toBe(dataRoot);
  });

  it("creates the link on linux", () => {
    // `~/.name` is the native spelling there, and `ln -s` needs no privileges.
    const result = ensureDataLink(dataRoot, { home, platform: "linux" });
    expect(result.created).toBe(true);
    expect(readlinkSync(join(home, ".wanderpilot"))).toBe(dataRoot);
  });

  it("creates the link on windows", () => {
    // A junction, not a file symlink: the latter needs Administrator or Developer
    // Mode. Node maps `"junction"` to an ordinary directory symlink off Windows,
    // so this runs here and the type argument is what is being checked.
    const result = ensureDataLink(dataRoot, { home, platform: "win32" });
    expect(result.created).toBe(true);
    expect(readlinkSync(join(home, ".wanderpilot"))).toBe(dataRoot);
  });

  it("does not create a link to itself", () => {
    // A dev run with WANDERPILOT_DATA_DIR pointing at ~/.wanderpilot would
    // otherwise make the link point at the link.
    const self = join(home, ".wanderpilot");
    const result = ensureDataLink(self, { home, platform: "darwin" });
    expect(result.skipped).toBe("same-place");
    expect(existsSync(self)).toBe(false);
  });
});
describe("sameLinkTarget", () => {
  const win = "win32" as NodeJS.Platform;
  const mac = "darwin" as NodeJS.Platform;

  it("matches a plain path", () => {
    expect(sameLinkTarget("/a/b", "/a/b", mac)).toBe(true);
    expect(sameLinkTarget("/a/b", "/a/c", mac)).toBe(false);
  });

  it("ignores a trailing separator", () => {
    expect(sameLinkTarget("/a/b/", "/a/b", mac)).toBe(true);
    expect(sameLinkTarget("C:\\a\\b\\", "C:\\a\\b", win)).toBe(true);
  });

  it("strips the \\\\?\\ prefix a junction reports on windows", () => {
    // `lstat().isSymbolicLink()` is false for a junction, so the target has to be
    // compared — and that target carries this prefix. Without stripping it the
    // link never matches and gets rewritten on every launch.
    expect(sameLinkTarget("\\\\?\\C:\\Users\\x\\workbench", "C:\\Users\\x\\workbench", win)).toBe(
      true,
    );
  });

  it("compares windows paths case-insensitively", () => {
    // NTFS is, so `C:\Users\X` and `c:\users\x` are the same directory.
    expect(sameLinkTarget("C:\\Users\\X\\workbench", "c:\\users\\x\\workbench", win)).toBe(true);
    // …but the same two strings are different paths on macOS.
    expect(sameLinkTarget("/Users/X", "/users/x", mac)).toBe(false);
  });

  it("treats either separator as a separator on windows", () => {
    expect(sameLinkTarget("C:/Users/x/workbench", "C:\\Users\\x\\workbench", win)).toBe(true);
  });

  it("does not collapse different directories that differ only by case on posix", () => {
    expect(sameLinkTarget("/a/B", "/a/b", mac)).toBe(false);
  });
});
