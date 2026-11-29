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
    // `##` maps to h4: the dialog already owns the page title, so skill
    // headings start two levels down.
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

  it("keeps an escaped pipe inside its cell", () => {
    // `\|` is a literal pipe in GFM, not a column break. Splitting on every `|`
    // turned this row into four cells against a two-column header, which sheared
    // the table — data-analysis is the first skill whose table contains pipes.
    const html = renderSkillMarkdown(
      "| a | b |\n|---|---|\n| x | `\\| id:BIGINT \\| name:VARCHAR \\|` y |\n",
    );
    expect(html.match(/<td>/g)).toHaveLength(2);
    expect(html).toContain("<td><code>| id:BIGINT | name:VARCHAR |</code> y</td>");
  });

  it("does not treat the separator row as data", () => {
    const html = renderSkillMarkdown("| a | b |\n|---|---|\n| 1 | 2 |\n");
    expect(html).toContain("<th>a</th>");
    expect(html).not.toContain("---");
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

describe("renderSkillMarkdown inline", () => {
  it("renders bold that wraps inline code", () => {
    // The failing shape from data-analysis: bold containing a backticked word.
    const html = renderSkillMarkdown("**不要用 `| head` 之类的**\n");
    expect(html).toContain("<strong>");
    expect(html).toContain("<code>| head</code>");
    expect(html).not.toContain("**");
  });

  it("renders bold without code", () => {
    const html = renderSkillMarkdown("这是 **重点** 内容\n");
    expect(html).toContain("<strong>重点</strong>");
  });

  it("does not let one bold span swallow the rest of the line", () => {
    const html = renderSkillMarkdown("**甲** 中间 **乙**\n");
    expect(html).toContain("<strong>甲</strong>");
    expect(html).toContain("<strong>乙</strong>");
  });
});

describe("renderSkillMarkdown soft wrapping", () => {
  it("closes bold that spans two source lines", () => {
    // Verbatim shape from data-analysis lines 31-32.
    const html = renderSkillMarkdown(
      "**不要用\n`| head` 之类的 shell 方式限制输出** —— 那会切坏表格\n",
    );
    expect(html).toContain("<strong>");
    expect(html).not.toContain("**");
  });

  it("does not merge a heading into the paragraph above it", () => {
    const html = renderSkillMarkdown("正文\n## 标题\n");
    expect(html).toContain("<p>正文</p>");
    // `##` maps to h4: the dialog owns the title, so skill headings start two
    // levels down.
    expect(html).toContain("<h4>标题</h4>");
  });

  it("does not merge list items", () => {
    const html = renderSkillMarkdown("- 甲\n- 乙\n");
    expect(html).toContain("<li>甲</li>");
    expect(html).toContain("<li>乙</li>");
  });

  it("does not merge across a blank line", () => {
    const html = renderSkillMarkdown("第一段\n\n第二段\n");
    expect(html).toContain("<p>第一段</p>");
    expect(html).toContain("<p>第二段</p>");
  });

  it("does not touch fenced code", () => {
    const html = renderSkillMarkdown("```\n**keep**\nnext\n```\n");
    expect(html).toContain("**keep**");
  });
});
