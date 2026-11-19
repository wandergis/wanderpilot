import { describe, expect, it } from "vitest";
import { resolveRestoreSession } from "./session-restore";

const sessions = [{ id: "session-a" }, { id: "session-b" }];

describe("resolveRestoreSession", () => {
  it("reopens the saved session when it still exists", () => {
    expect(resolveRestoreSession("session-b", sessions)).toBe("session-b");
  });

  it("ignores a session that was deleted or belongs to another workspace", () => {
    expect(resolveRestoreSession("session-gone", sessions)).toBeUndefined();
  });

  it("stays on the fresh session on a first launch", () => {
    expect(resolveRestoreSession(undefined, sessions)).toBeUndefined();
  });
});
