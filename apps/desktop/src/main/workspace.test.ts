import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildProjects,
  forgetWorkspace,
  pruneWorkspaces,
  rememberWorkspace,
  resolveStartupWorkspace,
} from "./workspace";

describe("recent workspaces", () => {
  it("puts the newest workspace first and removes duplicates", () => {
    const first = ["/work/a", "/work/b"];
    const next = rememberWorkspace(first, "/work/b");
    expect(next).toEqual([resolve("/work/b"), resolve("/work/a")]);
  });

  it("keeps the sidebar order when a switch lands in an existing folder", () => {
    const first = ["/work/a", "/work/b", "/work/c"];
    const next = rememberWorkspace(first, "/work/c", { promote: false });
    expect(next).toEqual([resolve("/work/a"), resolve("/work/b"), resolve("/work/c")]);
  });

  it("still surfaces a folder that is not in the project list yet", () => {
    const next = rememberWorkspace(["/work/a"], "/work/new", { promote: false });
    expect(next).toEqual([resolve("/work/new"), resolve("/work/a")]);
  });

  it("resolves relative paths and caps the list", () => {
    const next = rememberWorkspace(["/w/1", "/w/2"], "./docs", { limit: 2 });
    expect(next).toEqual([resolve("./docs"), resolve("/w/1")]);
  });

  it("prunes missing and duplicate folders", () => {
    const next = pruneWorkspaces(["/w/keep", "/w/gone", "/w/keep"], (path) => path !== "/w/gone");
    expect(next).toEqual([resolve("/w/keep")]);
  });

  it("drops one project without touching its neighbours", () => {
    const next = forgetWorkspace(["/work/a", "/work/b", "/work/a"], "/work/a");
    expect(next).toEqual([resolve("/work/b")]);
    expect(forgetWorkspace(undefined, "/work/a")).toEqual([]);
  });
});

describe("project rows", () => {
  it("keeps recent order, marks the active folder and joins session stats", () => {
    const rows = buildProjects(
      ["/work/alpha", "/work/beta", "/work/gamma"],
      new Map([
        ["/work/alpha", { sessions: 3, latest: "2026-01-02T00:00:00.000Z" }],
        ["/work/beta", { sessions: 1 }],
      ]),
      "/work/beta",
    );
    expect(rows).toEqual([
      {
        path: "/work/alpha",
        name: "alpha",
        sessions: 3,
        latest: "2026-01-02T00:00:00.000Z",
        active: false,
      },
      { path: "/work/beta", name: "beta", sessions: 1, latest: undefined, active: true },
      { path: "/work/gamma", name: "gamma", sessions: 0, latest: undefined, active: false },
    ]);
  });

  it("uses a saved alias as the display name and falls back to the folder", () => {
    const rows = buildProjects(
      ["/work/alpha", "/work/beta"],
      new Map(),
      "/work/alpha",
      { "/work/alpha": "  工作台  ", "/work/beta": "   " },
    );
    expect(rows.map((row) => row.name)).toEqual(["工作台", "beta"]);
  });
});

describe("startup workspace", () => {
  it("prefers an explicit env cwd even when a saved workspace exists", () => {
    const next = resolveStartupWorkspace({
      envCwd: "/env/workspace",
      saved: "/saved/workspace",
      fallback: "/fallback",
      exists: () => true,
    });
    expect(next).toBe(resolve("/env/workspace"));
  });

  it("restores the saved workspace only when it still exists", () => {
    expect(
      resolveStartupWorkspace({
        saved: "/saved/workspace",
        fallback: "/fallback",
        exists: (path) => path === "/saved/workspace",
      }),
    ).toBe(resolve("/saved/workspace"));
    expect(
      resolveStartupWorkspace({
        saved: "/saved/gone",
        fallback: "/fallback",
        exists: () => false,
      }),
    ).toBe(resolve("/fallback"));
  });
});
