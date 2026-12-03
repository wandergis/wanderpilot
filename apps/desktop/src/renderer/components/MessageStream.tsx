import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CircleSlash,
  Archive,
  ArrowDown,
  Ban,
  Brain,
  Check,
  ChevronDown,
  MousePointer2,
  ChevronRight,
  Command,
  Copy,
  CornerDownRight,
  ExternalLink,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  ImageOff,
  Layers,
  Loader2,
  MessageSquare,
  Pencil,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Terminal,
} from "lucide-react";
import {
  resolveChatBlock,
  type ChatItem,
  type PluginSnapshot,
  type TokenUsage,
  type WorkbenchSnapshot,
} from "@wanderpilot/plugin-api";
import { formatQuantity } from "@wanderpilot/plugin-api/format";
import { useI18n, useT } from "../i18n";
import { invoke } from "../bridge";
import { hasLaterAssistantText, runIntentKind } from "../run-intent";
import { parseAnnotationMessage, type AnnotationMessage } from "../annotation-message";
import {
  collapseStateTools,
  groupConversation,
  type RunStep,
} from "../chat-grouping";
import { duplicatedScreenshotPaths, hidesBrowserScreenshot } from "../chat-artifacts";
import { slashLabel, splitUserCommand } from "../slash";
import { actionableError, missingModelId } from "../actionable-error";
import type { PluginRuntime } from "../plugin-runtime";
import { SlashIcon } from "./SlashIcon";
import { pickAnchor, recallScroll, rememberScroll } from "../scroll-memory";
import { canLeaveBottom, leavesTail, nextFollow, reachesBottom, sticksToBottom } from "../follow-scroll";
import { easeScrollTo, scrollDuration } from "../smooth-scroll";
import { streamedToolPreview } from "../tool-preview";
import {
  formatMessageTime,
  formatWorkedDuration,
  turnElapsedMs,
  turnFinishedAt,
} from "../turn-timing";
import { isFinalAssistantText, turnUsage } from "../turn-usage";
import { turnOutcomes, type TurnResult, type TurnOutcome } from "../turn-result";
import { ChatBlockView } from "./ChatBlock";
import { FindBar } from "./FindBar";
import { ImageLightbox } from "./ImageLightbox";
import { imageFileActions } from "./image-actions";
import { Markdown } from "./Markdown";
import { TurnResultCard } from "./TurnResultCard";
import { WorkbenchBar } from "./WorkbenchBar";
import { WorkspaceCwdContext } from "../workspace-cwd";
import { referencedArtifacts } from "@wanderpilot/plugin-api/artifact-refs";

type ToolItem = Extract<ChatItem, { kind: "tool" }>;

function relativeTime(iso: string, t: ReturnType<typeof useT>): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return t("time.now");
  if (minutes < 60) return t("time.minutes", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t("time.hours", { count: hours });
  return t("time.days", { count: Math.round(hours / 24) });
}

function ThinkingRow({
  thinking,
  startedAt,
  endedAt,
  live,
  inGroup = false,
}: {
  thinking: string;
  startedAt?: number;
  endedAt?: number;
  live: boolean;
  inGroup?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(live);
  const touched = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [live]);

  useEffect(() => {
    if (!touched.current) setOpen(live);
  }, [live]);

  useEffect(() => {
    if (!live || !open) return;
    const node = bodyRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [thinking, live, open]);

  const duration = startedAt
    ? Math.max(0, (endedAt ?? (live ? now : startedAt)) - startedAt)
    : undefined;
  const label = live
    ? t("chat.thinking.live", { seconds: ((duration ?? 0) / 1000).toFixed(1) })
    : duration !== undefined
      ? t("chat.thinking.done", { duration: formatDuration(duration) })
      : t("chat.thinking.label");

  return (
    <div
      className={`thought-row${live ? " live" : ""}${open ? " open" : ""}${inGroup ? " in-group" : ""}`}
      data-testid="thought-row"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          touched.current = true;
          setOpen((value) => !value);
        }}
      >
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <span className="thought-icon">
          <Brain size={12} />
        </span>
        <span>{label}</span>
      </button>
      {open ? (
        <div className="thought-body" ref={bodyRef}>
          {thinking}
        </div>
      ) : null}
    </div>
  );
}

/** User message with expand/collapse for long content */
function UserMessage({ text }: { text: string }) {
  const t = useT();
  const [isExpanded, setIsExpanded] = useState(false);
  const [needsExpand, setNeedsExpand] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const MAX_HEIGHT = 250; // ~10 lines

  useEffect(() => {
    if (contentRef.current) {
      const scrollHeight = contentRef.current.scrollHeight;
      setNeedsExpand(scrollHeight > MAX_HEIGHT);
    }
  }, [text]);

  return (
    <div className="user-message-container">
      <div
        ref={contentRef}
        className={`user-message-content ${isExpanded ? "expanded" : ""}`}
        style={{ maxHeight: isExpanded ? "none" : `${MAX_HEIGHT}px` }}
      >
        {text}
        {needsExpand && !isExpanded && (
          <div className="user-message-fade" />
        )}
      </div>
      {needsExpand && (
        <button
          type="button"
          className="user-message-toggle"
          onClick={() => setIsExpanded(!isExpanded)}
          aria-expanded={isExpanded}
        >
          {isExpanded ? t("chat.userMessage.showLess") : t("chat.userMessage.showMore")}
        </button>
      )}
    </div>
  );
}

/**
 * A browser annotation prompt, shown as one chip instead of its twenty lines.
 *
 * The prompt itself is unchanged — only the transcript view is. Collapsed it is a
 * single capsule; expanded it lists each mark with its comment, which is what the
 * user needs to check before sending anyway.
 */
