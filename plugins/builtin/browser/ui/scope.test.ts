import { describe, expect, it } from "vitest";
// @ts-expect-error plugin UI ships as plain ESM, outside the workspace tsconfig
import {
  browserSessionKey,
  browserWorkspaceError,
  sameWorkspace,
} from "./scope.mjs";

describe("browser session scoping", () => {
  it("scopes a conversation to its workspace", () => {
    expect(browserSessionKey("/work/alpha", "session-1")).toBe(
      "/work/alpha::session-1",
    );
  });

  it("never lets two projects share a session key", () => {
    const alpha = browserSessionKey("/work/alpha", "session-1");
    const beta = browserSessionKey("/work/beta", "session-1");
    expect(alpha).not.toBe(beta);
    // The bare id is the legacy key; scoped state must not read it back.
    expect(alpha).not.toBe("session-1");
  });

  it("keeps project scratch tabs apart", () => {
    expect(browserSessionKey("/work/alpha", "")).toBe("/work/alpha::scratch");
    expect(browserSessionKey("/work/beta", undefined)).not.toBe(
      browserSessionKey("/work/alpha", undefined),
    );
  });

  it("normalizes a trailing separator so a project keeps one bucket", () => {
    expect(browserSessionKey("/work/alpha/", "s1")).toBe(
      browserSessionKey("/work/alpha", "s1"),
    );
  });
});

describe("browser tool workspace guard", () => {
  it("accepts the project that owns the visible panel", () => {
    expect(sameWorkspace("/work/alpha", "/work/alpha")).toBe(true);
    expect(sameWorkspace("/work/alpha/", "/work/alpha")).toBe(true);
  });

  it("blocks a background project from driving another project's panel", () => {
    expect(sameWorkspace("/work/beta", "/work/alpha")).toBe(false);
    expect(browserWorkspaceError("/work/beta", "/work/alpha")).toContain(
      "Switch back to /work/alpha",
    );
  });

  it("ignores a missing workspace instead of failing closed on startup", () => {
    expect(sameWorkspace("", "/work/alpha")).toBe(false);
    expect(sameWorkspace(undefined, undefined)).toBe(false);
    expect(browserWorkspaceError("", "/work/alpha")).toBe("");
    expect(browserWorkspaceError("/work/alpha", "/work/alpha")).toBe("");
  });
});
