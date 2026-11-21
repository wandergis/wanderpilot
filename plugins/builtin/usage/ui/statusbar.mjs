/**
 * Today's spend in the status bar.
 *
 * The token counter already lives here, so the money goes next to it rather
 * than getting an entrance of its own: seeing today's cost without asking is
 * the point, and it is the only place the number is guaranteed to be in view.
 *
 * Clicking opens the usage page.
 */

/**
 * A gauge/dial.
 *
 * Chosen over a coin or a chart: coins suggest billing, a chart suggests a
 * report, and this is neither — it is "how much have I spent today", which is
 * a meter reading. Drawn at 13px to match the theme switcher beside it.
 */
/**
 * A speedometer needle.
 *
 * Earlier attempts drew a filled arc plus a wedge, which at 14px merged into an
 * unreadable blob. Three strokes — an arc, a needle, a hub — stay distinct at
 * this size because each is a separate shape with its own direction.
 */
const GAUGE =
  '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.4 14.6a7.2 7.2 0 1 1 13.2 0"/><path d="M10 14.6l3.1-4.6"/></svg>';

const STYLE = `
[data-pw-ui="usage-statusbar"] { display:inline-flex; align-items:center; }
[data-pw-ui="usage-statusbar"] .usb-btn {
  display:inline-flex; align-items:center; gap:4px;
  padding:2px 5px; border:1px solid transparent; border-radius:5px;
  background:transparent; color:var(--color-text-muted);
  /* Matches .status-mono beside it; a larger chip in this bar reads as a
     different class of control than the plain text around it. */
  font:9.5px var(--font-mono, monospace); font-variant-numeric:tabular-nums;
  cursor:pointer; white-space:nowrap; line-height:1;
}
[data-pw-ui="usage-statusbar"] .usb-icon { display:flex; align-items:center; color:var(--color-text-muted); }
[data-pw-ui="usage-statusbar"] .usb-btn:hover .usb-icon { color:var(--color-accent); }
[data-pw-ui="usage-statusbar"] .usb-btn:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="usage-statusbar"] .usb-btn:focus-visible { outline:none; border-color:var(--color-accent); color:var(--color-text); }
[data-pw-ui="usage-statusbar"] .usb-cost { color:var(--color-text); font-weight:600; }
[data-pw-ui="usage-statusbar"] .usb-label { color:var(--color-text-dim); }
`;

/**
 * Compact money for a status-bar chip.
 *
 * Wider ranges than the page's formatter, because this line competes for space
 * with the model count and the version.
 */
export function formatChipCost(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "$0";
  if (n < 0.01) return "<$0.01";
  if (n < 100) return `$${n.toFixed(2)}`;
  if (n < 1000) return `$${Math.round(n)}`;
  return `$${(n / 1000).toFixed(1)}k`;
}

export async function mount(root, api) {
  const t = api.i18n.scope({
    en: { "usage.chip": "today", "usage.chip.title": "Open usage" },
    "zh-CN": { "usage.chip": "今日", "usage.chip.title": "打开用量" },
  });

  root.dataset.pwUi = "usage-statusbar";
  root.innerHTML = `<style>${STYLE}</style>
    <button class="usb-btn" type="button" data-role="chip" hidden>
      <span class="usb-icon">${GAUGE}</span>
      <span class="usb-cost" data-role="cost"></span>
      <span class="usb-label">${t("usage.chip")}</span>
    </button>`;

  const chip = root.querySelector('[data-role="chip"]');
  const cost = root.querySelector('[data-role="cost"]');
  chip.title = t("usage.chip.title");
  chip.addEventListener("click", () => {
    void api.services.commands.invoke("usage.open").catch(() => {});
  });

  let disposed = false;
  let timer;

  const refresh = async () => {
    try {
      const stats = await api.services.agent.usage();
      if (disposed) return;
      const today = stats?.windows?.today?.cost ?? 0;
      // Hidden until there is something to show: a permanent "$0 today" is
      // noise on a fresh install.
      const worthShowing = (stats?.windows?.all?.calls ?? 0) > 0;
      chip.hidden = !worthShowing;
      if (worthShowing) cost.textContent = formatChipCost(today);
    } catch {
      // A failed read leaves the last number in place rather than blanking it.
    }
  };

  void refresh();
  // The number moves as turns complete; a slow poll is enough and costs one
  // cached scan per tick (the service short-circuits within its TTL).
  timer = window.setInterval(() => void refresh(), 60_000);

  return () => {
    disposed = true;
    if (timer) window.clearInterval(timer);
  };
}