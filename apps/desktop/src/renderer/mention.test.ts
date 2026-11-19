import { describe, expect, it } from "vitest";
import { findMention, removeMention } from "./mention";

describe("composer mentions", () => {
  it("opens on a leading or word-boundary @", () => {
    expect(findMention("@src", 4)).toEqual({ start: 0, query: "src" });
    expect(findMention("look at @app", 12)).toEqual({ start: 8, query: "app" });
  });

  it("ignores @ inside a word, emails and closed mentions", () => {
    expect(findMention("user@host", 9)).toBeUndefined();
    expect(findMention("@src/main.ts rest", 15)).toBeUndefined();
  });

  it("removes the mention token and collapses the gap", () => {
    expect(removeMention("look at @app", 8, 12)).toBe("look at ");
    expect(removeMention("@app", 0, 4)).toBe("");
  });
});
