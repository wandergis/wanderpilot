/**
 * Today's token total in the status bar.
 *
 * Tokens, not money: this strip already carries technical readouts (models,
 * engine version, theme), and a figure in tokens belongs beside them. Cost is
 * a number that needs context — which model, which price — so it stays on the
 * usage page and the chip just opens the way there.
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
  font:10.5px var(--font-mono, monospace); font-variant-numeric:tabular-nums;
  cursor:pointer; white-space:nowrap; line-height:1;
}
[data-pw-ui="usage-statusbar"] .usb-icon { display:flex; align-items:center; color:var(--color-text-muted); }
[data-pw-ui="usage-statusbar"] .usb-btn:hover .usb-icon { color:var(--color-accent); }
[data-pw-ui="usage-statusbar"] .usb-btn:hover { border-color:var(--color-border); background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="usage-statusbar"] .usb-btn:focus-visible { outline:none; border-color:var(--color-accent); color:var(--color-text); }
/* One step brighter than the words around it — enough to separate the number
   from "today", not enough to look like a different kind of control. */
[data-pw-ui="usage-statusbar"] .usb-value { font-weight:400; color:var(--color-text); opacity:.82; }
/* The hidden attribute loses to the display rule above, and an empty inline
   span still takes the parent's gap — so the zero state would leave a double
   gap where the number used to be. (No backticks here: this block lives inside
   a template literal and one would end the string.) */
[data-pw-ui="usage-statusbar"] .usb-value[hidden] { display:none; }
/* Only a hair heavier than the label: a bold, near-black number in a row of
   9.5px muted text reads as a different kind of control rather than a readout. */
[data-pw-ui="usage-statusbar"] .usb-label { color:var(--color-text-dim); }
[data-pw-ui="usage-statusbar"] .usb-unit { color:var(--color-text-dim); }
`;

/**
 * Compact token count for a status-bar chip.
 *
 * Terser than the page's formatter — the row also holds the model count and
 * the version — and it never shows a bare "0" for real usage: anything under a
 * thousand still reads as a number, but the chip hides entirely at zero.
 */
export function formatChipTokens(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `${m >= 10 ? Math.round(m) : m.toFixed(1)}M`;
  }
  if (n >= 1000) {
    const k = n / 1000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(k < 10 ? 1 : 0)}k`;
  }
  return String(Math.round(n));
}

export async function mount(root, api) {
  const t = api.i18n.scope({
    en: { "usage.chip": "today", "usage.chip.unit": "tok", "usage.chip.title": "Today's tokens · open usage" },
    "zh-CN": { "usage.chip": "今日", "usage.chip.unit": "tok", "usage.chip.title": "今日 token · 打开用量" },
  });

  root.dataset.pwUi = "usage-statusbar";
  root.innerHTML = `<style>${STYLE}</style>
    <button class="usb-btn" type="button" data-role="chip">
      <span class="usb-icon">${GAUGE}</span>
      <span class="usb-label">${t("usage.chip")}</span>
      <span class="usb-value" data-role="value"></span>
      <span class="usb-unit">${t("usage.chip.unit")}</span>
    </button>`;

  const chip = root.querySelector('[data-role="chip"]');
  const value = root.querySelector('[data-role="value"]');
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
      const today = stats?.windows?.today?.tokens ?? 0;
      // Zero tokens suppresses the *number*, not the chip. Hiding the whole chip
      // on a fresh install also hid the only entry point to the usage overlay,
      // so the panel became unreachable exactly when someone would want to look
      // at it. The chip stays; a zero just reads as blank rather than "0".
      value.textContent = today > 0 ? formatChipTokens(today) : "";
      value.hidden = today <= 0;
      chip.dataset.empty = today > 0 ? "" : "true";
    } catch {
      // A failed read leaves the last number in place rather than blanking it.
    }
  };

  void refresh();

  /**
   * Re-reads while the window is in front.
   *
   * A minute-long poll looked fine until a turn finished: the number sat stale
   * for up to a minute, which reads as "the counter is broken". Five seconds
   * costs one cached scan per tick — the service returns its cached result
   * unless the session files actually changed — and the budget is spent only
   * while the window is focused, so a background app costs nothing.
   */
  timer = window.setInterval(() => {
    if (document.visibilityState === "visible") void refresh();
  }, 5_000);

  // A turn ending is the moment the number should move; do not wait for the
  // next tick when the window regains focus after being away.
  const onVisible = () => {
    if (document.visibilityState === "visible") void refresh();
  };
  document.addEventListener("visibilitychange", onVisible);

  return () => {
    disposed = true;
    if (timer) window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}