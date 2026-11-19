import { describe, expect, it } from "vitest";
import { hasLaterAssistantText, runIntentKind } from "./run-intent";

describe("runIntentKind", () => {
  it("labels a read-only batch as exploration", () => {
    expect(runIntentKind(["read", "grep", "read"])).toBe("exploring");
  });

  it("treats shell commands during exploration as part of gathering context", () => {
    expect(runIntentKind(["bash", "read", "bash", "thinking"])).toBe("exploring");
  });

  it("labels a bash-only batch as command execution", () => {
    expect(runIntentKind(["bash", "bash"])).toBe("commands");
  });

  it("labels a write-only batch as editing", () => {
    expect(runIntentKind(["write", "edit"])).toBe("editing");
  });

  it("labels a batch that mixes edits with reads as implementation", () => {
    expect(runIntentKind(["read", "edit", "bash"])).toBe("implementing");
  });

  it("falls back to a generic tool label and reasoning for empty groups", () => {
    expect(runIntentKind(["plan", "remember"])).toBe("tools");
    expect(runIntentKind([])).toBe("reasoning");
  });
});

describe("hasLaterAssistantText", () => {
  it("detects a later text segment", () => {
    const entries = [
      { kind: "tool-run" },
      { kind: "assistant", text: "" },
      { kind: "assistant", text: "Now the next part." },
    ];
    expect(hasLaterAssistantText(entries, 0)).toBe(true);
  });

  it("stops at the next user prompt", () => {
    const entries = [
      { kind: "tool-run" },
      { kind: "user", text: "next request" },
      { kind: "assistant", text: "answer" },
    ];
    expect(hasLaterAssistantText(entries, 0)).toBe(false);
  });

  it("ignores thinking-only assistant items", () => {
    expect(
      hasLaterAssistantText([{ kind: "tool-run" }, { kind: "assistant", text: "" }], 0),
    ).toBe(false);
  });

  it("looks past later tool groups", () => {
    const entries = [
      { kind: "tool-run" },
      { kind: "tool-run" },
      { kind: "assistant", text: "done" },
    ];
    expect(hasLaterAssistantText(entries, 0)).toBe(true);
  });
});
