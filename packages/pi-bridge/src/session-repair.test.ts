import { describe, expect, it } from "vitest";
import { isPoisonedBlock, repairRecord, repairSessionText } from "./session-repair";

/** The exact record shape the bug produced. */
const poisonedLine =
  '{"type":"message","message":{"role":"toolResult","toolName":"muyu_merit","content":[{"type":"text"}],"timestamp":0}}';

describe("isPoisonedBlock", () => {
  it("flags a text block with no text", () => {
    expect(isPoisonedBlock({ type: "text" })).toBe(true);
  });

  it("flags a text block whose text is not a string", () => {
    expect(isPoisonedBlock({ type: "text", text: null })).toBe(true);
    expect(isPoisonedBlock({ type: "text", text: 42 })).toBe(true);
    expect(isPoisonedBlock({ type: "text", text: { a: 1 } })).toBe(true);
  });

  it("leaves a healthy text block alone", () => {
    expect(isPoisonedBlock({ type: "text", text: "" })).toBe(false);
    expect(isPoisonedBlock({ type: "text", text: "ok" })).toBe(false);
  });

  it("leaves non-text blocks alone", () => {
    // An image block has no `text` and never will.
    expect(isPoisonedBlock({ type: "image", data: "x", mimeType: "image/png" })).toBe(false);
    expect(isPoisonedBlock({ type: "toolCall", name: "x" })).toBe(false);
    expect(isPoisonedBlock(null)).toBe(false);
    expect(isPoisonedBlock("text")).toBe(false);
  });
});

describe("repairRecord", () => {
  it("fills in the missing text", () => {
    const record = { content: [{ type: "text" }] };
    expect(repairRecord(record)).toBe(1);
    expect((record.content[0] as unknown as { text: string }).text).toBe("(no tool output)");
  });

  it("repairs only the broken block", () => {
    const record = {
      content: [{ type: "text", text: "keep me" }, { type: "text" }],
    };
    expect(repairRecord(record)).toBe(1);
    expect((record.content[0] as { text: string }).text).toBe("keep me");
    expect((record.content[1] as { text: string }).text).toBe("(no tool output)");
  });

  it("handles nested content", () => {
    const record = { content: [{ type: "other", content: [{ type: "text" }] }] };
    expect(repairRecord(record)).toBe(1);
  });

  it("reports nothing to do for a healthy record", () => {
    expect(repairRecord({ content: [{ type: "text", text: "fine" }] })).toBe(0);
  });

  it("survives records without content", () => {
    for (const value of [{}, { role: "user" }, null, 42]) {
      expect(repairRecord(value)).toBe(0);
    }
  });
});

describe("repairSessionText", () => {
  it("repairs the line the bug wrote", () => {
    const { text, result } = repairSessionText(`${poisonedLine}\n`);
    expect(result.changed).toBe(true);
    expect(result.repaired).toBe(1);
    const parsed = JSON.parse(text.trim());
    expect(parsed.message.content[0].text).toBe("(no tool output)");
  });

  it("leaves healthy lines byte-for-byte identical", () => {
    const healthy = '{"type":"session","version":3,"id":"abc"}';
    const { text } = repairSessionText(`${healthy}\n${poisonedLine}\n`);
    // The untouched line must not be re-serialized: key order and spacing are
    // not ours to change.
    expect(text.split("\n")[0]).toBe(healthy);
  });

  it("preserves unparsable lines", () => {
    const broken = "{not json at all";
    const { text, result } = repairSessionText(`${broken}\n${poisonedLine}\n`);
    expect(result.unparsable).toBe(1);
    expect(text.split("\n")[0]).toBe(broken);
    expect(result.changed).toBe(true);
  });

  it("keeps trailing newlines and blank lines", () => {
    const input = `${poisonedLine}\n\n`;
    const { text } = repairSessionText(input);
    expect(text.endsWith("\n\n")).toBe(true);
  });

  it("reports no change for a clean file", () => {
    const clean = '{"type":"session"}\n{"type":"message","content":[{"type":"text","text":"hi"}]}\n';
    const { text, result } = repairSessionText(clean);
    expect(result.changed).toBe(false);
    expect(text).toBe(clean);
  });
});