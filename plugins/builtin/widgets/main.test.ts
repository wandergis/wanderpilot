import { describe, expect, it } from "vitest";
import { activate, validateWidgetScripts } from "./main.mjs";

describe("widget script validation", () => {
  it("accepts valid inline scripts", () => {
    const code = `
      <style>.x { color: red }</style>
      <div id="x">ok</div>
      <script>
        const node = document.getElementById("x");
        node.textContent = \`value \${1 + 1}\`;
      </script>
    `;
    expect(() => validateWidgetScripts(code)).not.toThrow();
  });

  it("rejects the malformed quoting that left a widget stuck on placeholders", () => {
    const code = `
      <div id="x"></div>
      <script>
        const points = x1 + ',210 ' + (x1 - 9) + ',204 ' + (x1 - 9) + ',216);
      </script>
    `;
    expect(() => validateWidgetScripts(code)).toThrow(/invalid inline script/);
    expect(() => validateWidgetScripts(code)).toThrow(/widget-inline-1\.js/);
  });

  it("ignores external, module and template scripts", () => {
    const code = [
      '<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>',
      '<script type="module">import x from "y";</script>',
      '<script type="application/json">{"ok":true}</script>',
    ].join("\n");
    expect(() => validateWidgetScripts(code)).not.toThrow();
  });

  it("returns the syntax error to the agent instead of succeeding", async () => {
    let tool;
    activate({ agent: { registerTool: (candidate) => (tool = candidate) } });
    await expect(
      tool.execute({
        title: "Broken",
        widget_code: "<div id='x'></div><script>const x = 'oops);</script>",
      }),
    ).rejects.toThrow(/call show_widget again/);
  });
});
