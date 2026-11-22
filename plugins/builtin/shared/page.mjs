/**
 * Shared page chrome for full-workspace pages (Settings, Customize, Memory,
 * Providers, Automations). Keeping one implementation is what makes the page
 * headers line up: same title, subtitle measure, gutters and action buttons.
 * Page titles are UI sans; the display serif is reserved for editorial content.
 * See docs/ui-conventions.md.
 */

export const PAGE_CSS = `
.pw-page { display:flex; flex-direction:column; height:100%; min-height:0; color:var(--color-text); }
.pw-page-head { display:flex; align-items:flex-start; gap:18px; padding:20px 26px 14px; border-bottom:1px solid var(--color-border); }
.pw-page-head-text { flex:1; min-width:0; }
.pw-page-title { margin:0; font:600 20px/1.25 var(--font-ui); letter-spacing:-.01em; color:var(--color-text); }
.pw-page-sub { margin:6px 0 0; max-width:74ch; font-size:11.5px; line-height:1.6; color:var(--color-text-muted); }
.pw-page-actions { display:flex; align-items:center; gap:7px; flex:none; }
.pw-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; padding:6px 11px; border:1px solid var(--color-border-strong); border-radius:7px; background:var(--color-panel-raised); color:var(--color-text); font:600 11.5px var(--font-ui); cursor:pointer; white-space:nowrap; }
.pw-btn:hover:not(:disabled) { border-color:var(--color-accent); }
.pw-btn:disabled { opacity:.5; cursor:default; }
.pw-btn.primary { border-color:var(--color-accent); background:var(--color-accent); color:var(--color-accent-contrast); }
.pw-icon-btn { display:grid; place-items:center; width:28px; height:28px; padding:0; border:1px solid transparent; border-radius:6px; background:transparent; color:var(--color-text-dim); cursor:pointer; }
.pw-icon-btn:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
.pw-icon-btn:focus-visible { outline:none; border-color:var(--color-accent); color:var(--color-text); }
.pw-section-head { padding-bottom:10px; margin-bottom:14px; border-bottom:1px solid var(--color-border); }
.pw-section-title { margin:0; font:600 13.5px var(--font-ui); letter-spacing:-.005em; color:var(--color-text); }
.pw-section-desc { margin:4px 0 0; max-width:72ch; font-size:11.5px; line-height:1.6; color:var(--color-text-muted); }
.pw-section-label { font:600 10.5px var(--font-ui); letter-spacing:.14em; text-transform:uppercase; color:var(--color-text-dim); }
`;

export const CLOSE_ICON =
  '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m5 5 10 10M15 5 5 15"/></svg>';

const escape = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/**
 * Full-width page header. Pass pre-rendered `actions` markup for page-specific
 * buttons; the close button is appended last so every page closes the same way.
 */
export function pageHeader({ title, subtitle = "", actions = "", closeLabel = "Close" }) {
  return `<header class="pw-page-head">
  <div class="pw-page-head-text">
    <h2 class="pw-page-title">${escape(title)}</h2>
    ${subtitle ? `<p class="pw-page-sub">${escape(subtitle)}</p>` : ""}
  </div>
  <div class="pw-page-actions">
    ${actions}
    <button class="pw-icon-btn" type="button" data-action="close" title="${escape(closeLabel)}" aria-label="${escape(closeLabel)}">${CLOSE_ICON}</button>
  </div>
</header>`;
}

/** Section header used inside a page body (Settings sections). */
export function sectionHeader({ title, description = "" }) {
  return `<div class="pw-section-head">
  <h3 class="pw-section-title">${escape(title)}</h3>
  ${description ? `<p class="pw-section-desc">${escape(description)}</p>` : ""}
</div>`;
}
