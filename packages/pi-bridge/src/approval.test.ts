import { describe, expect, it } from "vitest";
import { approvalFor, resolveApproval } from "./approval";

const match = { rule: "recursive-delete", title: "Recursive delete", reason: "deletes a tree" };

describe("approval gate", () => {
  it("skips commands that are not dangerous or already allowed", () => {
    expect(approvalFor("ls -la", new Set())).toBeUndefined();
    expect(approvalFor("rm -rf build", new Set())?.rule).toBe("recursive-delete");
    expect(approvalFor("rm -rf build", new Set(["recursive-delete"]))).toBeUndefined();
  });

  it("allows, remembers or blocks based on the decision", () => {
    expect(resolveApproval("allow", match)).toEqual({ remember: false, block: undefined });
    expect(resolveApproval("allow-session", match)).toEqual({
      remember: true,
      block: undefined,
    });
    expect(resolveApproval("deny", match).block?.block).toBe(true);
  });
});
