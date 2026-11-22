import { mkdirSync, mkdtempSync, readlinkSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureDataLink } from "./data-link";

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

  it("does nothing off macOS", () => {
    const result = ensureDataLink(dataRoot, { home, platform: "linux" });
    expect(result.created).toBe(false);
    expect(result.skipped).toBe("not-macos");
    expect(existsSync(join(home, ".wanderpilot"))).toBe(false);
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