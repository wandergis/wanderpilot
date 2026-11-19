import { describe, expect, it } from "vitest";
import { isActiveProject, projectRows } from "./tree.mjs";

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
