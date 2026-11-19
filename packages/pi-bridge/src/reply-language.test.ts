import { describe, expect, it } from "vitest";
import { replyLanguageInstruction, withReplyLanguage } from "./reply-language";

describe("reply language instruction", () => {
  it("stays silent when no preference is set", () => {
    expect(replyLanguageInstruction(undefined)).toBe("");
  });

  it("wraps the instruction so the model can isolate it", () => {
    expect(replyLanguageInstruction("zh-CN")).toBe(
      "<workbench-reply-language>\n用简体中文回答用户。代码、命令、文件路径和标识符保持原样。\n</workbench-reply-language>",
    );
    expect(replyLanguageInstruction("en")).toContain("in English");
  });

  it("appends to an existing system prompt without touching it", () => {
    expect(withReplyLanguage("You are Pi.", "zh-CN")).toBe(
      `You are Pi.\n\n${replyLanguageInstruction("zh-CN")}`,
    );
    expect(withReplyLanguage("You are Pi.", undefined)).toBe("You are Pi.");
  });
});
