import { describe, expect, it } from "vitest";
import { externalTarget } from "./external";

describe("external targets", () => {
  it("keeps http(s) URLs for the default browser", () => {
    expect(externalTarget("https://example.com/a?b=1")).toEqual({
      kind: "url",
      value: "https://example.com/a?b=1",
    });
    expect(externalTarget(" http://127.0.0.1:3000 ")).toEqual({
      kind: "url",
      value: "http://127.0.0.1:3000",
    });
  });

  it("decodes file URLs into a path for the default app", () => {
    expect(externalTarget("file:///Users/me/My%20Page.html")).toEqual({
      kind: "file",
      value: "/Users/me/My Page.html",
    });
  });

  it("refuses schemes the shell cannot route safely", () => {
    expect(() => externalTarget("javascript:alert(1)")).toThrow(/http\(s\) and file/);
    expect(() => externalTarget("mailto:hi@example.com")).toThrow(/http\(s\) and file/);
  });
});
