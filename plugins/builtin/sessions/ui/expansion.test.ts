import { describe, expect, it } from "vitest";
import { isProjectOpen, projectKey, switchProject, toggleProject } from "./expansion.mjs";

const state = (entries: Array<[string, boolean]> = []) => new Map<string, boolean>(entries);

describe("session project disclosure", () => {
  it("treats trailing separators as the same project", () => {
    expect(projectKey("/work/a/")).toBe("/work/a");
    expect(projectKey("/")).toBe("/");
    const opened = toggleProject(state(), "/work/a/", { active: false });
    expect(isProjectOpen(opened, "/work/a")).toBe(true);
  });

  it("opens the active project and keeps the others collapsed by default", () => {
    expect(isProjectOpen(state(), "/work/a", { active: true })).toBe(true);
    expect(isProjectOpen(state(), "/work/b", { active: false })).toBe(false);
  });

  it("expands and collapses a project explicitly", () => {
    const opened = toggleProject(state(), "/work/b", { active: false });
    expect(isProjectOpen(opened, "/work/b")).toBe(true);
    const closed = toggleProject(opened, "/work/b", { active: false });
    expect(isProjectOpen(closed, "/work/b")).toBe(false);
  });

  it("keeps the project it leaves open when a session switch lands elsewhere", () => {
    let overrides = switchProject(state(), "", "/work/a");
    expect(isProjectOpen(overrides, "/work/a", { active: true })).toBe(true);

    overrides = switchProject(overrides, "/work/a", "/work/b");
    expect(isProjectOpen(overrides, "/work/a")).toBe(true);
    expect(isProjectOpen(overrides, "/work/b", { active: true })).toBe(true);

    overrides = switchProject(overrides, "/work/b", "/work/a");
    expect(isProjectOpen(overrides, "/work/a", { active: true })).toBe(true);
    expect(isProjectOpen(overrides, "/work/b")).toBe(true);
  });

  it("does not reopen a project the user collapsed on purpose", () => {
    let overrides = toggleProject(state(), "/work/a", { active: true });
    expect(isProjectOpen(overrides, "/work/a", { active: true })).toBe(false);

    overrides = switchProject(overrides, "/work/a", "/work/b");
    expect(isProjectOpen(overrides, "/work/a")).toBe(false);
    expect(isProjectOpen(overrides, "/work/b", { active: true })).toBe(true);

    // Coming back always reveals the project the user lands in.
    overrides = switchProject(overrides, "/work/b", "/work/a");
    expect(isProjectOpen(overrides, "/work/a", { active: true })).toBe(true);
  });

  it("forces every project open while searching", () => {
    const overrides = toggleProject(state(), "/work/b", { active: false });
    expect(isProjectOpen(overrides, "/work/b", { filtering: true })).toBe(true);
  });
});