function AnnotationMessageView({ message }: { message: AnnotationMessage }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const count = message.entries.length;
  const host = message.page ? message.page.replace(/^https?:\/\//, "").replace(/\/.*$/, "") : "";

  return (
    <div className="annotation-message" data-testid="annotation-message">
      <button
        type="button"
        className="annotation-chip"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <MousePointer2 size={12} />
        <span className="annotation-chip-label">
          {t("chat.annotation.chip", { count: String(count) })}
        </span>
        {host ? <span className="annotation-chip-host">{host}</span> : null}
        <ChevronDown size={11} className={`annotation-chip-caret${open ? " open" : ""}`} />
      </button>
      {open ? (
        <ol className="annotation-list">
          {message.entries.map((entry, index) => (
            <li key={index} className="annotation-item">
              <code className="annotation-selector">{entry.selector}</code>
              {entry.elementText ? (
                <span className="annotation-element" title={entry.elementText}>
                  {entry.elementText}
                </span>
              ) : null}
              <span className="annotation-comment">{entry.comment}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

/** Commentary the model wrote between tool batches, kept inside the run. */
function RunNoteRow({ text }: { text: string }) {
  return (
    <div className="run-note" data-testid="run-note">
      <Markdown text={text} streaming={false} />
    </div>
  );
}

/**
 * A compaction boundary is a quiet divider: the user needs to know why the
 * conversation suddenly restarted from a summary, not to re-read the summary.
 */
function CompactionRow({ item }: { item: Extract<ChatItem, { kind: "compaction" }> }) {
  const { locale } = useI18n();
  const t = useT();
  const label = item.live
    ? t("chat.compaction.live")
    : item.reason === "manual"
      ? t("chat.compaction.manual")
      : item.reason === "threshold"
        ? t("chat.compaction.threshold")
        : item.reason === "overflow"
          ? t("chat.compaction.overflow")
          : t("chat.compaction.generic");
  return (
    <div
      className={`compaction-row${item.live ? " live" : ""}`}
      data-testid="compaction-row"
      data-reason={item.live ? "live" : (item.reason ?? "unknown")}
      title={formatMessageTime(item.timestamp, locale)}
    >
      <span className="compaction-rule" />
      <span className="compaction-label">
        <Archive size={12} />
        <span>{label}</span>
        {item.tokensBefore ? (
          <span className="compaction-meta">
            {t("chat.compaction.tokens", { tokens: formatTokens(item.tokensBefore) })}
          </span>
        ) : null}
      </span>
      <span className="compaction-rule" />
    </div>
  );
}

function toolStats(item: ToolItem): { additions: number; deletions: number } | undefined {
  const details = item.details;
  if (!details || typeof details !== "object") return undefined;
  const diff = (details as { workbenchDiff?: unknown }).workbenchDiff;
  if (!diff || typeof diff !== "object") return undefined;
  const { additions, deletions } = diff as { additions?: unknown; deletions?: unknown };
  if (typeof additions !== "number" || typeof deletions !== "number") return undefined;
  return { additions, deletions };
}

function toolSummary(item: ToolItem): string {
  const path = String(item.args.path ?? item.args.file_path ?? item.args.filePath ?? "");
  if (path) return path.split("/").pop() ?? path;
  if (item.artifactPath) return item.artifactPath.split("/").pop() ?? item.artifactPath;
  const command = String(item.args.command ?? item.args.cmd ?? "");
  if (command) return `$ ${command.split("\n")[0]}`;
  const serialized = JSON.stringify(item.args);
  return serialized.length > 90 ? `${serialized.slice(0, 90)}…` : serialized;
}

type Translator = ReturnType<typeof useT>;

/**
 * Write/edit arguments stream token by token before Pi runs the tool. The
 * tool itself writes atomically, so the growing path/line count is the only
 * honest progress signal available without changing Pi.
 */
function streamingSummary(item: ToolItem, t: Translator): string | undefined {
  if (item.status !== "running" || Object.keys(item.args).length > 0) return undefined;
  const text = item.argsText ?? "";
  if (!text) return undefined;
  const preview = streamedToolPreview(item.name, text);
  const name = preview.path?.split("/").pop();
  if (!name) return t("chat.generatingArguments");
  if (preview.content !== undefined) {
    const lines = preview.content.split("\n").length;
    return `${name} · ${t(`chat.lines.${lines === 1 ? "one" : "other"}`, { count: lines })}`;
  }
  if (preview.edits) {
    return `${name} · ${t(
      `chat.edits.${preview.edits === 1 ? "one" : "other"}`,
      { count: preview.edits },
    )}`;
  }
  return name;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function ToolIcon({ item }: { item: ToolItem }) {
  if (item.images?.length) return <ImageIcon size={13} />;
  if (item.name === "bash" || item.name === "shell") return <Terminal size={13} />;
  if (item.name === "grep" || item.name === "find" || item.name === "search") {
    return <Search size={13} />;
  }
  if (item.name === "edit" || item.name === "write") return <Pencil size={13} />;
  if (item.name === "browser_screenshot") return <ImageIcon size={13} />;
  return <FileText size={13} />;
}

/** Image results render as the artifact itself; base64 arguments are never useful here. */
function ToolImages({ item }: { item: ToolItem }) {
  const t = useT();
  const path = item.artifactPath;
  const label = path?.split("/").pop() ?? "tool image";
  const [preview, setPreview] = useState<number | null>(null);
  const [loaded, setLoaded] = useState<Record<number, string>>({});
  const [failed, setFailed] = useState(false);
  const lazyRef = item.images?.find((image) => image.lazy)?.lazy;
  useEffect(() => {
    if (!lazyRef) return;
    let alive = true;
    void invoke<Array<{ mimeType: string; data: string }>>(
      "files:transcript-images",
      lazyRef.sessionPath,
      lazyRef.callId,
    )
      .then((images) => {
        if (!alive || !Array.isArray(images)) return;
        if (images.every((image) => !image.data)) {
          setFailed(true);
          return;
        }
        const next: Record<number, string> = {};
        images.forEach((image, index) => {
          if (image.data) next[index] = image.data;
        });
        setLoaded(next);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [lazyRef?.sessionPath, lazyRef?.callId]);
  const source = (image: { mimeType: string; data: string }, index: number) => {
    const data = image.data || loaded[index];
    return data ? `data:${image.mimeType};base64,${data}` : undefined;
  };
  return (
    <>
      <div className="tool-images" data-testid="tool-images">
        {(item.images ?? []).map((image, index) => {
          const src = source(image, index);
          const bytes = image.data || loaded[index];
          return (
            <figure className="tool-image" key={`${item.callId}-${index}`}>
              <button
                type="button"
                className="tool-image-preview"
                title={t("chat.previewImage")}
                aria-label={t("chat.previewImage")}
                disabled={!src}
                onClick={() => setPreview(index)}
              >
                {src ? (
                  <img src={src} alt={label} loading="lazy" />
                ) : failed ? (
                  <span className="tool-image-unavailable">
                    <ImageOff size={18} />
                    {t("chat.imageUnavailable")}
                  </span>
                ) : (
                  <span className="tool-image-pending" />
                )}
              </button>
              <figcaption>
                <span>
                  {image.mimeType.replace("image/", "").toUpperCase()}
                  {bytes ? ` · ${formatBytes(bytes.length * 0.75)}` : ""}
                </span>
                {path ? (
                  <button
                    type="button"
                    className="tool-image-open"
                    onClick={() => void invoke("files:open", path)}
                  >
                    <ExternalLink size={12} />
                    {t("chat.userMessage.openInPanel")}
                  </button>
                ) : null}
              </figcaption>
            </figure>
          );
        })}
      </div>
      {preview !== null && item.images?.[preview] && source(item.images[preview], preview) ? (
        <ImageLightbox
          items={item.images.map((image, index) => ({
            key: `${item.callId}-${index}`,
            name: label,
            src: source(image, index) ?? "",
            actions: path ? imageFileActions(t, path) : undefined,
          }))}
          index={preview}
          onIndex={setPreview}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </>
  );
}

/** User attachments preview in place; clicking opens the shared lightbox. */
function UserImages({
  id,
  images,
}: {
  id: string;
  images: Array<{ mimeType: string; data: string; name?: string }>;
}) {
  const t = useT();
  const [preview, setPreview] = useState<number | null>(null);
  const source = (image: { mimeType: string; data: string }) =>
    `data:${image.mimeType};base64,${image.data}`;
  return (
    <>
      <div className="user-images">
        {images.map((image, index) => (
          <button
            type="button"
            className="user-image-open"
            key={`${id}-${index}`}
            title={t("chat.previewImage")}
            aria-label={t("chat.previewImage")}
            onClick={() => setPreview(index)}
          >
            <img
              data-testid="user-image"
              src={source(image)}
              alt={image.name ?? t("chat.attachedImage")}
            />
          </button>
        ))}
      </div>
      {preview !== null && images[preview] ? (
        <ImageLightbox
          items={images.map((image, index) => ({
            key: `${id}-${index}`,
            name: image.name ?? t("chat.attachedImage"),
            src: source(image),
          }))}
          index={preview}
          onIndex={setPreview}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </>
  );
}

/** A running command only needs its latest lines; keeping the tail avoids layout jumps. */
function outputTail(output: string, lines = 8): string {
  const trimmed = output.replace(/\s+$/, "");
  if (!trimmed) return "";
  const parts = trimmed.split("\n");
  return parts.slice(-lines).join("\n");
}

function CopyOutputButton({ text }: { text: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="tool-copy"
      title={copied ? t("chat.copied") : t("chat.copyOutput")}
      aria-label={copied ? t("chat.copied") : t("chat.copyOutput")}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1400);
        });
      }}
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
    </button>
  );
}

function ToolCard({ item, embedded = false }: { item: ToolItem; embedded?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const path = String(item.args.path ?? item.args.file_path ?? item.args.filePath ?? "");
  const summary = streamingSummary(item, t) ?? toolSummary(item);
  const stats = toolStats(item);
  const output = item.output.trim();
  const live = item.status === "running" ? outputTail(output) : "";
  const images = item.images ?? [];
  const streamingArgs =
    item.status === "running" && Object.keys(item.args).length === 0 ? (item.argsText ?? "") : "";
  const streamingPreview = streamingArgs
    ? streamedToolPreview(item.name, streamingArgs)
    : undefined;
  const body = (
    <div className="tool-body">
      {streamingArgs ? (
        <>
          <div className="tool-section-label">{t("chat.streamingArguments")}</div>
          <pre className="tool-pre">{streamingPreview?.content ?? streamingArgs}</pre>
        </>
      ) : images.length > 0 ? (
        <ToolImages item={item} />
      ) : (
        <>
          <div className="tool-section-label">{t("chat.arguments")}</div>
          <pre className="tool-pre">{JSON.stringify(item.args, null, 2)}</pre>
        </>
      )}
      {output && images.length === 0 ? (
        <>
          <div className="tool-section-head">
            <div className="tool-section-label">{t("chat.output")}</div>
            <CopyOutputButton text={output} />
          </div>
          <pre className="tool-pre tool-output">{output}</pre>
        </>
      ) : null}
      {item.details ? (
        <>
          <div className="tool-section-label">{t("chat.details")}</div>
          <pre className="tool-pre">{JSON.stringify(item.details, null, 2)}</pre>
        </>
      ) : null}
    </div>
  );

  if (embedded) {
    return (
      <div className={`tool-card embedded ${item.status}`} data-testid="tool-card">
        {body}
      </div>
    );
  }

  return (
    <div className={`tool-card ${item.status}`} data-testid="tool-card">
      <div
        className="tool-head"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          setOpen((value) => !value);
        }}
      >
        <span className="tool-chevron">
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </span>
        <span className="tool-icon"><ToolIcon item={item} /></span>
        <span className="tool-name">{item.name.replaceAll("_", " ")}</span>
        <span className="tool-summary" title={path || summary}>
          {summary}
        </span>
        {stats ? (
          <span className="tool-stat">
            <span className="add">+{stats.additions}</span>
            <span className="del">-{stats.deletions}</span>
          </span>
        ) : null}
        {item.artifactPath ? (
          <button
            className="artifact-chip"
            type="button"
            data-testid="artifact-link"
            title={t("chat.openFile", { name: item.artifactPath.split("/").pop() ?? "" })}
            aria-label={t("chat.openFile", { name: item.artifactPath.split("/").pop() ?? "" })}
            onClick={(event) => {
              event.stopPropagation();
              void invoke("files:open", item.artifactPath!);
            }}
          >
            <ExternalLink size={12} />
          </button>
        ) : null}
        <span className="tool-meta">
          {item.durationMs ? <span>{formatDuration(item.durationMs)}</span> : null}
          {item.status === "running" ? (
            <Loader2 className="spin" size={13} />
          ) : item.status === "ok" ? (
            <Check className="tool-ok" size={13} />
          ) : item.status === "aborted" ? (
            // A stop is not a failure: the turn ended before the tool did. A red
            // warning triangle would say the tool broke.
            <CircleSlash className="tool-aborted" size={13} />
          ) : (
            <AlertTriangle className="tool-error" size={13} />
          )}
        </span>
      </div>
      {live ? (
        <pre className="tool-live" data-testid="tool-live">
          {live}
        </pre>
      ) : null}
      {open ? body : null}
    </div>
  );
}

function renderToolItem(
  item: ToolItem,
  plugins: PluginSnapshot[],
  runtime: PluginRuntime,
  duplicateShots: Set<string>,
  embedded = false,
) {
  // The read card already renders this capture; keeping the capture row would
  // show the same image twice.
  if (hidesBrowserScreenshot(item, duplicateShots)) return null;
  const match = resolveChatBlock(item, plugins);
  if (!match) return <ToolCard item={item} key={item.id} embedded={embedded} />;
  return (
    <ChatBlockView
      key={item.id}
      match={match}
      item={item}
      runtime={runtime}
      fallback={<ToolCard item={item} />}
    />
  );
}

/** Compact one-line row used while a run is still executing. */
function RunToolRow({
  item,
  now,
  plugins,
  runtime,
  duplicateShots,
}: {
  item: ToolItem;
  now: number;
  plugins: PluginSnapshot[];
  runtime: PluginRuntime;
  duplicateShots: Set<string>;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const summary = streamingSummary(item, t) ?? toolSummary(item);
  const stats = toolStats(item);
  const running = item.status === "running";
  const duration = running
    ? Math.max(0, now - item.timestamp)
    : item.durationMs;
  const tail = running && !open ? outputTail(item.output, 2) : "";

  return (
    <div
      className={`run-step${open ? " open" : ""}`}
      data-testid="run-step"
      data-tool={item.name}
      data-status={item.status}
    >
      <button
        className="run-step-row"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="run-step-chevron">
          {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        </span>
        <span className="run-step-icon">
          <ToolIcon item={item} />
        </span>
        <span className="run-step-name">{item.name.replaceAll("_", " ")}</span>
        <span className="run-step-summary" title={summary}>
          {summary}
        </span>
        {stats ? (
          <span className="tool-stat">
            <span className="add">+{stats.additions}</span>
            <span className="del">-{stats.deletions}</span>
          </span>
        ) : null}
        <span className="run-step-meta">
          {duration ? <span>{formatDuration(duration)}</span> : null}
          {running ? (
            <Loader2 className="spin" size={12} />
          ) : item.status === "ok" ? (
            <Check className="tool-ok" size={12} />
          ) : (
            <AlertTriangle className="tool-error" size={12} />
          )}
        </span>
      </button>
      {tail ? <pre className="run-step-live">{tail}</pre> : null}
      {open ? (
        <div className="run-step-detail">
          {renderToolItem(item, plugins, runtime, duplicateShots, true)}
        </div>
      ) : null}
    </div>
  );
}

function ToolRunGroup({
  steps,
  plugins,
  runtime,
  duplicateShots,
  turnRunning,
  followedByText,
}: {
  steps: RunStep[];
  plugins: PluginSnapshot[];
  runtime: PluginRuntime;
  duplicateShots: Set<string>;
  turnRunning: boolean;
  followedByText: boolean;
}) {
  const t = useT();
  // Commentary notes ride along for history but are not execution steps.
  const activity = steps.filter((step) => step.kind !== "note");
  // "Steps" counts tool calls, matching the Overview metric. Reasoning is
  // reported by its own duration instead of inflating the call count.
  const toolSteps = steps.filter((step) => step.kind === "tool");
  const active = activity.some((step) =>
    step.kind === "tool" ? step.item.status === "running" : step.live,
  );
  const failed = activity.some((step) => step.kind === "tool" && step.item.status === "error");
  const [open, setOpen] = useState(turnRunning && !followedByText);
  const [showEarlier, setShowEarlier] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const touched = useRef(false);

  useEffect(() => {
    if (!touched.current) setOpen(turnRunning && !followedByText);
  }, [turnRunning, followedByText]);

  useEffect(() => {
    if (!turnRunning) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [turnRunning]);

  const spanStart = Math.min(
    ...steps.map((step) =>
      step.kind === "tool"
        ? step.item.timestamp
        : step.kind === "thought"
          ? (step.startedAt ?? step.timestamp)
          : step.timestamp,
    ),
  );
  const spanEnd = Math.max(
    ...steps.map((step) => {
      if (step.kind === "tool") {
        const elapsed =
          step.item.durationMs ??
          (step.item.status === "running" ? Math.max(0, now - step.item.timestamp) : 0);
        return step.item.timestamp + elapsed;
      }
      if (step.kind === "note") return step.timestamp;
      return step.endedAt ?? (step.live ? now : (step.startedAt ?? step.timestamp));
    }),
  );
  const duration = Number.isFinite(spanStart) ? Math.max(0, spanEnd - spanStart) : 0;
  const names = activity
    .map((step) =>
      step.kind === "tool" ? step.item.name.replaceAll("_", " ") : "thinking",
    )
    .join(", ");
  const intent = runIntentKind(
    steps.flatMap((step) => (step.kind === "tool" ? [step.item.name] : [])),
  );
  const current = activity
    .toReversed()
    .find((step) => (step.kind === "tool" ? step.item.status === "running" : step.live));
  const headline = current
    ? current.kind === "tool"
      ? `${current.item.name.replaceAll("_", " ")} · ${streamingSummary(current.item, t) ?? toolSummary(current.item)}`
      : "reasoning"
    : names;
  const liveTail =
    !open && current?.kind === "tool" ? outputTail(current.item.output, 1) : "";
  const hiddenCount =
    turnRunning && !showEarlier ? Math.max(0, steps.length - 6) : 0;
  const visibleSteps = hiddenCount > 0 ? steps.slice(hiddenCount) : steps;

  return (
    <section
      className="tool-run"
      data-testid="tool-run"
      data-status={active ? "running" : failed ? "error" : "ok"}
    >
      <button
        className="tool-run-head"
        type="button"
        data-testid="tool-run-head"
        aria-expanded={open}
        onClick={() => {
          touched.current = true;
          setOpen((value) => !value);
        }}
      >
        <span className="tool-chevron">
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </span>
        <Layers className="tool-run-icon" size={13} />
        <span className="tool-run-title">
          {active
            ? current?.kind === "thought"
              ? t("chat.thinking.label")
              : t("chat.running")
            : toolSteps.length > 0
              ? t(`chat.ranSteps.${toolSteps.length === 1 ? "one" : "other"}`, {
                  count: toolSteps.length,
                })
              : t(duration > 0 ? "chat.thinking.done" : "chat.thinking.label", {
                  duration: formatDuration(duration),
                })}
        </span>
        <span className="tool-run-names" title={names}>
          {active && !open ? headline : t(`chat.runIntent.${intent}`)}
        </span>
        <span className="tool-run-meta">
          {duration > 0 ? <span>{formatDuration(duration)}</span> : null}
          {active ? (
            <Loader2 className="spin" size={13} />
          ) : failed ? (
            <AlertTriangle className="tool-error" size={13} />
          ) : (
            <Check className="tool-ok" size={13} />
          )}
        </span>
      </button>
      {liveTail ? (
        <div className="tool-run-live" data-testid="tool-run-live">
          <span className="tool-run-live-line">{liveTail}</span>
        </div>
      ) : null}
      {open ? (
        turnRunning ? (
          <div className="tool-run-progress" data-testid="tool-run-progress">
            {hiddenCount > 0 ? (
              <button
                className="run-step-more"
                type="button"
                data-testid="run-step-more"
                onClick={() => setShowEarlier(true)}
              >
                <ChevronRight size={11} />
                <span>{t("chat.earlierSteps", { count: hiddenCount })}</span>
              </button>
            ) : null}
            {visibleSteps.map((step) =>
              step.kind === "tool" ? (
                resolveChatBlock(step.item, plugins) ? (
                  renderToolItem(step.item, plugins, runtime, duplicateShots)
                ) : (
                  <RunToolRow
                    key={step.id}
                    item={step.item}
                    now={now}
                    plugins={plugins}
                    runtime={runtime}
                    duplicateShots={duplicateShots}
                  />
                )
              ) : step.kind === "note" ? (
                <RunNoteRow key={step.id} text={step.text} />
              ) : (
                <ThinkingRow
                  key={step.id}
                  thinking={step.thinking}
                  startedAt={step.startedAt}
                  endedAt={step.endedAt}
                  live={step.live}
                  inGroup
                />
              ),
            )}
          </div>
        ) : (
          <div className="tool-run-items">
            {steps.map((step) =>
              step.kind === "tool" ? (
                renderToolItem(step.item, plugins, runtime, duplicateShots)
              ) : step.kind === "note" ? (
                <RunNoteRow key={step.id} text={step.text} />
              ) : (
                <ThinkingRow
                  key={step.id}
                  thinking={step.thinking}
                  startedAt={step.startedAt}
                  endedAt={step.endedAt}
                  live={step.live}
                  inGroup
                />
              ),
            )}
          </div>
        )
      ) : null}
    </section>
  );
}

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="message-action"
      title={label}
      aria-label={label}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1400);
        });
      }}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
}

function AssistantMessage({
  item,
  usage,
  canRetry,
  onRetry,
  result,
  resultRunning,
  workedMs,
  finishedAt,
  final,
}: {
  item: Extract<ChatItem, { kind: "assistant" }>;
  usage?: TokenUsage;
  canRetry: boolean;
  onRetry: () => void;
  result?: TurnResult;
  resultRunning?: boolean;
  workedMs?: number;
  finishedAt?: number;
  final: boolean;
}) {
  const t = useT();
  const { locale } = useI18n();
  // Only meaningful for the model-missing card; the raw provider body is several
  // thousand characters and stays collapsed until asked for.
  const [rawOpen, setRawOpen] = useState(false);
  return (
    <article className="message assistant-message" data-testid="assistant-message">
      <div className="message-main">
        {item.thinking ? (
          <ThinkingRow
            thinking={item.thinking}
            startedAt={item.thinkingStartedAt}
            endedAt={item.thinkingEndedAt}
            live={item.streaming && !item.text}
          />
        ) : null}
        {item.text ? <Markdown text={item.text} streaming={item.streaming} /> : null}
        {!item.text && item.streaming ? (
          <div className="stream-caret">
            <span />
          </div>
        ) : null}
        {item.error ? (
          (() => {
            // A provider's JSON body is not an error message. When the failure is
            // "this model is gone", say that in one line and offer the place to
            // fix it; the original stays behind a disclosure.
            const missingModel = missingModelId(item.error);
            if (!missingModel) return null;
            return (
              <div className="inline-error" data-testid="model-missing">
                <AlertTriangle size={13} />
                <span>{t("chat.modelMissing", { model: missingModel })}</span>
                <button
                  type="button"
                  className="inline-error-retry"
                  data-testid="error-open-providers"
                  onClick={() => void invoke("commands:invoke", "settings.open-models").catch(() => {})}
                >
                  <SlidersHorizontal size={11} />
                  <span>{t("chat.openProviders")}</span>
                </button>
                <button
                  type="button"
                  className="inline-error-detail"
                  title={t("chat.showRawError")}
                  aria-expanded={rawOpen}
                  onClick={() => setRawOpen((value) => !value)}
                >
                  {t("chat.showRawError")}
                </button>
                {rawOpen ? <pre className="inline-error-raw">{item.error}</pre> : null}
              </div>
            );
          })()
        ) : null}
        {item.error && !missingModelId(item.error) ? (
          <div className="inline-error">
            <AlertTriangle size={13} />
            <span>{item.error}</span>
            {canRetry && !item.text && !item.streaming ? (
              <button
                type="button"
                className="inline-error-retry"
                data-testid="error-retry"
                title={t("chat.retry")}
                aria-label={t("chat.retry")}
                onClick={onRetry}
              >
                <RotateCcw size={11} />
                <span>{t("chat.retryShort")}</span>
              </button>
            ) : null}
          </div>
        ) : null}
        {final && !item.streaming && item.text ? (
          <div className="assistant-footer" data-testid="assistant-footer">
            {usage || workedMs !== undefined ? (
              <div className="assistant-meta" data-testid="assistant-usage">
                {workedMs !== undefined ? (
                  <span data-testid="turn-duration">
                    {t("chat.workedFor", { duration: formatWorkedDuration(workedMs) })}
                  </span>
                ) : null}
                {finishedAt !== undefined && workedMs !== undefined ? (
                  <>
                    <span className="meta-sep">·</span>
                    <span data-testid="turn-finished-at">{formatMessageTime(finishedAt, locale)}</span>
                  </>
                ) : null}
                {workedMs !== undefined && usage ? <span className="meta-sep">·</span> : null}
                {usage ? (
                  <>
                    <span>{t("chat.tokens", { count: formatTokens(usage.totalTokens) })}</span>
                    <span className="meta-sep">·</span>
                    <span>
                      {t("chat.inOut", {
                        input: formatTokens(usage.input),
                        output: formatTokens(usage.output),
                      })}
                    </span>
                    {usage.cost > 0 ? (
                      <>
                        <span className="meta-sep">·</span>
                        <span>${usage.cost.toFixed(4)}</span>
                      </>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : (
              <span />
            )}
            <div className="message-actions assistant-actions">
              <CopyButton text={item.text} label={t("chat.copyResponse")} />
              {canRetry ? (
                <button
                  type="button"
                  className="message-action"
                  title={t("chat.retry")}
                  aria-label={t("chat.retry")}
                  onClick={onRetry}
                >
                  <RotateCcw size={13} />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        {result ? <TurnResultCard result={result} running={Boolean(resultRunning)} /> : null}
      </div>
    </article>
  );
}

/**
 * A turn that never wrote an answer leaves no assistant message behind, so the
 * transcript would otherwise end in a blank stretch after the prompt. This row
 * owns the retry affordance for that gap.
 */
function InterruptedTurnRow({
  prompt,
}: {
  prompt: Extract<ChatItem, { kind: "user" }>;
}) {
  const t = useT();
  return (
    <div className="interrupted-turn" data-testid="interrupted-turn">
      <span className="interrupted-mark" aria-hidden="true">
        <Square size={9} fill="currentColor" />
      </span>
      <span className="interrupted-label">{t("chat.interrupted")}</span>
      <button
        type="button"
        className="interrupted-retry"
        data-testid="interrupted-retry"
        title={t("chat.retry")}
        aria-label={t("chat.retry")}
        onClick={() =>
          void invoke("agent:prompt", { text: prompt.text, images: prompt.images })
        }
      >
        <RotateCcw size={11} />
        <span>{t("chat.retryShort")}</span>
      </button>
    </div>
  );
}

/**
 * A dangerous command asking for a decision.
 *
 * While it waits the full command and the buttons are on screen — you cannot
 * judge a command you cannot read. Once answered it collapses to a single row:
 * a settled prompt is history, and a tall card in the middle of the transcript
 * costs attention on every following turn. Clicking the header reopens it.
 */
function ApprovalCard({ item }: { item: Extract<ChatItem, { kind: "approval" }> }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [reopened, setReopened] = useState(false);
  const pending = item.status === "pending";
  const expanded = pending || reopened;

  const resolve = async (decision: "allow" | "allow-session" | "deny") => {
    setBusy(true);
    setError(undefined);
    try {
      await invoke("approval:resolve", item.request.id, decision);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setBusy(false);
    }
  };

  /** One line of the command, so a collapsed row still says what it was. */
  const summary = item.request.command.trim().split("\n")[0] ?? "";

  return (
    <div
      className={`approval-card ${item.status}${expanded ? "" : " collapsed"}`}
      data-testid="approval-card"
      data-status={item.status}
      data-expanded={expanded}
    >
      {pending ? (
        <div className="approval-head">
          <ShieldAlert size={15} />
          <span>{t("chat.dangerous")}</span>
          <span className="approval-rule">{item.request.title}</span>
          <span className="approval-state">{t("chat.waiting")}</span>
        </div>
      ) : (
        <button
          className="approval-head"
          type="button"
          data-action="toggle-approval"
          aria-expanded={expanded}
          onClick={() => setReopened((value) => !value)}
        >
          <ShieldAlert size={15} />
          <span>{t("chat.dangerous")}</span>
          <span className="approval-rule">{item.request.title}</span>
          {expanded ? null : <span className="approval-summary">{summary}</span>}
          <span className="approval-state">
            {item.status === "allowed" ? t("chat.allowed") : t("chat.rejected")}
          </span>
          <ChevronDown className={`approval-chevron${expanded ? " open" : ""}`} size={13} />
        </button>
      )}
      {expanded ? (
        <>
          <p className="approval-reason">{item.request.reason}</p>
          <pre className="approval-command">{item.request.command}</pre>
        </>
      ) : null}
      {pending ? (
        <div className="approval-actions">
          <button
            className="approval-button danger"
            type="button"
            data-action="reject"
            disabled={busy}
            autoFocus
            onClick={() => void resolve("deny")}
          >
            <Ban size={13} />
            {t("chat.reject")}
          </button>
          <span className="approval-spacer" />
          <button
            className="approval-button"
            type="button"
            data-action="allow-session"
            disabled={busy}
            onClick={() => void resolve("allow-session")}
          >
            {t("chat.allowSession")}
          </button>
          <button
            className="approval-button primary"
            type="button"
            data-action="allow"
            disabled={busy}
            onClick={() => void resolve("allow")}
          >
            {busy ? <Loader2 className="spin" size={13} /> : <Check size={13} />}
            {t("chat.allowOnce")}
          </button>
        </div>
      ) : null}
      {error ? (
        <div className="approval-error">
          <AlertTriangle size={12} />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}

function BlockCard({ item }: { item: Extract<ChatItem, { kind: "block" }> }) {
  return (
    <div className="tool-card" data-testid="block-card" data-block={item.block}>
      <div className="tool-body">
        <pre className="tool-pre">{JSON.stringify(item.data, null, 2)}</pre>
      </div>
    </div>
  );
}

interface MessageStreamProps {
  items: ChatItem[];
  snapshot: WorkbenchSnapshot;
  plugins: PluginSnapshot[];
  runtime: PluginRuntime;
  running: boolean;
  findOpen: boolean;
  onCloseFind: () => void;
  /** Renders a detached conversation: no composer, retry or edit actions. */
  readOnly?: boolean;
}

export function MessageStream(props: MessageStreamProps) {
  return (
    <WorkspaceCwdContext.Provider value={props.snapshot.cwd}>
      <MessageStreamView {...props} />
    </WorkspaceCwdContext.Provider>
  );
}

function MessageStreamView({
  items,
  snapshot,
  plugins,
  runtime,
  running,
  findOpen,
  onCloseFind,
  readOnly = false,
}: MessageStreamProps) {
  const t = useT();
  const { locale } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  /** Smooth "jump to latest" scrolls emit scroll events that must not unpin. */
  const pinUntil = useRef(0);
  /** Previous scrollTop, to tell "the reader went up" from "the content grew". */
  const lastScrollTop = useRef(0);
  /** Cancels an in-flight eased scroll so a new jump cannot fight the old one. */
  const scrollCancel = useRef<(() => void) | undefined>(undefined);
  const [atBottom, setAtBottom] = useState(true);
  const [hasNew, setHasNew] = useState(false);
  const [activeTurn, setActiveTurn] = useState<string>();
  /**
   * Sending is an explicit request to see the answer.
   *
   * `follow` is what decides whether new content pulls the view down, and every way
   * it gets cleared is a *gesture* — the reader scrolled up. Sending a message is a
   * gesture in the opposite direction, and it used to reset nothing: if you had
   * scrolled up to re-read something, your next message was appended below the fold
   * and the view stayed where it was. From the outside it looks like nothing was
   * sent at all.
   *
   * Keyed on the newest user item's id rather than on length, because a pending
   * prompt is replaced in place when the turn starts — the count can stay the same
   * across two different messages.
   */
  const lastUserKey = items.findLast((item) => item.kind === "user")?.id;
  useEffect(() => {
    if (!lastUserKey) return;
    follow.current = true;
    setAtBottom(true);
    setHasNew(false);
    const node = scrollRef.current;
    if (!node) return;
    // Eased, not instant: this is a jump the reader asked for, and the eye needs to
    // follow where the new message came from. While a reply streams the pinning
    // observer takes over again and goes back to instant placement, which is correct
    // there — content grows every frame and an animation would always lag a frame.
    scrollCancel.current?.();
    scrollCancel.current = easeScrollTo(node, () => node.scrollHeight, {
      onDone: () => { scrollCancel.current = undefined; },
    });
  }, [lastUserKey]);
  const [inlineImage, setInlineImage] = useState<{
    path: string;
    name: string;
    src: string;
  } | null>(null);
  const sessionId = snapshot.activeSessionId;
  /**
   * Cited paths whose existence the main process has confirmed, plus the ones
   * it already answered for. A reply can name a file it only proposes ("shall
   * I generate index.html?"), and a row pointing at nothing is a dead link.
   * Both sets keep the verification to one IPC call per path.
   */
  const knownPaths = useRef(new Set<string>());
  const checkedPaths = useRef(new Set<string>());
  const [, bumpKnown] = useState(0);
  const restoredFor = useRef<string | undefined>(undefined);
  const lastRecord = useRef(0);
  const lastPrompt = [...items].reverse().find((item) => item.kind === "user");
  const runningSince = lastPrompt?.timestamp ?? Date.now();
  const turns = items.filter(
    (item): item is Extract<ChatItem, { kind: "user" }> =>
      item.kind === "user" && !item.pending,
  );
  const duplicateShots = duplicatedScreenshotPaths(items);

  // Any path a reply cites is a candidate; only the ones the main process can
  // confirm get promoted to artifacts (see `turnOutcomes(..., known)`).
  const citedPaths = new Set<string>();
  for (const item of items) {
    if (item.kind !== "assistant" || !item.text || item.streaming) continue;
    for (const reference of referencedArtifacts(item.text, snapshot.cwd)) {
      if (!checkedPaths.current.has(reference.path)) citedPaths.add(reference.path);
    }
  }
  const pendingPaths = [...citedPaths].sort().join("\n");
  useEffect(() => {
    if (!pendingPaths) return undefined;
    let active = true;
    void invoke<string[]>("files:existing", pendingPaths.split("\n"))
      .then((existing) => {
        if (!active || !Array.isArray(existing)) return;
        const requested = pendingPaths.split("\n");
        for (const path of requested) checkedPaths.current.add(path);
        for (const path of existing) knownPaths.current.add(path);
        // Re-render either way: a path that turned out to be missing also
        // changes the outcome (its row must disappear).
        bumpKnown((value) => value + 1);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pendingPaths]);

  const outcomes = turnOutcomes(items, snapshot.cwd, (path) => knownPaths.current.has(path));
  const outcomeByAssistant = new Map<string, TurnOutcome>();
  for (const outcome of outcomes) {
    if (outcome.assistantId) outcomeByAssistant.set(outcome.assistantId, outcome);
  }
  const lastOutcome = outcomes[outcomes.length - 1];
  const conversation = groupConversation(collapseStateTools(items), plugins, running, readOnly);
  const recentSessions = snapshot.sessions.filter((session) => !session.archived).slice(0, 4);

  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ path: string; name: string; src: string }>).detail;
      if (detail?.src) setInlineImage(detail);
    };
    window.addEventListener("workbench:inline-image-open", open);
    return () => window.removeEventListener("workbench:inline-image-open", open);
  }, []);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    if (restoredFor.current !== sessionId) {
      restoredFor.current = sessionId;
      const saved = recallScroll(sessionId);
      const target =
        saved && !saved.atBottom
          ? node.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(saved.id)}"]`)
          : null;
      if (saved && target) {
        follow.current = false;
        const delta = target.getBoundingClientRect().top - node.getBoundingClientRect().top;
        node.scrollTop += delta - saved.top;
        setAtBottom(sticksToBottom(node));
        requestAnimationFrame(syncActiveTurn);
        return;
      }
      follow.current = true;
      node.scrollTop = node.scrollHeight;
      setHasNew(false);
      requestAnimationFrame(syncActiveTurn);
      return;
    }
    if (!follow.current) {
      setHasNew(true);
      return;
    }
    // An eased jump started by the send effect owns the position until it finishes.
    // Without this guard the jump is dead on arrival: this effect runs on the same
    // commit, snaps to the bottom first, and the animation then measures a zero
    // distance — measured as 0 → 1813 in a single frame.
    if (scrollCancel.current) {
      setHasNew(false);
      requestAnimationFrame(syncActiveTurn);
      return;
    }
    node.scrollTop = node.scrollHeight;
    setHasNew(false);
    requestAnimationFrame(syncActiveTurn);
  }, [items, sessionId]);

  /**
   * Keep the tail pinned while the content is still growing.
   *
   * The effect above runs after React commits but before the browser has laid the
   * new turn out: `scrollHeight` there is the *old* height, so `scrollTop` lands
   * short of the bottom by exactly one turn. Everything looked fine only because
   * the scrollbar could still be dragged the rest of the way — sending a message
   * left the view a few hundred pixels above the newest one until the reader hit
   * "jump to latest".
   *
   * A ResizeObserver fires when the content actually changes size, so this pins to
   * a height that exists. It only acts while following; a reader who scrolled up
   * stays where they put themselves.
   */
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      if (!follow.current) return;
      // An eased jump owns scrollTop while it runs. The observer fires on every
      // growth, and pinning to the bottom here would overwrite the animation's
      // position on the very first frame — the jump would look instant and the curve
      // would never be visible.
      if (scrollCancel.current) return;
      // Setting scrollTop inside the observer is fine: it cannot change the
      // content's size, so it cannot re-trigger this callback.
      node.scrollTop = node.scrollHeight;
      setHasNew(false);
    });
    // The container's own height never changes, so watch what is inside it. A new
    // turn adds a child rather than resizing one, hence both the initial set and
    // the mutation check.
    const watched = new Set<Element>();
    const sync = () => {
      for (const child of Array.from(node.children)) {
        if (watched.has(child)) continue;
        watched.add(child);
        observer.observe(child);
      }
    };
    sync();
    const mutations = new MutationObserver(sync);
    mutations.observe(node, { childList: true });
    return () => {
      observer.disconnect();
      mutations.disconnect();
      // A jump still running when the stream unmounts would keep writing scrollTop
      // on a detached node.
      scrollCancel.current?.();
    };
  }, []);

  const captureScroll = () => {
    const node = scrollRef.current;
    if (!node || !sessionId) return;
    const now = Date.now();
    if (now - lastRecord.current < 120) return;
    lastRecord.current = now;
    const origin = node.getBoundingClientRect().top;
    const samples = Array.from(node.querySelectorAll<HTMLElement>("[data-message-id]"))
      .map((element) => ({
        id: element.dataset.messageId ?? "",
        top: element.getBoundingClientRect().top - origin,
      }))
      .filter((sample) => sample.id);
    const atBottomEdge = sticksToBottom(node);
    rememberScroll(sessionId, pickAnchor(samples, atBottomEdge));
  };

  const syncActiveTurn = () => {
    const node = scrollRef.current;
    if (!node) return;
    const top = node.getBoundingClientRect().top + 96;
    let current: string | undefined;
    for (const element of node.querySelectorAll<HTMLElement>("[data-message-id]")) {
      if (element.getBoundingClientRect().top <= top) {
        current = element.dataset.messageId;
      }
    }
    if (current) setActiveTurn(current);
  };

  const jumpToTurn = (id: string) => {
    const node = scrollRef.current;
    const target = node?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`);
    if (!node || !target) return;
    follow.current = false;
    const delta = target.getBoundingClientRect().top - node.getBoundingClientRect().top;
    node.scrollTo({ top: node.scrollTop + delta - 10, behavior: "smooth" });
  };

  const scrollToLatest = () => {
    const node = scrollRef.current;
    if (!node) return;
    const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
    // Our own curve instead of `behavior: "smooth"`: the browser picks that duration
    // and it does not ease out, so a long jump arrives abruptly at the end. The extra
    // few milliseconds of pinning cover the tail of the animation, during which the
    // scroll handler would otherwise see the reader "leaving the tail".
    pinUntil.current = performance.now() + scrollDuration(distance) + 80;
    scrollCancel.current?.();
    scrollCancel.current = easeScrollTo(node, () => node.scrollHeight, {
      onDone: () => { scrollCancel.current = undefined; },
    });
    follow.current = true;
    setAtBottom(true);
    setHasNew(false);
  };

  return (
    <>
      <FindBar
        open={findOpen}
        containerRef={scrollRef}
        revision={items}
        onClose={onCloseFind}
      />
      <div className="conversation-shell">
      <div
        className="conversation-scroll"
        ref={scrollRef}
        data-testid="message-list"
        onScroll={(event) => {
          const node = event.currentTarget;
          captureScroll();
          syncActiveTurn();
          if (performance.now() < pinUntil.current) return;
          const stick = sticksToBottom(node);
          /*
           * Only a scroll that reaches the bottom resumes following. Leaving does
           * not stop it here.
           *
           * This used to be `follow.current = stick`, and that is what made a sent
           * message land short of the newest one: while a turn streams, the content
           * grows every frame, so by the time this scroll event is delivered the
           * view is already more than the 24 px threshold behind — through no
           * gesture of the reader's. `follow` flipped to false on its own and stayed
           * there, and nothing but "jump to latest" could set it back.
           *
           * Leaving is the wheel handler's call; it knows the gesture happened.
           */
          if (leavesTail(lastScrollTop.current, node.scrollTop)) follow.current = false;
          lastScrollTop.current = node.scrollTop;
          /*
           * Resuming is stricter than staying: `reachesBottom`, not `stick`.
           *
           * While a reply streams, the content grows every frame, which pushes the
           * viewport out of the 24 px band and then back into it without anyone
           * touching the mouse. Resuming on the band meant that after scrolling up to
           * read, the view would drift back within 24 px a few frames later and yank
           * the reader to the bottom — a tug-of-war that reads as jitter.
           *
           * Arriving at the bottom is something only a gesture can do.
           */
          if (reachesBottom(node)) follow.current = true;
          setAtBottom(stick);
          if (follow.current && stick) setHasNew(false);
        }}
        onWheel={(event) => {
          if (event.deltaY >= 0) return;
          follow.current = nextFollow(follow.current, event.deltaY);
          pinUntil.current = 0;
          // Only a viewport with something above it can leave the bottom. An
          // empty conversation (or one too short to scroll) has nothing up
          // there, and a stray wheel tick over the welcome screen used to raise
          // "跳到最新" over a page that was already at its only position.
          const node = scrollRef.current;
          if (node && canLeaveBottom(node)) setAtBottom(false);
        }}
      >
      {items.length === 0 ? (
        <div className="welcome">
          <div className="welcome-kicker">{t("chat.welcome.kicker")}</div>
          <h1>{t("chat.welcome.title")}</h1>
          <p>{t("chat.welcome.body")}</p>
          <div className="welcome-actions">
            <button
              type="button"
              className="welcome-action"
              onClick={() => {
                window.dispatchEvent(new CustomEvent("workbench:focus-files"));
                window.dispatchEvent(
                  new CustomEvent("workbench:panel-focus", {
                    detail: { panel: "files.inspector" },
                  }),
                );
              }}
            >
              <FolderOpen size={15} />
              <span>{t("chat.welcome.browse")}</span>
            </button>
            <button
              type="button"
              className="welcome-action"
              onClick={() => void invoke("commands:invoke", "settings.open").catch(() => {})}
            >
              <Settings size={15} />
              <span>{t("chat.welcome.settings")}</span>
            </button>
            <button
              type="button"
              className="welcome-action"
              onClick={() => void invoke("commands:invoke", "palette.open").catch(() => {})}
            >
              <Command size={15} />
              <span>{t("chat.welcome.commands")}</span>
            </button>
          </div>
          <div className="welcome-hints">
            <span>
              <kbd>⌘K</kbd> {t("chat.shortcut.commands")}
            </span>
            <span>
              <kbd>⌘N</kbd> {t("chat.shortcut.newSession")}
            </span>
            <span>
              <kbd>⌘,</kbd> {t("chat.shortcut.settings")}
            </span>
          </div>
          {/*
            能力条。

            放在欢迎页、跟「最近会话」挨着 —— 那才是「我刚进来、还没想好
            干什么」的位置。之前贴在输入框上面，离内容太远，看着像输入框的
            附属物而不是「可以做什么」。
          */}
          <WorkbenchBar plugins={plugins} />
          {recentSessions.length > 0 ? (
            <div className="welcome-recent">
              {recentSessions.length > 0 ? (
                <section data-testid="home-sessions">
                  <h2>
                    <MessageSquare size={11} />
                    {t("chat.welcome.recent")}
                  </h2>
                  {recentSessions.map((session) => (
                    <button
                      type="button"
                      key={session.id}
                      className="welcome-recent-item"
                      data-testid="home-session"
                      title={session.firstMessage}
                      onClick={() =>
                        void invoke("sessions:select", session.id).catch((error: unknown) =>
                          invoke(
                            "ui:toast",
                            error instanceof Error ? error.message : String(error),
                            "error",
                          ),
                        )
                      }
                    >
                      <span className="welcome-recent-name">
                        {session.name || session.firstMessage}
                      </span>
                      <span className="welcome-recent-meta">
                        {t(
                          `chat.welcome.messages.${session.messageCount === 1 ? "one" : "other"}`,
                          {
                            count: session.messageCount,
                            time: relativeTime(session.modified, t),
                          },
                        )}
                      </span>
                    </button>
                  ))}
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="message-list">
          {conversation.map((item, index) => {
            if (item.kind === "user") {
              const command = item.text
                ? splitUserCommand(item.text, snapshot.piCommands)
                : undefined;
              // An annotation prompt renders as a chip; anything the parser does
              // not recognise falls through to the normal bubble unchanged.
              const annotation =
                !command && item.text ? parseAnnotationMessage(item.text) : undefined;
              return (
                <article
                  className="message user-message"
                  key={item.id}
                  data-message-id={item.id}
                  data-testid="user-message"
                >
                  <div className="user-stack">
                    {item.steer ? (
                      <div
                        className="user-steer"
                        data-testid="steer-tag"
                        title={t("chat.steerNote")}
                      >
                        <CornerDownRight size={11} />
                        <span>{t("chat.steer")}</span>
                      </div>
                    ) : null}
                    {item.images?.length ? (
                      <UserImages id={item.id} images={item.images} />
                    ) : null}
                    {item.text ? (
                      <div
                        className={
                          command ? "user-bubble user-bubble-command" : "user-bubble"
                        }
                      >
                        {command ? (
                          <>
                            <span
                              className="user-token"
                              data-testid="user-token"
                            >
                              <SlashIcon kind={command.kind} size={12} />
                              {slashLabel(command.name)}
                            </span>
                            {command.body ? (
                              <span className="user-token-body">{command.body}</span>
                            ) : null}
                          </>
                        ) : annotation ? (
                          <AnnotationMessageView message={annotation} />
                        ) : (
                          <UserMessage text={item.text} />
                        )}
                      </div>
                    ) : null}
                    {item.text ? (
                      <div className="message-actions user-actions">
                        <time
                          className="message-time"
                          data-testid="message-time"
                          dateTime={new Date(item.timestamp).toISOString()}
                        >
                          {formatMessageTime(item.timestamp, locale)}
                        </time>
                        <CopyButton text={item.text} label={t("chat.copyMessage")} />
                        {!readOnly && !item.pending ? (
                          <button
                            type="button"
                            className="message-action"
                            title={t("chat.editInComposer")}
                            aria-label={t("chat.editInComposer")}
                            onClick={() =>
                              window.dispatchEvent(
                                new CustomEvent("workbench:composer-draft", {
                                  detail: { text: item.text, editOf: item.text },
                                }),
                              )
                            }
                          >
                            <Pencil size={13} />
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            }
            if (item.kind === "assistant") {
              if (!item.text && !item.thinking && !item.streaming && !item.error) return null;
              const index = items.indexOf(item);
              const previousPrompt = findPreviousPrompt(items, index);
              const outcome = outcomeByAssistant.get(item.id);
              return (
                <AssistantMessage
                  item={item}
                  key={item.id}
                  usage={turnUsage(items, index, running)}
                  result={outcome?.result}
                  resultRunning={running && outcome === lastOutcome}
                  workedMs={turnElapsedMs(items, index, running)}
                  finishedAt={turnFinishedAt(items, index)}
                  final={isFinalAssistantText(items, index, running)}
                  canRetry={!readOnly && Boolean(previousPrompt) && !running}
                  onRetry={() => {
                    if (previousPrompt) void invoke("agent:prompt", { text: previousPrompt });
                  }}
                />
              );
            }
            if (item.kind === "tool") {
              return renderToolItem(item, plugins, runtime, duplicateShots);
            }
            if (item.kind === "tool-run") {
              return (
                <ToolRunGroup
                  key={item.id}
                  steps={item.steps}
                  plugins={plugins}
                  runtime={runtime}
                  duplicateShots={duplicateShots}
                  turnRunning={running}
                  followedByText={hasLaterAssistantText(conversation, index)}
                />
              );
            }
            if (item.kind === "interrupted") {
              return <InterruptedTurnRow key={item.id} prompt={item.prompt} />;
            }
            if (item.kind === "thought") {
              return (
                <ThinkingRow
                  key={item.id}
                  thinking={item.thinking}
                  startedAt={item.startedAt}
                  endedAt={item.endedAt}
                  live={item.live}
                />
              );
            }
            if (item.kind === "approval") {
              return <ApprovalCard item={item} key={item.id} />;
            }
            if (item.kind === "block") {
              const match = resolveChatBlock(item, plugins);
              if (!match) return <BlockCard item={item} key={item.id} />;
              return (
                <ChatBlockView
                  key={item.id}
                  match={match}
                  item={item}
                  runtime={runtime}
                  fallback={<BlockCard item={item} />}
                />
              );
            }
            if (item.kind === "compaction") {
              return <CompactionRow item={item} key={item.id} />;
            }
            // A missing model is a configuration state, not a failure to retry,
            // so it gets an action instead of a diagnostic. Everything else
            // keeps the plain notice.
            const missingModel = item.tone === "error" ? actionableError(item.text) : undefined;
            if (missingModel) {
              return (
                <div className="notice error notice-actionable" key={item.id} role="alert">
                  <AlertTriangle size={13} />
                  <span>{t(missingModel.summary)}</span>
                  <button
                    type="button"
                    className="notice-cta"
                    onClick={() => void invoke("commands:invoke", "settings.open").catch(() => {})}
                  >
                    {t("chat.noProvider.cta")}
                  </button>
                  <details className="notice-details">
                    <summary>{t("chat.noProvider.details")}</summary>
                    <pre>{missingModel.detail}</pre>
                  </details>
                </div>
              );
            }
            return (
              <div className={`notice ${item.tone}`} key={item.id} role={item.tone === "error" ? "alert" : undefined}>
                {item.tone === "error" ? <AlertTriangle size={13} /> : null}
                <span>{t(item.text)}</span>
              </div>
            );
          })}
          {running ? <TurnStatus since={runningSince} /> : null}
        </div>
      )}
      </div>
      {turns.length > 1 ? (
        <nav className="turn-timeline" data-testid="turn-timeline" aria-label={t("chat.turns")}>
          {turns.map((turn, index) => (
            <button
              type="button"
              key={turn.id}
              className={`turn-dot${activeTurn === turn.id ? " active" : ""}`}
              data-testid="turn-dot"
              aria-label={t("chat.turn", {
                index: index + 1,
                text: turn.text.slice(0, 120),
              })}
              onClick={() => jumpToTurn(turn.id)}
            >
              <span className="turn-dot-bar" />
              <span className="turn-tip">
                <span className="turn-tip-index">{index + 1}</span>
                <span className="turn-tip-text">
                  {turn.text.replace(/\s+/g, " ").slice(0, 160) || t("chat.emptyPrompt")}
                </span>
              </span>
            </button>
          ))}
        </nav>
      ) : null}
      {!atBottom ? (
        <button
          type="button"
          className="jump-latest"
          data-testid="jump-latest"
          onClick={scrollToLatest}
        >
          {running ? <span className="jump-pulse" /> : <ArrowDown size={13} />}
          <span>
            {running
              ? t("chat.working")
              : hasNew
                ? t("chat.newMessages")
                : t("chat.jumpLatest")}
          </span>
        </button>
      ) : null}
      </div>
      {inlineImage ? (
        <ImageLightbox
          items={[
            {
              key: inlineImage.path,
              name: inlineImage.name,
              caption: inlineImage.path,
              src: inlineImage.src,
              actions: imageFileActions(t, inlineImage.path),
            },
          ]}
          index={0}
          onIndex={() => {}}
          onClose={() => setInlineImage(null)}
        />
      ) : null}
    </>
  );
}

/** Walks back to the prompt that produced this turn so Retry is local to the message. */
function findPreviousPrompt(items: ChatItem[], index: number): string | undefined {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const candidate = items[cursor];
    if (candidate.kind === "user" && !candidate.pending) return candidate.text;
  }
  return undefined;
}

/**
 * A turn's token usage: a running count, not a window. Base ten — `12.5k` rather
 * than the exact `12800`, which would widen the footer on every reply.
 */
const formatTokens = (value: number): string => formatQuantity(value) || "0";

function TurnStatus({ since }: { since: number }) {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.round((now - since) / 1000));
  return (
    <div className="turn-status" data-testid="turn-status">
      <span className="turn-pulse" />
      <span>{t("chat.working")}</span>
      <span className="turn-elapsed">{seconds}s</span>
    </div>
  );
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m`;
}
