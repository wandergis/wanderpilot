import { describe, expect, it } from "vitest";
import { archivedDrawerRows, isActiveProject, projectOfSession, projectRows } from "./tree.mjs";

const sessions = [{ id: "pi-conversation" }];
const remote = new Map([["/work/other", [{ id: "other-conversation" }]]]);

describe("session tree rows", () => {
  it("paints the workspace list on the row matching cwd", () => {
    const rows = projectRows({
      path: "/work/pi",
      cwd: "/work/pi",
      sessions,
      sessionsPath: "/work/pi",
      remote,
    });
    expect(rows).toEqual(sessions);
  });

  it("never paints a newer session list under the previously active row", () => {
    // A refresh landed mid-switch: project rows still point at the folder the
    // user left, while cwd and the session list already belong to the target.
    const rows = projectRows({
      path: "/work/coding",
      cwd: "/work/pi",
      sessions,
      sessionsPath: "/work/pi",
      remote,
    });
    expect(rows).toEqual([]);
  });

  it("keeps cached lists scoped to their own project", () => {
    expect(
      projectRows({
        path: "/work/other",
        cwd: "/work/pi",
        sessions,
        sessionsPath: "/work/pi",
        remote,
      }),
    ).toEqual([{ id: "other-conversation" }]);
    expect(
      projectRows({
        path: "/work/third",
        cwd: "/work/pi",
        sessions,
        sessionsPath: "/work/pi",
        remote,
      }),
    ).toEqual([]);
  });

  it("treats trailing separators as the same project", () => {
    expect(isActiveProject("/work/pi/", "/work/pi")).toBe(true);
    expect(
      projectRows({
        path: "/work/pi/",
        cwd: "/work/pi",
        sessions,
        sessionsPath: "/work/pi/",
        remote,
      }),
    ).toEqual(sessions);
  });
});

describe("archived drawer rows", () => {
  const rows = [
    { id: "a", archived: true, name: "alpha", firstMessage: "alpha" },
    { id: "b", archived: false, name: "beta", firstMessage: "beta" },
    { id: "c", archived: true, name: "gamma", firstMessage: "gamma" },
  ];
  const all = () => true;

  it("collects archived sessions from every project into one list", () => {
    // The drawer is a single row at the foot of the column, so it cannot be
    // scoped to whichever folder happens to be active.
    expect(archivedDrawerRows(rows, all).map((r) => r.id)).toEqual(["a", "c"]);
  });

  it("applies the search filter so the count matches the rows shown", () => {
    const onlyAlpha = (s: { name: string }) => s.name.includes("alpha");
    expect(archivedDrawerRows(rows, onlyAlpha).map((r) => r.id)).toEqual(["a"]);
  });

  it("is empty when nothing is archived", () => {
    expect(archivedDrawerRows(rows.filter((r) => !r.archived), all)).toEqual([]);
  });
});

describe("projectOfSession", () => {
  const active = [{ id: "here" }];
  const remote = new Map([["/work/other", [{ id: "there" }]]]);

  it("credits the active project for a session in the workspace list", () => {
    expect(
      projectOfSession({
        id: "here",
        cwd: "/work/pi",
        sessions: active,
        sessionsPath: "/work/pi",
        remote,
      }),
    ).toBe("/work/pi");
  });

  it("credits another project for a session in its cached list", () => {
    // The archive drawer spans projects; a row under the last folder would
    // otherwise look like it belongs to that folder.
    expect(
      projectOfSession({
        id: "there",
        cwd: "/work/pi",
        sessions: active,
        sessionsPath: "/work/pi",
        remote,
      }),
    ).toBe("/work/other");
  });

  it("does not credit the active project when its list belongs to another folder", () => {
    // Mid-switch: cwd already points at /work/pi but the list is the previous
    // folder's. Claiming it would attach the row to the wrong heading.
    expect(
      projectOfSession({
        id: "here",
        cwd: "/work/pi",
        sessions: active,
        sessionsPath: "/work/old",
        remote,
      }),
    ).toBeUndefined();
  });

  it("returns undefined for a session nobody claims", () => {
    expect(
      projectOfSession({
        id: "ghost",
        cwd: "/work/pi",
        sessions: active,
        sessionsPath: "/work/pi",
        remote,
      }),
    ).toBeUndefined();
  });
});
