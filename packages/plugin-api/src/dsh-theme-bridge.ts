/**
 * Lets a dsh theme plugin's palette reach our own design tokens.
 *
 * The problem, measured on dsh-theme-holo: its stylesheet injects 116 custom
 * properties named `--dsw-alias-*` onto `<body>`, and every one of them lands
 * correctly — `bgBaseOnBody` reads `#FBF7EF`. Nothing looks different, because
 * our CSS never reads those names; it reads `--color-canvas` and friends.
 *
 * Earlier this looked like an impossible gap ("118 variables against our whole
 * token system"). It is 18, because that is how many tokens we have. Themes in
 * the wild all use the same `--dsw-*` vocabulary, so one table serves every one
 * of them rather than a mapping per package.
 *
 * Direction matters. Mapping dsw -> color (not the reverse) means:
 *
 *   - the plugin keeps owning its palette, and a theme switch inside the plugin
 *     keeps working, because it rewrites the dsw values on <body>
 *   - our own default theme is untouched when no plugin supplies dsw tokens,
 *     since a `var()` whose target is undefined falls back
 */

/** Our token -> the dsh variable that should drive it, best match first. */
export const DSH_THEME_BRIDGE: Record<string, string[]> = {
  canvas: ["--dsw-alias-bg-base", "--dsw-alias-bg-layer-1"],
  sidebar: ["--dsw-specific-sidebar-bg", "--dsw-alias-bg-layer-1", "--dsw-alias-bg-base"],
  panel: ["--dsw-alias-bg-layer-2", "--dsw-alias-bg-layer-1", "--dsw-alias-bg-base"],
  panelRaised: ["--dsw-alias-bg-overlay", "--dsw-alias-bg-layer-3", "--dsw-alias-bg-layer-2"],
  border: ["--dsw-alias-border-l2", "--dsw-alias-border-l1"],
  borderStrong: ["--dsw-alias-border-l3", "--dsw-alias-border-l2"],
  text: ["--dsw-alias-label-primary"],
  textMuted: ["--dsw-alias-label-secondary", "--dsw-alias-label-primary-dimmed"],
  textDim: ["--dsw-alias-label-primary-dimmed", "--dsw-alias-label-secondary"],
  accent: ["--dsw-alias-brand-primary"],
  accentContrast: ["--dsw-alias-brand-primary-invert", "--dsw-alias-label-primary-inverted"],
  accentSoft: ["--dsw-alias-interactive-bg-hover-accent"],
  codeBg: ["--dsw-alias-markdown-code-block", "--dsw-alias-markdown-inline-code"],
  selection: ["--dsw-alias-markdown-code-segment-selected"],
};

