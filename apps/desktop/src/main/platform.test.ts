import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bundledGitPathDirs } from "./runtime";
import {
  defaultShell,
  resolveInside,
  pathDelimiter,
  shellCommand,
  whichCommand,
} from "./platform";

const win = "win32" as NodeJS.Platform;
const mac = "darwin" as NodeJS.Platform;

describe("pathDelimiter", () => {
  it("is ';' on Windows and ':' elsewhere", () => {
    expect(pathDelimiter(win)).toBe(";");
    expect(pathDelimiter(mac)).toBe(":");
    expect(pathDelimiter("linux")).toBe(":");
  });
});

describe("shellCommand", () => {
  it("uses COMSPEC on Windows", () => {
    const cmd = shellCommand("echo hi", win, { COMSPEC: "C:\\Windows\\system32\\cmd.exe" });
    expect(cmd.file).toBe("C:\\Windows\\system32\\cmd.exe");
    // /d skips AutoRun, /s keeps the quoting literal, /c runs and exits.
    expect(cmd.args).toEqual(["/d", "/s", "/c", "echo hi"]);
  });

  it("falls back to cmd.exe when COMSPEC is missing", () => {
    expect(shellCommand("x", win, {}).file).toBe("cmd.exe");
  });

  it("uses the login shell on POSIX, /bin/sh when SHELL is unset", () => {
    expect(shellCommand("x", mac, { SHELL: "/bin/zsh" })).toEqual({
      file: "/bin/zsh",
      args: ["-c", "x"],
    });
    expect(shellCommand("x", mac, {}).file).toBe("/bin/sh");
  });
});

describe("whichCommand", () => {
  it("asks `where` on Windows", () => {
    const cmd = whichCommand("node", win);
    expect(cmd.file).toBe("cmd.exe");
    expect(cmd.args).toEqual(["/d", "/s", "/c", 'where "node"']);
  });

  it("still uses `command -v` on POSIX", () => {
    expect(whichCommand("node", mac)).toEqual({
      file: "/bin/sh",
      args: ["-c", 'command -v "$1"', "_", "node"],
    });
  });

  it("quotes the command so a space cannot split it", () => {
    expect(whichCommand("some tool", win).args[3]).toBe('where "some tool"');
  });
});

describe("bundledGitPathDirs", () => {
  it("adds nothing on darwin, where bin/git is the wrapper", () => {
    // The sh wrapper exports GIT_EXEC_PATH and re-execs; bin/ is already on PATH.
    expect(bundledGitPathDirs("/app", true, mac)).toEqual([]);
  });

  it("puts dugite's cmd/ on PATH on windows", () => {
    // Without this the app ships a git nothing can find: there is no wrapper on
    // Windows, and runtime/ is not on PATH by default.
    expect(bundledGitPathDirs("/app", true, win)).toEqual([
      join("/app", "runtime", "git", "cmd"),
    ]);
  });

  it("points at resources/ in a source checkout", () => {
    expect(bundledGitPathDirs("/repo", false, win)).toEqual([
      join("/repo", "resources", "runtime", "git", "cmd"),
    ]);
  });
});

describe("resolveInside", () => {
  it("accepts a relative path under the root", () => {
    expect(resolveInside("/w/proj", "src/a.md", mac)).toBe("/w/proj/src/a.md");
  });

  it("accepts an absolute path under the root", () => {
    expect(resolveInside("/w/proj", "/w/proj/src/a.md", mac)).toBe("/w/proj/src/a.md");
  });

  it("accepts the root itself", () => {
    expect(resolveInside("/w/proj", ".", mac)).toBe("/w/proj");
  });

  it("rejects a path that walks out", () => {
    expect(resolveInside("/w/proj", "../other/a.md", mac)).toBeUndefined();
    expect(resolveInside("/w/proj", "/etc/passwd", mac)).toBeUndefined();
  });

  it("rejects a sibling whose name merely starts with the root's", () => {
    // The bug a string prefix check has: "/w/proj-evil" startsWith "/w/proj".
    expect(resolveInside("/w/proj", "/w/proj-evil/a.md", mac)).toBeUndefined();
  });

  it("works with Windows drive paths and backslashes", () => {
    expect(resolveInside("C:\\work\\proj", "src\\a.md", win)).toBe("C:\\work\\proj\\src\\a.md");
    // Same backslash-separated sibling trap: C:\work\proj-evil must not pass.
    expect(resolveInside("C:\\work\\proj", "C:\\work\\proj-evil\\a.md", win)).toBeUndefined();
    expect(resolveInside("C:\\work\\proj", "..\\other\\a.md", win)).toBeUndefined();
  });

  it("treats a drive-absolute path as absolute on Windows", () => {
    // With the old startsWith("/") test this was relative and got joined onto the
    // root, producing "C:\work\proj\C:\other\a.md".
    expect(resolveInside("C:\\work\\proj", "D:\\elsewhere\\a.md", win)).toBeUndefined();
  });

  it("returns undefined for an empty candidate", () => {
    expect(resolveInside("/w/proj", "", mac)).toBeUndefined();
  });
});

describe("defaultShell", () => {
  it("uses COMSPEC on Windows instead of a POSIX path that does not exist", () => {
    expect(defaultShell(win, { COMSPEC: "C:\\Windows\\system32\\cmd.exe" })).toBe(
      "C:\\Windows\\system32\\cmd.exe",
    );
    expect(defaultShell(win, {})).toBe("cmd.exe");
  });

  it("keeps zsh as the macOS default", () => {
    expect(defaultShell(mac, { SHELL: "/bin/bash" })).toBe("/bin/bash");
    expect(defaultShell(mac, {})).toBe("/bin/zsh");
  });

  it("falls back to bash on linux, where zsh is usually not installed", () => {
    // /bin/zsh on a stock Ubuntu does not exist, so the terminal would fail to
    // spawn on a machine that is otherwise fine.
    expect(defaultShell("linux", {})).toBe("/bin/bash");
    expect(defaultShell("linux", { SHELL: "/usr/bin/fish" })).toBe("/usr/bin/fish");
  });
});