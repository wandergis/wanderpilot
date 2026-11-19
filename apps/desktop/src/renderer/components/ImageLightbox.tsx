import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Loader2, Scan, X, ZoomIn, ZoomOut } from "lucide-react";
import { useT } from "../i18n";

export interface LightboxAction {
  key: string;
  label: string;
  icon?: ReactNode;
  /** Secondary actions render as icon buttons with a tooltip. */
  iconOnly?: boolean;
  onClick: () => void;
}

export interface LightboxItem {
  key: string;
  name: string;
  /** Shown as the header tooltip; defaults to `name`. */
  caption?: string;
  /** Inline source, e.g. a data URL. */
  src?: string;
  /** Lazy full-size source, used when `src` is a low-res thumbnail. */
  load?: () => Promise<string | undefined>;
  actions?: LightboxAction[];
}

/**
 * Framed image viewer shared by composer attachments, user messages, tool
 * images and the turn result gallery. The app stays visible behind the scrim;
 * arrow keys navigate, Esc closes, clicking outside the frame closes.
 */
export function ImageLightbox({
  items,
  index,
  onIndex,
  onClose,
}: {
  items: LightboxItem[];
  index: number;
  onIndex: (next: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  const item = items[index];
  const [src, setSrc] = useState<string | undefined>(item?.src);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [fitScale, setFitScale] = useState(1);
  const [measured, setMeasured] = useState(false);
  /** `null` keeps the viewer on fit; a number is a user-chosen zoom. */
  const [zoom, setZoom] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const panRef = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  /** Scroll correction applied in the same commit as the new scale. */
  const anchorRef = useRef<{
    relX: number;
    relY: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const loadRef = useRef(item?.load);
  loadRef.current = item?.load;

  useEffect(() => {
    setNatural(null);
    setFitScale(1);
    setMeasured(false);
    setZoom(null);
    let active = true;
    if (item?.src) {
      setSrc(item.src);
      return;
    }
    setSrc(undefined);
    void loadRef.current?.().then((next) => {
      if (active) setSrc(next);
    });
    return () => {
      active = false;
    };
  }, [item?.key, item?.src]);

  /**
   * A data URL that the message already decoded can be `complete` before React
   * attaches `onLoad`, so the zoom controls would never appear. Read the
   * intrinsic size as a fallback.
   */
  useEffect(() => {
    const image = imageRef.current;
    if (image?.complete && image.naturalWidth > 0) {
      setNatural({ width: image.naturalWidth, height: image.naturalHeight });
    }
  }, [src]);

  const measure = useCallback(() => {
    const stage = stageRef.current;
    if (!stage || !natural) return;
    const style = getComputedStyle(stage);
    const padX = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
    const padY = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
    const width = Math.max(120, stage.clientWidth - padX);
    const height = Math.max(120, stage.clientHeight - padY);
    // Long screenshots stay readable at fit-width and scroll; everything else
    // is shown whole first, like the OS image viewers.
    const long = natural.height / natural.width >= 1.8;
    const contain = Math.min(width / natural.width, height / natural.height);
    const fitWidth = Math.min(1, width / natural.width);
    setFitScale(Math.max(0.05, Math.min(1, long ? fitWidth : contain)));
    setMeasured(true);
  }, [natural]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    measure();
    if (typeof ResizeObserver !== "function") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(() => measure());
    observer.observe(stage);
    return () => observer.disconnect();
  }, [measure]);

  const scale = zoom ?? fitScale;
  // Wheel events can arrive between commits, so handlers read the live scale
  // instead of the value captured when the listener was registered.
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  /**
   * Zooms around a point so whatever sits under the cursor stays put. Without
   * explicit coordinates the viewport centre is used.
   */
  const zoomAround = useCallback((next: number, clientX?: number, clientY?: number) => {
    const clamped = Math.max(0.05, Math.min(4, next));
    const stage = stageRef.current;
    const image = imageRef.current;
    if (Math.abs(clamped - scaleRef.current) < 0.0001) {
      anchorRef.current = null;
      return;
    }
    if (stage && image) {
      const rect = stage.getBoundingClientRect();
      const x = clientX ?? rect.left + stage.clientWidth / 2;
      const y = clientY ?? rect.top + stage.clientHeight / 2;
      // Anchor in image space: scroll offsets mean different things while the
      // image is still centred and not yet overflowing.
      const box = image.getBoundingClientRect();
      anchorRef.current = {
        relX: (x - box.left) / box.width,
        relY: (y - box.top) / box.height,
        clientX: x,
        clientY: y,
      };
    }
    setZoom(clamped);
  }, []);

  /**
   * Re-anchor in the layout phase: waiting for `requestAnimationFrame` paints
   * one frame at the new scale with the old scroll, which reads as a shake.
   */
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const stage = stageRef.current;
    const image = imageRef.current;
    if (!anchor || !stage || !image) return;
    anchorRef.current = null;
    const box = image.getBoundingClientRect();
    stage.scrollLeft += box.left + anchor.relX * box.width - anchor.clientX;
    stage.scrollTop += box.top + anchor.relY * box.height - anchor.clientY;
  }, [scale]);

  const zoomTo = useCallback((next: number) => zoomAround(next), [zoomAround]);

  // Wheel zooms around the cursor; the stage only scrolls, so the page behind
  // never moves. Ctrl+wheel arrives from trackpad pinch and is more sensitive.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !natural) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0025));
      zoomAround(scaleRef.current * factor, event.clientX, event.clientY);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [natural, zoomAround]);

  const startPan = (event: React.PointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage || event.button !== 0) return;
    panRef.current = {
      x: event.clientX,
      y: event.clientY,
      left: stage.scrollLeft,
      top: stage.scrollTop,
    };
    setDragging(true);
    stage.setPointerCapture(event.pointerId);
  };

  const movePan = (event: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    const stage = stageRef.current;
    if (!pan || !stage) return;
    stage.scrollLeft = pan.left - (event.clientX - pan.x);
    stage.scrollTop = pan.top - (event.clientY - pan.y);
  };

  const endPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (panRef.current === null) return;
    panRef.current = null;
    setDragging(false);
    const stage = stageRef.current;
    if (stage?.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (!event.metaKey && !event.ctrlKey && !event.altKey && natural) {
        if (event.key === "+" || event.key === "=") {
          event.preventDefault();
          zoomTo(scale * 1.25);
        } else if (event.key === "-" || event.key === "_") {
          event.preventDefault();
          zoomTo(scale / 1.25);
        } else if (event.key === "0") {
          event.preventDefault();
          setZoom(null);
        } else if (event.key === "1") {
          event.preventDefault();
          setZoom(1);
        }
      }
      if (items.length < 2) return;
      if (event.key === "ArrowRight") onIndex((index + 1) % items.length);
      if (event.key === "ArrowLeft") onIndex((index - 1 + items.length) % items.length);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, items.length, natural, onClose, onIndex, scale, zoomTo]);

  if (!item) return null;
  const step = (delta: number) => onIndex((index + delta + items.length) % items.length);

  return createPortal(
    <div className="image-lightbox-scrim" onClick={onClose}>
      <div
        className="image-lightbox"
        role="dialog"
        aria-modal="true"
        aria-label={item.name}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="image-lightbox-head">
          <span className="image-lightbox-name" title={item.caption ?? item.name}>
            {item.name}
          </span>
          {src && natural ? (
            <span className="image-lightbox-zoom">
              <button
                type="button"
                className="image-lightbox-icon"
                title={t("chat.turnResult.zoomOut")}
                aria-label={t("chat.turnResult.zoomOut")}
                onClick={() => zoomTo(scale / 1.25)}
              >
                <ZoomOut size={14} />
              </button>
              <button
                type="button"
                className="image-lightbox-zoom-level"
                title={t("chat.turnResult.actualSize")}
                onClick={() => setZoom(1)}
              >
                {Math.round(scale * 100)}%
              </button>
              <button
                type="button"
                className="image-lightbox-icon"
                title={t("chat.turnResult.zoomIn")}
                aria-label={t("chat.turnResult.zoomIn")}
                onClick={() => zoomTo(scale * 1.25)}
              >
                <ZoomIn size={14} />
              </button>
              <button
                type="button"
                className="image-lightbox-icon"
                title={t("chat.turnResult.fitImage")}
                aria-label={t("chat.turnResult.fitImage")}
                onClick={() => setZoom(null)}
              >
                <Scan size={13} />
              </button>
            </span>
          ) : null}
          <span className="image-lightbox-actions">
            {item.actions?.map((action) => (
              <button
                type="button"
                key={action.key}
                className={action.iconOnly ? "image-lightbox-icon" : "image-lightbox-action"}
                title={action.label}
                aria-label={action.label}
                onClick={action.onClick}
              >
                {action.icon}
                {action.iconOnly ? null : <span>{action.label}</span>}
              </button>
            ))}
            <button
              type="button"
              className="image-lightbox-icon"
              title={t("chat.turnResult.closePreview")}
              aria-label={t("chat.turnResult.closePreview")}
              onClick={onClose}
            >
              <X size={14} />
            </button>
          </span>
        </header>
        <div
          className={`image-lightbox-stage${dragging ? " is-dragging" : ""}`}
          ref={stageRef}
          onPointerDown={startPan}
          onPointerMove={movePan}
          onPointerUp={endPan}
          onPointerCancel={endPan}
        >
          {src ? (
            <img
              ref={imageRef}
              src={src}
              alt={item.name}
              draggable={false}
              style={
                measured && natural
                  ? {
                      // Keep sub-pixel sizes: rounding on every wheel step makes
                      // the anchored point drift by a pixel and reads as jitter.
                      width: `${Math.max(1, natural.width * scale)}px`,
                      height: `${Math.max(1, natural.height * scale)}px`,
                    }
                  : { maxWidth: "100%", maxHeight: "100%" }
              }
              onLoad={(event) => {
                const image = event.currentTarget;
                setNatural({ width: image.naturalWidth, height: image.naturalHeight });
              }}
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => {
                event.stopPropagation();
                setZoom(zoom === null ? 1 : null);
              }}
            />
          ) : (
            <span className="image-lightbox-loading">
              <Loader2 className="spin" size={16} />
              {t("chat.turnResult.loadingImage")}
            </span>
          )}
        </div>
        {items.length > 1 ? (
          <>
            <button
              type="button"
              className="image-lightbox-nav prev"
              aria-label={t("chat.turnResult.previousImage")}
              title={t("chat.turnResult.previousImage")}
              onClick={() => step(-1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="image-lightbox-nav next"
              aria-label={t("chat.turnResult.nextImage")}
              title={t("chat.turnResult.nextImage")}
              onClick={() => step(1)}
            >
              <ChevronRight size={18} />
            </button>
            <span className="image-lightbox-count">
              {index + 1} / {items.length}
            </span>
          </>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