/** `panelRaised` -> `--color-panel-raised`, matching themeToCssVars. */
function cssName(token: string): string {
  return `--color-${token.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

/**
 * Builds the stylesheet that points our tokens at the plugin's.
 *
 * Each declaration carries a fallback chain inside one `var()`, so a plugin that
 * only supplies `--dsw-alias-bg-base` still colours canvas, panel and sidebar —
 * the others resolve through it instead of staying blank.
 *
 * `!important` is deliberate: this rule is injected into the page head and has
 * to beat the theme block our own `:root` writes, without depending on which
 * came first.
 */
export function dshThemeBridgeCss(): string {
  const lines: string[] = [];
  for (const [token, sources] of Object.entries(DSH_THEME_BRIDGE)) {
    // `var(a, var(b, var(c, currentColor)))` — the last fallback keeps a token
    // defined even when the plugin supplies none of the names.
    const chain = sources.reduceRight<string>(
      (inner, name) => `var(${name}, ${inner})`,
      "currentColor",
    );
    lines.push(`  ${cssName(token)}: ${chain} !important;`);
  }
  // `body`, not `:root`. dsh sets its palette on <body>, and a custom property
  // written on `html` cannot read one defined on `body` — the cascade goes the
  // other way. Writing this on `:root` resolved every var() to its fallback,
  // which is how the interface turned black.
  return `body {\n${lines.join("\n")}\n}\n`;
}

/**
 * True when the bridge has something to point at.
 *
 * A dsh theme plugin only helps if it actually set its own variables; injecting
 * the bridge for a plugin that set none would point every token at
 * `currentColor` and flatten the interface.
 */
export function hasDshTokens(element: Element | null): boolean {
  if (!element) return false;
  const style = getComputedStyle(element);
  // One representative is enough: a palette sets the whole set or none of it.
  return style.getPropertyValue("--dsw-alias-bg-base").trim().length > 0;
}

/**
 * Re-points plugin artwork that asked for a host route, on the plugin's own.
 *
 * A dsh theme ships its images and expects its own host half to serve them —
 * dsh-theme-holo sets ASSET_BASE to a route nothing here answers, so every image
 * in an otherwise perfect theme is a broken icon. The files are in the package
 * already and wander-plugin:// can read them; only the URL is wrong.
 *
 * Returns an uninstaller. Capture phase, because an <img> error does not bubble.
 */
export function installAssetRetry(label: string): () => void {
  const onError = (event: Event) => {
    const element = event.target as HTMLImageElement | null;
    if (!element || element.tagName !== "IMG") return;
    if (element.dataset.dshAssetRetried) return;
    const src = element.getAttribute("src") ?? "";
    const marker = "/assets/";
    const at = src.lastIndexOf(marker);
    if (at < 0) return;
    const relative = src.slice(at + marker.length);
    if (!relative) return;
    element.dataset.dshAssetRetried = "1";
    // The bundle is staged into client/, and everything beside it came along —
    // so a package's own assets/ ends up at client/assets/, while the plugin asks
    // for /assets/ at its root. Point at where the file actually is.
    element.src = `wander-plugin://${encodeURIComponent(label)}/client/assets/${relative}`;
  };
  // Capture phase: `error` from an <img> does not bubble.
  document.addEventListener("error", onError, true);
  return () => document.removeEventListener("error", onError, true);
}

/**
 * Sends a plugin's relative fetches to the host server instead of the page.
 *
 * dsh client bundles build their URLs as `new URL(path, document.baseURI)`.
 * In a dsh page that resolves to the harness origin, so `/dsh-auto-update/status`
 * reaches the plugin's own host half. Here `document.baseURI` is a
 * `file:///…` URL, so the same code produced `file:///dsh-auto-update/status`
 * and every request failed with ERR_FILE_NOT_FOUND — the plugin rendered and
 * appeared broken.
 *
 * This rewrites only what would otherwise go nowhere: a request whose URL is a
 * bare path. Absolute http(s) URLs, data:, and wander-plugin: URLs are passed
 * through untouched, so a plugin talking to a real remote API keeps working.
 *
 * Returns a function that restores the original fetch.
 */
export function installHostFetch(baseUrl: string): () => void {
  const original = globalThis.fetch;
  if (typeof original !== "function" || !baseUrl) return () => {};
  const base = baseUrl.replace(/\/+$/, "");

  const patched = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === "string" ? input : String(input);
    let target = input;
    if (raw.startsWith("/") && !raw.startsWith("//")) {
      target = base + raw;
    } else if (raw.startsWith("file:")) {
      // A plugin's `new URL(path, document.baseURI)` lands here: baseURI is a
      // file: URL in this window. The path is the route it meant.
      try {
        const url = new URL(raw);
        // baseURI is .../out/renderer/index.html, so the resolved path carries
        // the page filename and the route sits after it:
        // /…/index.html/dsh-auto-update/status. Take what follows the document
        // name, or the whole path when there is no document name.
        //
        // Written as a split rather than a regex on purpose: a regex here lost
        // its escaping twice — once to the shell template, once to esbuild — and
        // both times it silently matched the wrong thing.
        const parts = url.pathname.split("/");
        const documentAt = parts.findIndex((part) => part.endsWith(".html") || part.endsWith(".htm"));
        const routeParts = documentAt >= 0 ? parts.slice(documentAt + 1) : parts.filter(Boolean);
        const routePath = "/" + routeParts.join("/");
        target = base + routePath + url.search;
      } catch {
        // Not a URL we can parse; send it as-is and let it fail visibly.
      }
    }
    // A plain relative path (no leading slash) is left alone: it is what the
    // plugin's own asset loading uses, and rewriting those would break artwork
    // that already resolves against the plugin host.
    return original(target as RequestInfo, init);
  };

  globalThis.fetch = patched as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}
