import { describe, expect, it } from "vitest";
// @ts-expect-error plugin UI ships as plain ESM, outside the workspace tsconfig
import { repairPrompt } from "./customize.mjs";

const plugin = {
  id: "p2.error",
  name: "Error Probe",
  version: "0.1.0",
  dir: "/tmp/p2-error",
  source: "installed",
  error: "boom",
  errorStack: "Error: boom\n  at activate (main.mjs:1:1)",
  capabilities: ["agent"],
};

const logs = [
  { at: "2026-11-18T00:00:00.000Z", level: "error", message: "probe failure", detail: '{"code":1}' },
];

describe("plugin repair prompt", () => {
  it("carries the plugin folder, error, stack and logs", () => {
    const prompt = repairPrompt(plugin, logs, "en");
    expect(prompt).toContain("p2.error");
    expect(prompt).toContain("/tmp/p2-error");
    expect(prompt).toContain("boom");
    expect(prompt).toContain("main.mjs:1:1");
    expect(prompt).toContain("probe failure");
    expect(prompt).toContain("plugin-development");
  });

  it("uses Chinese for zh-CN", () => {
    const prompt = repairPrompt(plugin, logs, "zh-CN");
    expect(prompt).toContain("加载失败");
    expect(prompt).toContain("插件目录");
    expect(prompt).toContain("probe failure");
  });

  it("keeps only the most recent log lines", () => {
    const many = Array.from({ length: 80 }, (_, index) => ({
      at: `t${index}`,
      level: "info",
      message: `line-${index}`,
    }));
    const prompt = repairPrompt(plugin, many, "en");
    expect(prompt).not.toContain("line-0\n");
    expect(prompt).not.toContain("line-39\n");
    expect(prompt).toContain("line-40\n");
    expect(prompt).toContain("line-79");
  });
});
