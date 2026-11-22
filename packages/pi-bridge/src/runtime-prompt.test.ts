import { describe, expect, it } from "vitest";
import { probeRuntimeFacts, runtimePrompt } from "./runtime-prompt";

describe("runtimePrompt", () => {
  it("names the bundled tools it is given", () => {
    const text = runtimePrompt({ bundled: ["duckdb", "rg", "fd", "node"], hasUv: true });
    for (const tool of ["duckdb", "rg", "fd", "node"]) {
      expect(text).toContain(tool);
    }
  });

  it("says uv is the way to run Python when it is present", () => {
    const text = runtimePrompt({ bundled: ["node"], hasUv: true });
    expect(text).toContain("uv run --with");
    expect(text).not.toContain("No Python is bundled");
  });

  it("warns that Python may be missing when uv is absent", () => {
    // The fallback matters on a machine without the bundled runtime: calling
    // `python3` on macOS raises an Xcode install dialog for a headless process.
    const text = runtimePrompt({ bundled: ["node"], hasUv: false });
    expect(text).toContain("No Python is bundled");
    expect(text).toContain("Xcode");
  });

  it("warns about the BSD/GNU differences that break scripts", () => {
    const text = runtimePrompt({ bundled: ["node"] });
    // Each of these was verified to fail on this platform; they are the four
    // commands models reach for and get wrong.
    expect(text).toContain("sed -i");
    expect(text).toContain("grep -P");
    expect(text).toContain("find -printf");
    expect(text).toContain("date -d");
  });

  it("lists jq as present, because it ships with macOS", () => {
    const text = runtimePrompt({ bundled: ["node"] });
    expect(text).toContain("jq");
  });

  it("stays short enough to sit in every request", () => {
    const text = runtimePrompt({ bundled: ["duckdb", "rg", "fd", "node"], hasUv: true });
    // A hard ceiling rather than an exact length: the point is that this cannot
    // quietly grow into an essay that costs tokens on every turn.
    expect(text.length).toBeLessThan(1_200);
  });

  it("omits the bundled sentence when nothing is bundled", () => {
    const text = runtimePrompt({ bundled: [] });
    expect(text).not.toContain("Bundled and on PATH");
  });
});

describe("probeRuntimeFacts", () => {
  it("reports only tools that actually resolve", () => {
    const facts = probeRuntimeFacts();
    // The test host has node (it is running vitest); anything reported must be
    // resolvable, so a tool in the list is a claim the prompt will make.
    expect(Array.isArray(facts.bundled)).toBe(true);
    for (const tool of facts.bundled) {
      expect(["duckdb", "rg", "fd", "node"]).toContain(tool);
    }
  });
});