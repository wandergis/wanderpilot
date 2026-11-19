import vm from "node:vm";

const DESCRIPTION = [
  "Render a self-contained widget inline in the conversation: charts, diagrams, small interactive",
  "tools, SVG illustrations or styled HTML summaries. The widget streams into the chat while you",
  "write it, so put every <style> block before the markup.",
  "",
  "widget_code rules:",
  "- Emit a fragment only: no <!doctype>, <html>, <head> or <body>.",
  "- The host already shows `title` above the card, so do not repeat it as a heading.",
  "- Start with <style>…</style>, then markup, then optional <script>…</script> last.",
  "- The host background is transparent; never paint an opaque page background.",
  "- Style with host tokens: var(--color-text), var(--color-text-muted), var(--color-text-dim),",
  "  var(--color-border), var(--color-panel), var(--color-panel-raised), var(--color-accent),",
  "  var(--color-success), var(--color-warning), var(--color-danger), var(--font-ui),",
  "  var(--font-mono). Both light and dark themes must stay readable.",
  "- Body text 14–16px, labels at least 11px. No emoji, gradients, neon or heavy shadows.",
  "- Prefer hand-written SVG or CSS; use a CDN library only when it clearly earns its weight",
  "  (cdn.jsdelivr.net, unpkg.com, cdnjs.cloudflare.com or esm.sh).",
  "- SVG animation: CSS `transform` overrides the SVG `transform` attribute. Position animated",
  "  nodes with a wrapping `<g transform=\"translate(...)\">`, never both on the same element.",
  "- Canvas charts must use explicit hex colors and a fixed height on their wrapper.",
  "- Keep the root responsive; no fixed positioning and no nested scroll containers.",
].join("\n");

/**
 * Compiles inline widget scripts without running them. The model-authored code
 * is rendered in an iframe, so a syntax error would otherwise fail silently and
 * leave controls stuck at their placeholder values.
 */
export function validateWidgetScripts(code) {
  const scripts = [...String(code ?? "").matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  for (const [index, script] of scripts.entries()) {
    const attributes = script[1] ?? "";
    const body = script[2] ?? "";
    if (!body.trim()) continue;
    if (/\bsrc\s*=/i.test(attributes)) continue;
    if (/\btype\s*=\s*["']?(module|application\/json|text\/template)/i.test(attributes)) continue;
    try {
      new vm.Script(body, { filename: `widget-inline-${index + 1}.js` });
    } catch (error) {
      const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
      throw new Error(
        `widget_code has an invalid inline script. Fix the syntax and call show_widget again:\n${detail}`,
      );
    }
  }
}

export function activate(ctx) {
  ctx.agent.registerTool({
    name: "show_widget",
    label: "Show widget",
    description: DESCRIPTION,
    parameters: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Short human-readable title shown above the widget.",
        },
        widget_code: {
          type: "string",
          description: "HTML fragment: <style> first, then markup, then optional <script>.",
        },
      },
      required: ["title", "widget_code"],
      additionalProperties: false,
    },
    async execute(input) {
      const title = String(input.title ?? "").trim().slice(0, 120) || "Widget";
      const code = String(input.widget_code ?? "");
      if (!code.trim()) throw new Error("widget_code is empty");
      validateWidgetScripts(code);
      return {
        text: `Widget rendered: ${title}`,
        details: { workbenchWidget: { title, code } },
      };
    },
  });
}
