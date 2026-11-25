/**
 * Drag a rectangle over the page, get its bounds.
 *
 * The browser panel can already capture the whole page and let the user annotate
 * *elements* for the agent to change. Neither answers "look at this bit" — a
 * region the user wants to keep, send, or ask about. This is the selection half;
 * the capture is `browser.captureImage`.
 *
 * Coordinates come back in CSS pixels relative to the page area, which is what
 * `captureImage` expects. The overlay itself may be scaled by page zoom, so
 * nothing here converts units — it measures against the element it was given.
 */

/**
 * Normalises a drag into a positive-size rectangle.
 *
 * Dragging up-and-left produces negative width/height; browsers disagree about
 * what that means for a clip, so it is fixed here rather than at the call site.
 */
export function normalizeRect(start, end) {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return {
    x,
    y,
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

/** A drag this small is a click, not a selection. */
export const MIN_SELECTION = 6;

/** True when the rectangle is big enough to be worth capturing. */
export function isUsableRect(rect) {
  return Boolean(rect) && rect.width >= MIN_SELECTION && rect.height >= MIN_SELECTION;
}

/**
 * Turns pointer coordinates into page-area coordinates.
 *
 * `host` is the element the selection is drawn over — the webview's box. The
 * overlay covers it exactly, so subtracting its origin is the whole conversion.
 */
export function toPagePoint(clientX, clientY, host) {
  const r = host.getBoundingClientRect();
  return {
    x: clamp(clientX - r.left, 0, r.width),
    y: clamp(clientY - r.top, 0, r.height),
  };
}

function clamp(value, min, max) {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Shows a dimmed overlay with a live selection rectangle.
 *
 * Returns a promise that resolves to the chosen rectangle, or null when the user
 * cancels (Escape, or a press without a drag). The overlay is created inside the
 * page's own DOM rather than as a separate window: the capture reads the guest,
 * so the overlay must not cover it — it is `pointer-events` only, painted with
 * a huge `box-shadow` that dims everything outside the selection while leaving
 * the selected pixels untouched.
 */
export function selectRegion(host, { t } = {}) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "b-region";
    const box = document.createElement("div");
    box.className = "b-region-box";
    const hint = document.createElement("div");
    hint.className = "b-region-hint";
    hint.textContent = t ? t("browser.regionHint") : "Drag to select, Esc to cancel";
    overlay.append(box, hint);
    host.append(overlay);

    let start = null;
    let current = null;

    const cleanup = (result) => {
      overlay.remove();
      document.removeEventListener("keydown", onKey, true);
      resolve(result);
    };

    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      cleanup(null);
    };

    const paint = () => {
      if (!start || !current) {
        box.style.width = "0px";
        box.style.height = "0px";
        return;
      }
      const rect = normalizeRect(start, current);
      box.style.left = `${rect.x}px`;
      box.style.top = `${rect.y}px`;
      box.style.width = `${rect.width}px`;
      box.style.height = `${rect.height}px`;
    };

    overlay.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      start = toPagePoint(event.clientX, event.clientY, host);
      current = start;
      paint();
      overlay.setPointerCapture?.(event.pointerId);
    });

    overlay.addEventListener("pointermove", (event) => {
      if (!start) return;
      current = toPagePoint(event.clientX, event.clientY, host);
      paint();
    });

    const finish = () => {
      if (!start || !current) return cleanup(null);
      const rect = normalizeRect(start, current);
      if (!isUsableRect(rect)) return cleanup(null);
      cleanup(rect);
    };

    overlay.addEventListener("pointerup", finish);
    overlay.addEventListener("pointercancel", () => cleanup(null));
    document.addEventListener("keydown", onKey, true);
  });
}