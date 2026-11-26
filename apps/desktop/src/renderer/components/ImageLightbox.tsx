import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  Pencil,
  Scan,
  Square,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  isMeaningfulDrag,
  markFromDrag,
  MARK_COLORS,
  MARK_WIDTHS,
  paintMarks,
  pointInImage,
  type Mark,
  type MarkKind,
  type Point,
} from "../image-annotations";
import { invoke } from "../bridge";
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
  /**
   * Annotation state.
   *
   * `tool` is null while the viewer is just a viewer — pointer drags then pan
   * the image, which is the common case and must not be captured by a drawing
   * mode the user forgot was on.
   */
  /**
   * Annotation is on from the start.
   *
   * Opening an image in a workbench is almost always "look at this and probably
   * point at something"; making the pen a mode you enter first means every mark
   * costs an extra click, and people who only wanted to look are unaffected — an
   * empty canvas is still just a viewer.
   *
   * The cost is the pan gesture, so middle-drag and space-drag keep working while
   * a tool is active. See `startMark`.
   */
  const [tool, setTool] = useState<MarkKind | null>("arrow");
  const [marks, setMarks] = useState<Mark[]>([]);
  const [color, setColor] = useState(MARK_COLORS[0]);
  const [width, setWidth] = useState(MARK_WIDTHS[1]);
  const [draft, setDraft] = useState<Mark | null>(null);
  const markStart = useRef<Point | null>(null);
  /**
   * The tool that started the stroke.
   *
   * moveMark and endMark read `tool` from their closure. A stroke starts on
   * pointerdown and the next move arrives after at least one render, so those
   * handlers can still be the ones built with tool = null or with a different
   * kind. A pen stroke whose handler believed it was an arrow fell back to
   * [start, end] — one straight line, which is exactly what the freehand brush
   * looked like once saved. Decide the kind once, at pointerdown.
   */
  const strokeTool = useRef<MarkKind | null>(null);
  const markPath = useRef<Point[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const panRef = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  /** Space held: drag pans instead of drawing, the gesture Photoshop taught. */
  const spaceHeld = useRef(false);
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

  /** Where the picture is drawn, in viewport coordinates. */
  const imageRect = useCallback(() => {
    const image = imageRef.current;
    if (!image) return null;
    const r = image.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }, []);

  /**
   * Repaints the overlay canvas.
   *
   * The canvas is sized to the natural image and then laid over the displayed
   * picture, so drawing uses image pixels while the viewer shows any zoom. It
   * must run whenever the marks change and whenever the image resizes, which is
   * why it keys off `natural` and `scale` as well.
   */
  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const r = imageRect();
    if (!canvas || !r || !natural) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    canvas.style.width = `${r.width}px`;
    canvas.style.height = `${r.height}px`;
    canvas.style.left = `${r.left}px`;
    canvas.style.top = `${r.top}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    // Marks are fractions of the picture, so paint into a viewport-sized frame.
    paintMarks(ctx, [...marks, ...(draft ? [draft] : [])], { width: r.width, height: r.height });
  }, [draft, imageRect, marks, natural]);

  // No `scale` dependency: `paint` reads the picture's live bounding box, so a
  // zoom change is already reflected by the time it runs.
  useLayoutEffect(() => {
    paint();
  }, [paint]);

  useEffect(() => {
    if (natural) return undefined;
    const onResize = () => paint();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [natural, paint]);

  const startMark = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!tool) return;
    const r = imageRect();
    if (!r) return;
    event.preventDefault();
    event.stopPropagation();
    const start = pointInImage(event.clientX, event.clientY, r);
    markStart.current = start;
    strokeTool.current = tool;
    markPath.current = [start];
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const moveMark = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (panRef.current) {
      movePan(event);
      return;
    }
    const start = markStart.current;
    const kind = strokeTool.current;
    if (!kind || !start) return;
    const r = imageRect();
    if (!r) return;
    const current = pointInImage(event.clientX, event.clientY, r);
    if (kind === "pen") markPath.current = [...markPath.current, current];
    setDraft(
      markFromDrag({
        id: "draft",
        kind,
        start,
        end: current,
        path: markPath.current,
        color,
        width,
      }),
    );
  };

  const endMark = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (panRef.current) {
      endPan(event);
      return;
    }
    const start = markStart.current;
    const kind = strokeTool.current;
    markStart.current = null;
    strokeTool.current = null;
    if (!kind || !start) return;
    const r = imageRect();
    // Snapshot the path before the state update. `markFromDrag` keeps the array it
    // is given, and the updater below runs later — after `markPath.current` has
    // already been reset to []. The stroke therefore reached `marks` with an empty
    // path and fell back to its two endpoints: a freehand curve became one straight
    // line, but only once it was committed, so the preview looked right.
    const path = [...markPath.current];
    if (r) {
      const end = pointInImage(event.clientX, event.clientY, r);
      // A click that did not move is not a mark; it would leave a stray dot.
      if (isMeaningfulDrag(start, end)) {
        setMarks((previous) => [
          ...previous,
          markFromDrag({
            id: `m${previous.length + 1}-${Date.now()}`,
            kind,
            start,
            end,
            path,
            color,
            width,
          }),
        ]);
      }
    }
    markPath.current = [];
    setDraft(null);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };

  /** Flattens the picture and its marks into PNG bytes. */
  const exportBytes = useCallback(async (): Promise<Uint8Array | undefined> => {
    const image = imageRef.current;
    if (!image || !src) return undefined;
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(image, 0, 0);
    paintMarks(ctx, marks, { width: canvas.width, height: canvas.height });
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) return undefined;
    return new Uint8Array(await blob.arrayBuffer());
  }, [marks, src]);

  const copyImage = async () => {
    const bytes = await exportBytes();
    if (!bytes) return;
    const ok = await invoke<boolean>("ui:copy-image-bytes", bytes).catch(() => false);
    await invoke(
      "ui:toast",
      t(ok ? "chat.turnResult.copiedImage" : "chat.turnResult.copyImageFailed"),
      ok ? "success" : "error",
    ).catch(() => {});
  };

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
    // Space turns a drag into a pan, since a drawing tool owns the primary button
    // now. Tracked with keydown/keyup rather than the pointer event because the key
    // is held before the drag starts.
    const trackSpace = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      event.preventDefault();
      spaceHeld.current = true;
    };
    const releaseSpace = (event: KeyboardEvent) => {
      if (event.code === "Space") spaceHeld.current = false;
    };
    const releaseOnBlur = () => {
      spaceHeld.current = false;
    };
    window.addEventListener("keydown", trackSpace);
    window.addEventListener("keyup", releaseSpace);
    window.addEventListener("blur", releaseOnBlur);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", trackSpace);
      window.removeEventListener("keyup", releaseSpace);
      window.removeEventListener("blur", releaseOnBlur);
      spaceHeld.current = false;
    };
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
            {/* Annotation tools. `tool` null means "viewer only", which is why
                the first button toggles rather than selecting a mode. */}
            {src ? (
              <>
                <button
                  type="button"
                  className={`image-lightbox-icon${tool ? " is-active" : ""}`}
                  title={t("chat.turnResult.annotate")}
                  aria-label={t("chat.turnResult.annotate")}
                  aria-pressed={tool !== null}
                  data-testid="lightbox-annotate"
                  onClick={() => {
                    setTool(tool ? null : "arrow");
                    setDraft(null);
                    markStart.current = null;
                  }}
                >
                  <Pencil size={13} />
                </button>
                {tool ? (
                  <span className="image-lightbox-tools">
                    {([
                      ["arrow", ArrowUpRight, "chat.turnResult.toolArrow"],
                      ["rect", Square, "chat.turnResult.toolRect"],
                      ["pen", Pencil, "chat.turnResult.toolPen"],
                    ] as const).map(([kind, Icon, label]) => (
                      <button
                        key={kind}
                        type="button"
                        className={`image-lightbox-icon${tool === kind ? " is-active" : ""}`}
                        data-testid={`mark-tool-${kind}`}
                        title={t(label)}
                        aria-label={t(label)}
                        aria-pressed={tool === kind}
                        onClick={() => setTool(kind)}
                      >
                        <Icon size={13} />
                      </button>
                    ))}
                    <span className="image-lightbox-swatches">
                      {MARK_COLORS.map((value) => (
                        <button
                          key={value}
                          type="button"
                          className={`image-lightbox-swatch${color === value ? " is-active" : ""}`}
                          style={{ background: value }}
                          title={t("chat.turnResult.markColor")}
                          aria-label={t("chat.turnResult.markColor")}
                          aria-pressed={color === value}
                          onClick={() => setColor(value)}
                        />
                      ))}
                    </span>
                    {MARK_WIDTHS.map((value, i) => (
                      <button
                        key={value}
                        type="button"
                        className={`image-lightbox-icon${width === value ? " is-active" : ""}`}
                        title={t("chat.turnResult.markWidth")}
                        aria-label={`${t("chat.turnResult.markWidth")} ${i + 1}`}
                        aria-pressed={width === value}
                        onClick={() => setWidth(value)}
                      >
                        <span
                          className="image-lightbox-width-dot"
                          style={{ width: `${4 + i * 3}px`, height: `${4 + i * 3}px` }}
                        />
                      </button>
                    ))}
                    <button
                      type="button"
                      className="image-lightbox-icon"
                      title={t("chat.turnResult.undoMark")}
                      aria-label={t("chat.turnResult.undoMark")}
                      disabled={marks.length === 0}
                      onClick={() => setMarks((previous) => previous.slice(0, -1))}
                    >
                      <Undo2 size={13} />
                    </button>
                    <button
                      type="button"
                      className="image-lightbox-icon"
                      title={t("chat.turnResult.clearMarks")}
                      aria-label={t("chat.turnResult.clearMarks")}
                      disabled={marks.length === 0}
                      onClick={() => setMarks([])}
                    >
                      <Trash2 size={13} />
                    </button>
                  </span>
                ) : null}
                <button
                  type="button"
                  className="image-lightbox-icon"
                  title={t("chat.turnResult.copyImage")}
                  aria-label={t("chat.turnResult.copyImage")}
                  data-testid="lightbox-copy"
                  onClick={() => void copyImage()}
                >
                  <Copy size={13} />
                </button>
              </>
            ) : null}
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
          className={`image-lightbox-stage${dragging ? " is-dragging" : ""}${
            tool ? " is-annotating" : ""
          }`}
          ref={stageRef}
          // In annotation mode the pointer draws instead of panning: a drag that
          // both moved the picture and drew on it would be impossible to aim.
          onPointerDown={tool ? startMark : startPan}
          onPointerMove={tool ? moveMark : movePan}
          onPointerUp={tool ? endMark : endPan}
          onPointerCancel={tool ? endMark : endPan}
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
          {/* Absolutely positioned over the picture. Kept out of the layout so
              zooming and panning are unaffected by it. */}
          <canvas ref={canvasRef} className="image-lightbox-marks" aria-hidden="true" />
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
