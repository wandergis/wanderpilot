import { describe, expect, it } from "vitest";
import {
  archiveExtension,
  archiveFormat,
  binaryPathInArchive,
  duckdbExtensionPlatform,
  duckdbWrapperKind,
  exeSuffix,
  gitLayout,
  npmLayout,
  npmTargetDir,
  resolveTarget,
  unavailableTools,
  unsupportedReason,
} from "./tool-targets.mjs";

/**
 * These cover the Windows branches, which cannot be reached by running the fetch
 * script on this machine. Every expectation here was checked against the real
 * release assets (HTTP status per URL), so a failure means either the naming
 * changed upstream or the table drifted.
 */

const win = "win32";
const mac = "darwin";

describe("TARGETS", () => {
  it("names a darwin target for both arches", () => {
    expect(resolveTarget(mac, "arm64").rg).toBe("aarch64-apple-darwin");
    expect(resolveTarget(mac, "x64").rg).toBe("x86_64-apple-darwin");
  });

  it("names a windows x64 target using each project's own spelling", () => {
    const target = resolveTarget(win, "x64");
    // Three different conventions for the same machine, all verified 200:
    expect(target.rg).toBe("x86_64-pc-windows-msvc"); // Rust triple
    expect(target.fd).toBe("x86_64-pc-windows-msvc");
    expect(target.node).toBe("win-x64"); // node's own
    expect(target.git).toBe("Windows-x64"); // dugite
    expect(target.duckdb).toBe("windows-amd64"); // duckdb says amd64
  });

  it("marks ripgrep as unavailable on windows arm64 rather than inventing a name", () => {
    // ripgrep 14.1.1 publishes no arm64 Windows build; all candidates 404.
    expect(resolveTarget(win, "arm64").rg).toBeNull();
  });

  it("names a linux target for both arches", () => {
    const x64 = resolveTarget("linux", "x64");
    // dugite calls it Ubuntu, not Linux — `Linux-x64` 404s.
    expect(x64.git).toBe("Ubuntu-x64");
    expect(x64.duckdb).toBe("linux-amd64");
    expect(resolveTarget("linux", "arm64").git).toBe("Ubuntu-arm64");
  });

  it("prefers musl where it exists, because the binary must not care about glibc", () => {
    expect(resolveTarget("linux", "x64").rg).toMatch(/musl$/);
    expect(resolveTarget("linux", "x64").fd).toMatch(/musl$/);
    expect(resolveTarget("linux", "arm64").fd).toMatch(/musl$/);
    // ripgrep publishes no arm64 musl build, so that one has to be gnu.
    expect(resolveTarget("linux", "arm64").rg).toBe("aarch64-unknown-linux-gnu");
  });

  it("has no entry at all for an unhandled platform", () => {
    expect(resolveTarget("freebsd", "x64")).toBeNull();
  });
});

describe("unsupportedReason", () => {
  it("is null for every platform that can be built", () => {
    expect(unsupportedReason(mac, "arm64")).toBeNull();
    expect(unsupportedReason(mac, "x64")).toBeNull();
    expect(unsupportedReason(win, "x64")).toBeNull();
    expect(unsupportedReason("linux", "x64")).toBeNull();
    expect(unsupportedReason("linux", "arm64")).toBeNull();
  });

  it("distinguishes a missing platform from a missing release", () => {
    expect(unsupportedReason("freebsd", "x64")).toMatch(/no freebsd\/x64 entry/);
    expect(unsupportedReason(win, "arm64")).toMatch(/no win32\/arm64 release of rg/);
  });

  it("does not report a filled-in entry as blocked", () => {
    for (const [platform, arches] of [
      [mac, ["arm64", "x64"]],
      [win, ["x64"]],
      ["linux", ["arm64", "x64"]],
    ]) {
      for (const arch of arches) {
        expect(unsupportedReason(platform, arch)).toBeNull();
      }
    }
  });
});

describe("unavailableTools", () => {
  it("lists only ripgrep for windows arm64", () => {
    expect(unavailableTools(win, "arm64")).toEqual(["rg"]);
  });

  it("is empty when every tool resolves", () => {
    expect(unavailableTools(win, "x64")).toEqual([]);
    expect(unavailableTools(mac, "arm64")).toEqual([]);
  });
});

