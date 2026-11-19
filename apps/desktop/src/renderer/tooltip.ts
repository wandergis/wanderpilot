const SHOW_DELAY = 320;

const titleHost = (event: Event) => {
  const element = (event.target as Element | null)?.closest?.("[title]");
  return element instanceof HTMLElement ? element : undefined;
};

/**
 * Takes over native `title` tooltips so every plugin and shell control gets the
 * same fast, theme-aware bubble. The attribute is restored on leave so other
 * consumers still see it.
 */
export function installTooltips(): () => void {
  let bubble: HTMLDivElement | undefined;
  let timer: number | undefined;
  let active: HTMLElement | undefined;
  let savedTitle: string | undefined;

  const ensureBubble = () => {
    if (bubble) return bubble;
    bubble = document.createElement("div");
    bubble.className = "app-tooltip";
    bubble.setAttribute("role", "tooltip");
    bubble.hidden = true;
    document.body.append(bubble);
    return bubble;
  };

  const hide = () => {
    window.clearTimeout(timer);
    timer = undefined;
    if (bubble) {
      bubble.classList.remove("visible");
      bubble.hidden = true;
    }
    if (active && savedTitle !== undefined && active.isConnected && !active.hasAttribute("title")) {
      active.setAttribute("title", savedTitle);
    }
    active = undefined;
    savedTitle = undefined;
  };

  const place = (target: HTMLElement) => {
    const node = ensureBubble();
    node.hidden = false;
    const anchor = target.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    const gap = 8;
    // Toolbars pack icon buttons tightly, so a side bubble covers the next
    // control. Prefer above the anchor, then below, and only fall back to the
    // side when neither vertical slot fits.
    let left = anchor.left + anchor.width / 2 - box.width / 2;
    let top = anchor.top - box.height - gap;
    if (top < 6) top = anchor.bottom + gap;
    if (top + box.height > window.innerHeight - 6) {
      top = anchor.top + anchor.height / 2 - box.height / 2;
      left = anchor.right + gap;
      if (left + box.width > window.innerWidth - 6) left = anchor.left - box.width - gap;
    }
    left = Math.min(Math.max(6, left), window.innerWidth - box.width - 6);
    top = Math.min(Math.max(6, top), window.innerHeight - box.height - 6);
    node.style.left = `${Math.round(left)}px`;
    node.style.top = `${Math.round(top)}px`;
    node.classList.add("visible");
  };

  const schedule = (target: HTMLElement, delay = SHOW_DELAY) => {
    hide();
    const text = target.getAttribute("title")?.trim();
    if (!text) return;
    active = target;
    savedTitle = text;
    target.removeAttribute("title");
    timer = window.setTimeout(() => {
      if (!active || !active.isConnected) return;
      const node = ensureBubble();
      node.textContent = text;
      place(active);
    }, delay);
  };

  const onOver = (event: PointerEvent) => {
    const target = titleHost(event);
    if (!target) return;
    if (event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return;
    schedule(target);
  };

  const onOut = (event: PointerEvent) => {
    if (!active) return;
    const related = event.relatedTarget;
    if (related instanceof Node && active.contains(related)) return;
    hide();
  };

  const onFocusIn = (event: FocusEvent) => {
    const target = titleHost(event);
    if (target && !target.matches(":hover")) schedule(target, 120);
  };

  document.addEventListener("pointerover", onOver);
  document.addEventListener("pointerout", onOut);
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("pointerdown", hide);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hide();
  });
  document.addEventListener("scroll", hide, true);
  window.addEventListener("blur", hide);
  window.addEventListener("resize", hide);

  return () => {
    hide();
    bubble?.remove();
    document.removeEventListener("pointerover", onOver);
    document.removeEventListener("pointerout", onOut);
    document.removeEventListener("focusin", onFocusIn);
    document.removeEventListener("pointerdown", hide);
    document.removeEventListener("scroll", hide, true);
    window.removeEventListener("blur", hide);
    window.removeEventListener("resize", hide);
  };
}
