import { describe, expect, it } from "vitest";
// @ts-expect-error plugin UI ships as plain ESM, outside the workspace tsconfig
import { renderSkillMarkdown, repairPrompt } from "./customize.mjs";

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

describe("renderSkillMarkdown", () => {
  it("renders headings, lists and inline code", () => {
    const html = renderSkillMarkdown(
      "---\nname: demo\ndescription: x\n---\n\n# 标题\n\n正文 `code` 结束\n\n- 一\n- 二\n",
    );
    expect(html).toContain("<h3>标题</h3>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain("<ul><li>一</li><li>二</li></ul>");
  });

  it("drops the frontmatter", () => {
    // name/description are already in the row above; repeating them is noise.
    const html = renderSkillMarkdown("---\nname: demo\n---\n\n正文\n");
    expect(html).not.toContain("demo");
    expect(html).toContain("正文");
  });

  it("keeps fenced code verbatim and does not parse inside it", () => {
    const html = renderSkillMarkdown("```\nduckdb -c \"select 1\"\n# not a heading\n```\n");
    // Quotes are escaped, which is the point — the block is text, not markup.
    expect(html).toContain("<pre><code>duckdb -c &quot;select 1&quot;");
    expect(html).toContain("# not a heading</code></pre>");
    expect(html).not.toContain("<h3>not a heading</h3>");
  });

  it("escapes HTML in the source", () => {
    // A skill file is text; nothing in it may become markup.
    const html = renderSkillMarkdown('<img src=x onerror=alert(1)>\n');
    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img");
  });

  it("numbers ordered lists separately from bullets", () => {
    const html = renderSkillMarkdown("1. 甲\n2. 乙\n");
    expect(html).toContain("<ol><li>甲</li><li>乙</li></ol>");
  });
});

describe("renderSkillMarkdown tables", () => {
  it("turns pipe rows into a table and drops the separator", () => {
    const html = renderSkillMarkdown("| 关闭 | 打开 |\n|---|---|\n| a | b |\n");
    expect(html).toContain("<table>");
    expect(html).toContain("<th>关闭</th>");
    expect(html).toContain("<td>a</td>");
    // The separator is structure, not a row.
    expect(html).not.toContain("<td>---</td>");
    expect(html).not.toContain("|---|");
  });

  it("closes a table when prose follows", () => {
    const html = renderSkillMarkdown("| a | b |\n|---|---|\n| 1 | 2 |\n\n正文\n");
    expect(html).toContain("</tbody></table>");
    expect(html).toContain("<p>正文</p>");
  });

  it("renders inline code inside cells", () => {
    const html = renderSkillMarkdown("| 命令 |\n|---|\n| `duckdb -agent` |\n");
    expect(html).toContain("<td><code>duckdb -agent</code></td>");
  });
});
