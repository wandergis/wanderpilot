import { describe, expect, it } from "vitest";
import { partialJsonString, streamedToolPreview } from "./tool-preview";

describe("streaming tool arguments", () => {
  it("decodes an incomplete JSON string with escapes", () => {
    expect(partialJsonString('{"path":"src/a.ts","content":"line 1\\nline 2', "content")).toBe(
      "line 1\nline 2",
    );
  });

  it("stops at the closing quote and ignores later keys", () => {
    expect(partialJsonString('{"path":"README.md","content":"hi"}', "path")).toBe("README.md");
    expect(partialJsonString('{"path":"README.md","content":"hi"}', "content")).toBe("hi");
  });

  it("reports write progress as path plus line count", () => {
    const preview = streamedToolPreview(
      "write",
      '{"path":"src/new.ts","content":"one\\ntwo\\nthree',
    );
    expect(preview.path).toBe("src/new.ts");
    expect(preview.content).toBe("one\ntwo\nthree");
    expect(preview.edits).toBeUndefined();
  });

  it("counts fully or partially streamed edit blocks", () => {
    const preview = streamedToolPreview(
      "edit",
      '{"path":"src/a.ts","edits":[{"oldText":"a","newText":"b"},{"oldText":"c",',
    );
    expect(preview.path).toBe("src/a.ts");
    expect(preview.edits).toBe(2);
    expect(preview.content).toBeUndefined();
  });

  it("stays empty before any argument arrives", () => {
    expect(streamedToolPreview("write", "")).toEqual({});
  });
});
