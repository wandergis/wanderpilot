import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { findRanges, stepMatch } from "../find";
import { useT } from "../i18n";

const ALL_HIGHLIGHT = "pi-find";
const CURRENT_HIGHLIGHT = "pi-find-current";

interface HighlightRegistry {
  set(name: string, highlight: unknown): void;
  delete(name: string): void;
}

interface HighlightConstructor {
  new (...ranges: Range[]): unknown;
}

function highlightApi(): { registry: HighlightRegistry; ctor: HighlightConstructor } | undefined {
  const registry = (CSS as unknown as { highlights?: HighlightRegistry }).highlights;
  const ctor = (window as unknown as { Highlight?: HighlightConstructor }).Highlight;
  return registry && ctor ? { registry, ctor } : undefined;
}

/**
 * Walks the rendered transcript and maps every text hit to a DOM range. The
 * Custom Highlight API paints them, so React never sees injected nodes.
 */
function collectRanges(root: HTMLElement, query: string): Range[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || !node.nodeValue) return NodeFilter.FILTER_REJECT;
      const tag = parent.tagName;
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "TEXTAREA" || tag === "INPUT") {
        return NodeFilter.FILTER_REJECT;
      }
      if (parent.closest("[hidden], [aria-hidden='true'], .find-bar")) {
        return NodeFilter.FILTER_REJECT;
      }
      if (parent.checkVisibility && !parent.checkVisibility()) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const ranges: Range[] = [];
  let text = walker.nextNode() as Text | null;
  while (text) {
    for (const hit of findRanges(text.nodeValue ?? "", query)) {
      const range = document.createRange();
      range.setStart(text, hit.start);
      range.setEnd(text, hit.end);
      ranges.push(range);
    }
    text = walker.nextNode() as Text | null;
  }
  return ranges;
}

export function FindBar({
  open,
  containerRef,
  revision,
  onClose,
}: {
  open: boolean;
  containerRef: RefObject<HTMLElement | null>;
  revision: unknown;
  onClose: () => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(-1);
  const [total, setTotal] = useState(0);
  const ranges = useRef<Range[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const scrollTarget = useRef(false);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const root = containerRef.current;
    const api = highlightApi();
    if (!root) return;
    if (!query.trim()) {
      ranges.current = [];
      setTotal(0);
      setIndex(-1);
      api?.registry.delete(ALL_HIGHLIGHT);
      api?.registry.delete(CURRENT_HIGHLIGHT);
      return;
    }
    ranges.current = collectRanges(root, query);
    setTotal(ranges.current.length);
    setIndex(ranges.current.length > 0 ? 0 : -1);
    scrollTarget.current = true;
    if (api) {
      api.registry.set(ALL_HIGHLIGHT, new api.ctor(...ranges.current));
    }
  }, [open, query, revision, containerRef]);

  useEffect(() => {
    if (!open) return;
    const api = highlightApi();
    const rangesNow = ranges.current;
    if (!api) return;
    const current = rangesNow[index];
    if (!current) {
      api.registry.delete(CURRENT_HIGHLIGHT);
      return;
    }
    api.registry.set(CURRENT_HIGHLIGHT, new api.ctor(current));
    if (!scrollTarget.current) return;
    scrollTarget.current = false;
    const root = containerRef.current;
    if (!root) return;
    const box = root.getBoundingClientRect();
    const rect = current.getBoundingClientRect();
    const outside = rect.top < box.top + 72 || rect.bottom > box.bottom - 96;
    if (outside) {
      root.scrollTo({
        top: root.scrollTop + rect.top - box.top - box.height / 2,
        behavior: "smooth",
      });
    }
  }, [index, total, open, containerRef]);

  useEffect(() => {
    if (open) return;
    const api = highlightApi();
    api?.registry.delete(ALL_HIGHLIGHT);
    api?.registry.delete(CURRENT_HIGHLIGHT);
    ranges.current = [];
    setTotal(0);
    setIndex(-1);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const active = document.activeElement;
      if (active && active !== document.body && !barRef.current?.contains(active)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [open, onClose]);

  if (!open) return null;

  const navigate = (delta: number) => {
    if (total <= 0) return;
    scrollTarget.current = true;
    setIndex((current) => stepMatch(current, total, delta));
    inputRef.current?.focus();
  };

  return (
    <div
      ref={barRef}
      className="find-bar"
      data-testid="find-bar"
      role="search"
    >
      <input
        ref={inputRef}
        data-testid="find-input"
        value={query}
        placeholder={t("find.placeholder")}
        spellCheck={false}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            navigate(event.shiftKey ? -1 : 1);
          }
        }}
      />
      <span className={`find-count${query && total === 0 ? " empty" : ""}`} data-testid="find-count">
        {total > 0 ? `${index + 1}/${total}` : query ? t("find.noMatch") : ""}
      </span>
      <button
        type="button"
        className="find-btn"
        data-testid="find-prev"
        aria-label={t("find.previous")}
        disabled={total === 0}
        onClick={() => navigate(-1)}
      >
        <ChevronUp size={13} />
      </button>
      <button
        type="button"
        className="find-btn"
        data-testid="find-next"
        aria-label={t("find.next")}
        disabled={total === 0}
        onClick={() => navigate(1)}
      >
        <ChevronDown size={13} />
      </button>
      <button
        type="button"
        className="find-btn"
        data-testid="find-close"
        aria-label={t("find.close")}
        onClick={onClose}
      >
        <X size={13} />
      </button>
    </div>
  );
}
