import { describe, expect, it } from "vitest";
import { findConflicts, type ConflictParticipant } from "./conflict";

const participant = (overrides: Partial<ConflictParticipant> = {}): ConflictParticipant => ({
  sessionId: "a",
  sessionName: "Session A",
  cwd: "/repo",
  running: true,
  paths: ["src/app.ts"],
  ...overrides,
});

describe("findConflicts", () => {
  it("reports a file both running sessions touched in the same folder", () => {
    const conflicts = findConflicts(
      [
        participant(),
        participant({ sessionId: "b", sessionName: "Session B" }),
      ],
      42,
    );
    expect(conflicts).toEqual([
      {
        cwd: "/repo",
        path: "src/app.ts",
        sessionId: "a",
        sessionName: "Session A",
        otherSessionId: "b",
        otherSessionName: "Session B",
        at: 42,
      },
    ]);
  });

  it("ignores overlapping paths with distinct files", () => {
    const conflicts = findConflicts([
      participant(),
      participant({ sessionId: "b", paths: ["src/other.ts"] }),
    ]);
    expect(conflicts).toEqual([]);
  });

  it("ignores an idle session and a session in another folder", () => {
    expect(
      findConflicts([participant(), participant({ sessionId: "b", running: false })]),
    ).toEqual([]);
    expect(
      findConflicts([participant(), participant({ sessionId: "b", cwd: "/other" })]),
    ).toEqual([]);
  });

  it("dedupes a path repeated inside one session", () => {
    const conflicts = findConflicts([
      participant({ paths: ["src/app.ts", "src/app.ts"] }),
      participant({ sessionId: "b" }),
    ]);
    expect(conflicts).toHaveLength(1);
  });
});