describe("archive format", () => {
  it("is tar.gz on darwin and zip on windows", () => {
    expect(archiveFormat(mac)).toBe("tar.gz");
    expect(archiveExtension(mac)).toBe(".tar.gz");
    expect(archiveFormat(win)).toBe("zip");
    expect(archiveExtension(win)).toBe(".zip");
  });
});

describe("exeSuffix", () => {
  it("adds .exe only on windows", () => {
    expect(exeSuffix(win)).toBe(".exe");
    expect(exeSuffix(mac)).toBe("");
  });
});

describe("binaryPathInArchive", () => {
  it("finds the darwin layout", () => {
    expect(binaryPathInArchive(mac, "rg")).toBe("rg");
    expect(binaryPathInArchive(mac, "node")).toBe("bin/node");
    expect(binaryPathInArchive(mac, "git")).toBe("bin/git");
  });

  it("puts node at the archive root on windows, with no bin/", () => {
    // node-v24.22.3-win-x64/node.exe — structurally different, not just a suffix.
    expect(binaryPathInArchive(win, "node")).toBe("node.exe");
    expect(binaryPathInArchive(win, "rg")).toBe("rg.exe");
    expect(binaryPathInArchive(win, "fd")).toBe("fd.exe");
    expect(binaryPathInArchive(win, "duckdb")).toBe("duckdb.exe");
    expect(binaryPathInArchive(win, "git")).toBe("cmd/git.exe");
  });
});

describe("npm layout", () => {
  it("uses .cmd shims and a root node_modules on windows", () => {
    const layout = npmLayout(win);
    expect(layout.shims).toEqual(["npm.cmd", "npx.cmd"]);
    expect(layout.nodeModules).toBe("node_modules");
    expect(npmTargetDir(win)).toBe("node_modules");
  });

  it("keeps the symlink shims and lib/node_modules on darwin", () => {
    const layout = npmLayout(mac);
    expect(layout.shims).toEqual(["npm", "npx"]);
    expect(layout.nodeModules).toBe("lib/node_modules");
    expect(npmTargetDir(mac)).toBe("lib/node_modules");
  });
});

describe("gitLayout", () => {
  it("uses the dugite darwin tree and needs a wrapper", () => {
    const layout = gitLayout(mac);
    expect(layout.binary).toBe("bin/git");
    expect(layout.execPath).toBe("libexec/git-core");
    expect(layout.needsWrapper).toBe(true);
  });

  it("uses cmd/git.exe under a ucrt64 tree on windows, with no wrapper", () => {
    // dugite's Windows archive is cmd/ + ucrt64/ + usr/ + etc/ — there is no
    // bin/git and no libexec at the root. cmd/git.exe resolves its own paths.
    const layout = gitLayout(win);
    expect(layout.binary).toBe("cmd/git.exe");
    expect(layout.execPath).toBe("ucrt64/libexec/git-core");
    expect(layout.configSystem).toBe("ucrt64/etc/gitconfig");
    expect(layout.needsWrapper).toBe(false);
  });
});

describe("duckdbWrapperKind", () => {
  it("uses a sh script on darwin, where /bin/sh exists", () => {
    expect(duckdbWrapperKind(mac)).toBe("sh");
    expect(duckdbWrapperKind("linux")).toBe("sh");
  });

  it("uses a .cmd batch file on windows", () => {
    // Every platform needs a wrapper: it is the only thing that loads the
    // bundled extensions. Leaving Windows without one shipped a duckdb that ran
    // but could not open s3:// or GeoParquet.
    expect(duckdbWrapperKind(win)).toBe("cmd");
  });
});

describe("duckdbExtensionPlatform", () => {
  it("spells each OS the way DuckDB does", () => {
    expect(duckdbExtensionPlatform(mac, "arm64")).toBe("osx_arm64");
    expect(duckdbExtensionPlatform(mac, "x64")).toBe("osx_amd64");
    // DuckDB says amd64 where node says x64 — the extension URLs only serve this.
    expect(duckdbExtensionPlatform(win, "x64")).toBe("windows_amd64");
    expect(duckdbExtensionPlatform(win, "arm64")).toBe("windows_arm64");
  });
});