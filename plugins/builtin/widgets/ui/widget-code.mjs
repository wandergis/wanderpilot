/**
 * Reads the widget payload out of a tool item that may still be streaming.
 *
 * Providers stream tool arguments as raw JSON text, so while the model writes
 * `widget_code` the document is usually an unterminated JSON string. This
 * scanner returns the decoded prefix instead of waiting for a valid document.
 */
export function partialStringValue(raw, key) {
  if (typeof raw !== "string" || raw.length === 0) return undefined;
  const token = `"${key}"`;
  const at = raw.indexOf(token);
  if (at < 0) return undefined;
  let index = at + token.length;
  while (index < raw.length && /\s/.test(raw[index])) index += 1;
  if (raw[index] !== ":") return undefined;
  index += 1;
  while (index < raw.length && /\s/.test(raw[index])) index += 1;
  if (raw[index] !== '"') return undefined;
  index += 1;

  let value = "";
  while (index < raw.length) {
    const char = raw[index];
    if (char === '"') return value;
    if (char !== "\\") {
      value += char;
      index += 1;
      continue;
    }
    const next = raw[index + 1];
    if (next === undefined) return value;
    if (next === "u") {
      const hex = raw.slice(index + 2, index + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) return value;
      value += String.fromCharCode(Number.parseInt(hex, 16));
      index += 6;
      continue;
    }
    const escapes = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
    value += escapes[next] ?? next;
    index += 2;
  }
  return value;
}

/** Resolves the final or streamed widget payload for one conversation item. */
export function readWidgetState(item, fallbackTitle = "Widget") {
  const details = item?.details?.workbenchWidget;
  const args = item?.args ?? {};
  const argsText = typeof item?.argsText === "string" ? item.argsText : "";
  const fromDetails =
    typeof details?.code === "string" && details.code.trim() ? details.code : undefined;
  const fromArgsText = partialStringValue(argsText, "widget_code");
  const fromArgs = typeof args.widget_code === "string" ? args.widget_code : undefined;
  const titleFromText = partialStringValue(argsText, "title");
  const title =
    trimTitle(details?.title) ??
    trimTitle(args.title) ??
    trimTitle(titleFromText) ??
    fallbackTitle;
  return {
    title,
    code: fromDetails ?? fromArgsText ?? fromArgs ?? "",
    streaming: item?.status === "running",
  };
}

export const WIDGET_MAX_HEIGHT = 440;
/** Even a nearly empty widget should read as a card, not a 48px sliver. */
export const WIDGET_MIN_HEIGHT = 120;
/** Streaming starts with a stable preview box instead of a 48px sliver that jumps. */
export const WIDGET_STREAM_MIN_HEIGHT = 180;

/** Inline cards grow with their content up to one screenful, then scroll. */
export function clampWidgetHeight(value, max = WIDGET_MAX_HEIGHT) {
  return Math.min(Math.max(Math.ceil(Number(value) || 0), WIDGET_MIN_HEIGHT), max);
}

/**
 * Streaming starts from a readable stage and only grows from there; the
 * caller keeps the growth monotonic, so a partial chunk that briefly measures
 * shorter cannot shrink the card. Once finished it settles on the measurement.
 */
export function widgetFrameHeight(value, streaming, max = WIDGET_MAX_HEIGHT) {
  const floor = streaming ? WIDGET_STREAM_MIN_HEIGHT : WIDGET_MIN_HEIGHT;
  return Math.min(Math.max(Math.ceil(Number(value) || 0), floor), max);
}

/** A portable file name for an exported widget. */
export function widgetFileName(title) {
  const name = String(title ?? "widget")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  return `${name || "widget"}.html`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * A self-contained HTML document for saving a widget. Host tokens are
 * materialized so the exported file keeps the theme it was viewed in.
 */
export function widgetSourceDocument({ title, code, tokens = {} }) {
  const declarations = Object.entries(tokens)
    .filter(([name, value]) => name.startsWith("--") && typeof value === "string")
    .map(([name, value]) => `${name}:${value.replace(/[;{}<>]/g, "")}`)
    .join(";");
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title || "Widget")}</title>
<style>
:root{${declarations};color-scheme:light dark}
html,body{margin:0;padding:0;background:var(--color-panel,#fff);color:var(--color-text,#1f2328);
  font:14px/1.55 var(--font-ui,system-ui,sans-serif);-webkit-font-smoothing:antialiased}
body{padding:24px}
</style>
</head>
<body>
${String(code ?? "")}
</body>
</html>
`;
}

function trimTitle(value) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 120) : undefined;
}
