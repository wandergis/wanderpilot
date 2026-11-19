import { describe, expect, it } from "vitest";
import { PromptQueue } from "./queue";

describe("prompt queue", () => {
  it("drains in submission order with unique ids", () => {
    const queue = new PromptQueue();
    const first = queue.push({ text: "one" });
    const second = queue.push({ text: "two" });
    expect(first.id).not.toBe(second.id);
    expect(queue.size).toBe(2);
    expect(queue.shift()?.input.text).toBe("one");
    expect(queue.shift()?.input.text).toBe("two");
    expect(queue.shift()).toBeUndefined();
  });

  it("clears pending prompts and reports the dropped count", () => {
    const queue = new PromptQueue();
    queue.push({ text: "a" });
    queue.push({ text: "b" });
    expect(queue.clear()).toBe(2);
    expect(queue.size).toBe(0);
  });

  it("removes a single queued prompt by id", () => {
    const queue = new PromptQueue();
    const first = queue.push({ text: "a" });
    queue.push({ text: "b" });
    expect(queue.remove(first.id)).toBe(true);
    expect(queue.remove("missing")).toBe(false);
    expect(queue.all.map((item) => item.input.text)).toEqual(["b"]);
  });

  it("moves a queued prompt to a new position", () => {
    const queue = new PromptQueue();
    queue.push({ text: "a" });
    const second = queue.push({ text: "b" });
    queue.push({ text: "c" });
    expect(queue.move(second.id, 0)).toBe(true);
    expect(queue.all.map((item) => item.input.text)).toEqual(["b", "a", "c"]);
    expect(queue.move("missing", 0)).toBe(false);
  });
});
