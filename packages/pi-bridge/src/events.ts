import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import type {
  ApprovalDecision,
  ApprovalRequest,
  ChatItem,
  PromptImage,
  TokenUsage,
  TurnFileSummary,
} from "@wanderpilot/plugin-api";
import { stripPromptContext } from "./context";

export type PiUiEvent =
  | {
      type: "user";
      id: string;
      text: string;
      images?: PromptImage[];
      timestamp: number;
    }
  | {
      type: "user-queued";
      id: string;
      text: string;
      images?: PromptImage[];
      timestamp: number;
    }
  | {
      type: "user-steer";
      id: string;
      text: string;
      images?: PromptImage[];
      timestamp: number;
    }
  | {
      type: "turn-files";
      id: string;
      files?: TurnFileSummary[];
      undone?: boolean;
    }
  | { type: "queue-cleared"; count: number }
  | { type: "queue-remove"; id: string }
  | { type: "queue-reorder"; id: string; index: number }
  | { type: "assistant-start"; id: string; timestamp: number }
  | { type: "assistant-delta"; id: string; delta: string; channel: "text" | "thinking" }
  | {
      type: "assistant-end";
      id: string;
      text: string;
      thinking: string;
      error?: string;
      usage?: TokenUsage;
      timestamp: number;
    }
  | {
      type: "tool-call-start";
      callId: string;
      name: string;
      timestamp: number;
    }
  | {
      type: "tool-args-delta";
      callId: string;
      name?: string;
      delta: string;
    }
  | {
      type: "tool-start";
      id: string;
      callId: string;
      name: string;
      args: Record<string, unknown>;
      artifactPath?: string;
      timestamp: number;
    }
  | { type: "tool-update"; callId: string; output: string; details?: unknown }
  | {
      type: "tool-end";
      callId: string;
      /**
       * `aborted` exists because a turn can end while a tool is mid-flight. Before
       * it did not, an interrupted turn left its card spinning forever — the card
       * renders on `status === "running"` and nothing ever changed it.
       */
      status: "ok" | "error" | "aborted";
      output: string;
      images?: PromptImage[];
      details?: unknown;
      durationMs?: number;
    }
  | { type: "status"; status: "idle" | "running" | "error"; message?: string }
  | { type: "notice"; text: string; tone: "info" | "success" | "warning" | "error" }
  | {
      type: "compaction-start";
      id: string;
      reason: CompactionReason;
      timestamp: number;
    }
  | {
      type: "compaction-end";
      id: string;
      reason: CompactionReason;
      tokensBefore?: number;
      aborted?: boolean;
      error?: string;
      timestamp: number;
    }
  | { type: "approval-request"; request: ApprovalRequest }
  | {
      type: "approval-resolved";
      requestId: string;
      decision: ApprovalDecision;
      timestamp: number;
    }
  | { type: "settled" }
  | { type: "reset"; items: ChatItem[] };

export type CompactionReason = "manual" | "threshold" | "overflow";

export interface PiEventMapper {
  map(event: AgentSessionEvent): PiUiEvent[];
  reset(): void;
}

export function createPiEventMapper(
  cwd: string,
  streamsToolArgs?: (toolName: string) => boolean,
): PiEventMapper {
  let counter = 0;
  let currentAssistantId: string | undefined;
  let compactionId: string | undefined;
  const streamedCalls = new Set<string>();
  const toolStartedAt = new Map<string, number>();
  const nextId = (prefix: string) => `${prefix}-${Date.now()}-${++counter}`;
  const track = (callId: string, name: string) => {
    if (streamedCalls.has(callId)) return true;
    if (!name || !streamsToolArgs?.(name)) return false;
    streamedCalls.add(callId);
    return true;
  };

  return {
    reset() {
      currentAssistantId = undefined;
      compactionId = undefined;
      streamedCalls.clear();
      toolStartedAt.clear();
    },
    map(event) {
      switch (event.type) {
        case "message_start":
          if (event.message.role === "assistant") {
            currentAssistantId = nextId("assistant");
            return [{ type: "assistant-start", id: currentAssistantId, timestamp: Date.now() }];
          }
          return [];

        case "message_update": {
          if (!currentAssistantId) {
            currentAssistantId = nextId("assistant");
          }
          const inner = event.assistantMessageEvent;
          if (inner.type === "text_delta") {
            return [
              { type: "assistant-start", id: currentAssistantId, timestamp: Date.now() },
              {
                type: "assistant-delta",
                id: currentAssistantId,
                delta: inner.delta,
                channel: "text",
              },
            ];
          }
          if (inner.type === "thinking_delta") {
            return [
              { type: "assistant-start", id: currentAssistantId, timestamp: Date.now() },
              {
                type: "assistant-delta",
                id: currentAssistantId,
                delta: inner.delta,
                channel: "thinking",
              },
            ];
          }
          if (inner.type === "toolcall_start" || inner.type === "toolcall_delta") {
            const block = inner.partial?.content?.[inner.contentIndex];
            if (!isRecord(block) || block.type !== "toolCall") return [];
            const callId = typeof block.id === "string" ? block.id : "";
            if (!callId) return [];
            const name = typeof block.name === "string" ? block.name : "";
            if (inner.type === "toolcall_start") {
              return [{ type: "tool-call-start", callId, name, timestamp: Date.now() }];
            }
            if (!track(callId, name)) return [];
            return [{ type: "tool-args-delta", callId, name: name || undefined, delta: inner.delta }];
          }
          return [];
        }

        case "message_end": {
          if (event.message.role !== "assistant") return [];
          const id = currentAssistantId ?? nextId("assistant");
          currentAssistantId = undefined;
          const { text, thinking } = extractAssistantContent(event.message.content);
          // A user stop is not a failure: the turn gap row owns that state.
          const error =
            event.message.stopReason === "error"
              ? event.message.errorMessage ?? "Model stopped: error"
              : undefined;
          return [
            {
              type: "assistant-end",
              id,
              text,
              thinking,
              error,
              usage: usageFromMessage(event.message.usage),
              timestamp: event.message.timestamp ?? Date.now(),
            },
          ];
        }

        case "tool_execution_start":
          toolStartedAt.set(event.toolCallId, Date.now());
          return [
            {
              type: "tool-start",
              id: `tool-${event.toolCallId}`,
              callId: event.toolCallId,
              name: event.toolName,
              args: isRecord(event.args) ? event.args : {},
              artifactPath: artifactPathFromTool(event.toolName, event.args, cwd),
              timestamp: Date.now(),
            },
          ];

        case "tool_execution_update":
          return [
            {
              type: "tool-update",
              callId: event.toolCallId,
              output: contentToText(event.partialResult?.content),
              // Subagent cards stream activity, spend and turn counts through
              // partial details; keep them so the card can repaint live.
              details: event.partialResult?.details,
            },
          ];

        case "tool_execution_end": {
          streamedCalls.delete(event.toolCallId);
          const startedAt = toolStartedAt.get(event.toolCallId);
          toolStartedAt.delete(event.toolCallId);
          const output = contentToText(event.result?.content);
          const images = contentToImages(event.result?.content);
          return [
            {
              type: "tool-end",
              callId: event.toolCallId,
              status: event.isError ? "error" : "ok",
              output,
              images: images.length > 0 ? images : undefined,
              details: event.result?.details,
              durationMs:
                event.result?.durationMs ??
                (startedAt ? Math.max(0, Date.now() - startedAt) : undefined),
            },
          ];
        }

        case "agent_start":
          return [{ type: "status", status: "running" }];

        case "agent_end":
          return [
            {
              type: "status",
              status: event.messages.some(
                (message) =>
                  message.role === "assistant" &&
                  (message.stopReason === "error" || message.stopReason === "aborted"),
              )
                ? "error"
                : "idle",
            },
          ];

        case "auto_retry_start":
          return [
            {
              type: "notice",
              text: `Retrying provider (${event.attempt}/${event.maxAttempts})`,
              tone: "warning",
            },
          ];

        case "auto_retry_end":
          return event.success
            ? [{ type: "notice", text: "Provider retry succeeded", tone: "info" }]
            : [
                {
                  type: "notice",
                  text: event.finalError ?? "Provider retry failed",
                  tone: "error",
                },
              ];

        case "compaction_start":
          compactionId = nextId("compaction");
          return [
            {
              type: "compaction-start",
              id: compactionId,
              reason: event.reason,
              timestamp: Date.now(),
            },
          ];

        case "compaction_end": {
          const id = compactionId ?? nextId("compaction");
          compactionId = undefined;
          return [
            {
              type: "compaction-end",
              id,
              reason: event.reason,
              tokensBefore: event.result?.tokensBefore,
              aborted: event.aborted,
              error: event.errorMessage,
              timestamp: Date.now(),
            },
          ];
        }

        default:
          return [];
      }
    },
  };
}

/**
 * Closes every tool card that is still running.
 *
 * A turn can end — aborted, or a provider that dies mid-stream — between
 * `tool-start` and `tool-end`. The card renders its spinner on
 * `status === "running"`, so without this it spins forever, including after the
 * next turn starts. The turn itself goes idle correctly, which is why the
 * transcript looks alive while one row is stuck.
 *
 * Called on `agent_end` rather than on abort alone: the same hole exists whenever
 * the run ends without a tool result, and the abort path is just the one users hit.
 */
export function settleRunningTools(items: ChatItem[], text: string): ChatItem[] {
  let changed = false;
  const next = items.map((item) => {
    if (item.kind !== "tool" || item.status !== "running") return item;
    changed = true;
    return { ...item, status: "aborted" as const, output: item.output || text };
  });
  return changed ? next : items;
}

export function applyUiEvent(items: ChatItem[], event: PiUiEvent): ChatItem[] {
  switch (event.type) {
    case "reset":
      return event.items;

    case "user": {
      // A queued prompt is appended when it is typed, so the turn that is still
      // streaming keeps writing items after it. Promoting it moves the bubble to
      // the tail: it belongs to the moment it is actually sent, not to the
      // moment it was queued.
      const others = items.filter((item) => !(item.kind === "user" && item.id === event.id));
      return [
        ...others,
        {
          kind: "user",
          id: event.id,
          text: event.text,
          images: event.images,
          timestamp: event.timestamp,
        },
      ];
    }

    case "user-queued":
      return [
        ...items,
        {
          kind: "user",
          id: event.id,
          text: event.text,
          images: event.images,
          timestamp: event.timestamp,
          pending: true,
        },
      ];

    case "user-steer":
      return [
        ...items,
        {
          kind: "user",
          id: event.id,
          text: event.text,
          images: event.images,
          timestamp: event.timestamp,
          steer: true,
        },
      ];

    case "turn-files":
      return items.map((item) => {
        if (item.kind !== "user" || item.id !== event.id) return item;
        if (!event.undone) return { ...item, files: event.files };
        const next = { ...item };
        delete next.files;
        return { ...next, filesUndone: true };
      });

    case "queue-cleared":
      return items.filter((item) => !(item.kind === "user" && item.pending));

    case "queue-remove":
      return items.filter((item) => item.id !== event.id);

    case "queue-reorder": {
      // Pending prompts may be interleaved with the running turn's output, so
      // reorder only their existing slots instead of moving them to the tail.
      const slots: number[] = [];
      const queued: ChatItem[] = [];
      items.forEach((item, index) => {
        if (item.kind === "user" && item.pending) {
          slots.push(index);
          queued.push(item);
        }
      });
      const from = queued.findIndex((item) => item.id === event.id);
      if (from < 0) return items;
      const target = Math.max(0, Math.min(event.index, queued.length - 1));
      const [moved] = queued.splice(from, 1);
      queued.splice(target, 0, moved);
      const next = [...items];
      slots.forEach((slot, index) => {
        next[slot] = queued[index];
      });
      return next;
    }

    case "assistant-start": {
      if (items.some((item) => item.kind === "assistant" && item.id === event.id)) return items;
      return [
        ...items,
        {
          kind: "assistant",
          id: event.id,
          text: "",
          thinking: "",
          streaming: true,
          timestamp: event.timestamp,
        },
      ];
    }

    case "assistant-delta":
      return items.map((item) => {
        if (item.kind !== "assistant" || item.id !== event.id) return item;
        if (event.channel === "text") {
          return {
            ...item,
            text: item.text + event.delta,
            thinkingEndedAt:
              item.thinkingStartedAt && !item.thinkingEndedAt
                ? Date.now()
                : item.thinkingEndedAt,
          };
        }
        return {
          ...item,
          thinking: item.thinking + event.delta,
          thinkingStartedAt: item.thinkingStartedAt ?? Date.now(),
        };
      });

    case "assistant-end": {
      const existing = items.find((item) => item.kind === "assistant" && item.id === event.id);
      if (!existing) {
        return [
          ...items,
          {
            kind: "assistant",
            id: event.id,
            text: event.text,
            thinking: event.thinking,
            streaming: false,
            error: event.error,
            usage: event.usage,
            timestamp: event.timestamp,
          },
        ];
      }
      return items.map((item) =>
        item.kind === "assistant" && item.id === event.id
          ? {
              ...item,
              text: event.text || item.text,
              thinking: event.thinking || item.thinking,
              thinkingEndedAt:
                item.thinkingStartedAt && !item.thinkingEndedAt
                  ? Math.max(item.thinkingStartedAt, Date.now())
                  : item.thinkingEndedAt,
              streaming: false,
              error: event.error,
              usage: event.usage ?? item.usage,
            }
          : item,
      );
    }

    case "tool-start":
      return upsertToolStart(items, event);

    case "tool-call-start": {
      if (items.some((item) => item.kind === "tool" && item.callId === event.callId)) {
        return items.map((item) =>
          item.kind === "tool" && item.callId === event.callId && !item.name && event.name
            ? { ...item, name: event.name }
            : item,
        );
      }
      return [
        ...items,
        {
          kind: "tool",
          id: `tool-${event.callId}`,
          callId: event.callId,
          name: event.name,
          args: {},
          argsText: "",
          status: "running",
          output: "",
          timestamp: event.timestamp,
        },
      ];
    }

    case "tool-args-delta":
      return items.map((item) =>
        item.kind === "tool" && item.callId === event.callId
          ? {
              ...item,
              name: item.name || event.name || item.name,
              argsText: (item.argsText ?? "") + event.delta,
            }
          : item,
      );

    case "tool-update":
      return items.map((item) =>
        item.kind === "tool" && item.callId === event.callId
          ? { ...item, output: event.output, details: event.details ?? item.details }
          : item,
      );

    case "tool-end":
      return items.map((item) =>
        item.kind === "tool" && item.callId === event.callId
          ? {
              ...item,
              status: event.status,
              output: event.output || item.output,
              images: event.images ?? item.images,
              details: event.details,
              durationMs: event.durationMs,
            }
          : item,
      );

    case "notice":
      return [
        ...items,
        {
          kind: "notice",
          id: `notice-${Date.now()}-${items.length}`,
          text: event.text,
          tone: event.tone,
          timestamp: Date.now(),
        },
      ];

    case "compaction-start":
      return [
        ...items,
        {
          kind: "compaction",
          id: event.id,
          reason: event.reason,
          live: true,
          timestamp: event.timestamp,
        },
      ];

    case "compaction-end": {
      // A compaction the user cancelled never happened; drop the live row
      // instead of leaving a tombstone. Real failures stay visible.
      if (event.aborted && !event.error) {
        return items.filter((item) => item.id !== event.id);
      }
      const existing = items.some((item) => item.id === event.id);
      if (event.error) {
        const text = event.error;
        if (!existing) {
          return [
            ...items,
            {
              kind: "notice",
              id: event.id,
              text,
              tone: "error",
              timestamp: event.timestamp,
            },
          ];
        }
        return items.map((item) =>
          item.id === event.id
            ? {
                kind: "notice",
                id: event.id,
                text,
                tone: "error",
                timestamp: event.timestamp,
              }
            : item,
        );
      }
      if (!existing) {
        return [
          ...items,
          {
            kind: "compaction",
            id: event.id,
            reason: event.reason,
            tokensBefore: event.tokensBefore,
            timestamp: event.timestamp,
          },
        ];
      }
      return items.map((item) =>
        item.kind === "compaction" && item.id === event.id
          ? {
              ...item,
              reason: event.reason,
              tokensBefore: event.tokensBefore,
              live: false,
            }
          : item,
      );
    }

    case "approval-request":
      if (items.some((item) => item.kind === "approval" && item.request.id === event.request.id)) {
        return items;
      }
      return [
        ...items,
        {
          kind: "approval",
          id: `approval-${event.request.id}`,
          request: event.request,
          status: "pending",
          timestamp: event.request.timestamp,
        },
      ];

    case "approval-resolved":
      return items.map((item) =>
        item.kind === "approval" && item.request.id === event.requestId
          ? {
              ...item,
              status: event.decision === "deny" ? "denied" : "allowed",
            }
          : item,
      );

    default:
      return items;
  }
}

function upsertToolStart(
  items: ChatItem[],
  event: Extract<PiUiEvent, { type: "tool-start" }>,
): ChatItem[] {
  const complete = event.args && Object.keys(event.args).length > 0;
  const existing = items.find((item) => item.kind === "tool" && item.callId === event.callId);
  if (!existing) {
    return [
      ...items,
      {
        kind: "tool",
        id: event.id,
        callId: event.callId,
        name: event.name,
        args: event.args,
        argsText: complete ? JSON.stringify(event.args) : "",
        status: "running",
        output: "",
        artifactPath: event.artifactPath,
        timestamp: event.timestamp,
      },
    ];
  }
  return items.map((item) =>
    item.kind === "tool" && item.callId === event.callId
      ? {
          ...item,
          name: event.name || item.name,
          args: event.args,
          argsText: complete ? JSON.stringify(event.args) : item.argsText,
          artifactPath: event.artifactPath ?? item.artifactPath,
        }
      : item,
  );
}

export interface CompactionMarker {
  id: string;
  /** How many messages precede the compaction entry on the branch. */
  afterIndex: number;
  reason?: CompactionReason;
  tokensBefore?: number;
  timestamp: number;
}

function compactionItem(marker: CompactionMarker): ChatItem {
  return {
    kind: "compaction",
    id: marker.id,
    reason: marker.reason,
    tokensBefore: marker.tokensBefore,
    timestamp: marker.timestamp,
  };
}

export function transcriptFromMessages(
  messages: unknown[],
  cwd: string,
  compaction: readonly CompactionMarker[] = [],
  options: { sessionPath?: string; lazyImages?: boolean } = {},
): ChatItem[] {
  const toolResults = new Map<string, Record<string, unknown>>();
  for (const message of messages) {
    if (isRecord(message) && message.role === "toolResult" && typeof message.toolCallId === "string") {
      toolResults.set(message.toolCallId, message);
    }
  }

  const markersByIndex = new Map<number, CompactionMarker[]>();
  const items: ChatItem[] = [];
  for (const marker of compaction) {
    const bucket = markersByIndex.get(marker.afterIndex) ?? [];
    bucket.push(marker);
    markersByIndex.set(marker.afterIndex, bucket);
  }
  const insertMarkers = (index: number) => {
    for (const marker of markersByIndex.get(index) ?? []) items.push(compactionItem(marker));
  };

  for (let index = 0; index < messages.length; index += 1) {
    insertMarkers(index);
    const message = messages[index];
    if (!isRecord(message)) continue;
    if (message.role === "user") {
      const images: PromptImage[] = [];
      let text = "";
      if (Array.isArray(message.content)) {
        for (const block of message.content) {
          if (!isRecord(block)) continue;
          if (block.type === "text") text += String(block.text ?? "");
          if (block.type === "image" && typeof block.data === "string") {
            images.push({
              data: block.data,
              mimeType: String(block.mimeType ?? "image/png"),
            });
          }
        }
      } else {
        text = String(message.content ?? "");
      }
      items.push({
        kind: "user",
        id: `user-${message.timestamp ?? items.length}`,
        text: displayUserPrompt(text),
        images: images.length > 0 ? images : undefined,
        timestamp: typeof message.timestamp === "number" ? message.timestamp : Date.now(),
      });
      continue;
    }
    if (message.role === "assistant" && Array.isArray(message.content)) {
      const { text, thinking } = extractAssistantContent(message.content);
      if (text || thinking) {
        items.push({
          kind: "assistant",
          id: `assistant-${message.timestamp ?? items.length}`,
          text,
          thinking,
          streaming: false,
          error:
            message.stopReason === "error"
              ? String(message.errorMessage ?? message.stopReason)
              : undefined,
          usage: usageFromMessage(message.usage),
          timestamp: typeof message.timestamp === "number" ? message.timestamp : Date.now(),
        });
      }
      for (const block of message.content) {
        if (!isRecord(block) || block.type !== "toolCall" || typeof block.id !== "string") continue;
        const result = toolResults.get(block.id);
        const images = contentToImages(result?.content);
        const sessionPath = options.sessionPath;
        const displayImages =
          options.lazyImages && sessionPath
            ? images.map((image, index) => ({
                mimeType: image.mimeType,
                data: "",
                lazy: { sessionPath, callId: block.id, index },
              }))
            : images;
        items.push({
          kind: "tool",
          id: `tool-${block.id}`,
          callId: block.id,
          name: String(block.name ?? "tool"),
          args: isRecord(block.arguments) ? block.arguments : {},
          status: result?.isError ? "error" : result ? "ok" : "running",
          output: contentToText(result?.content),
          images: displayImages.length > 0 ? displayImages : undefined,
          details: result?.details,
          durationMs: typeof result?.durationMs === "number" ? result.durationMs : undefined,
          artifactPath: artifactPathFromTool(
            String(block.name ?? ""),
            block.arguments,
            cwd,
          ),
          timestamp: typeof message.timestamp === "number" ? message.timestamp : Date.now(),
        });
      }
    }
  }
  insertMarkers(messages.length);
  return items;
}

/**
 * Display-side messages from raw session branch entries.
 *
 * `session.messages` / `buildSessionContext()` is the model-facing projection:
 * once a compaction entry exists it starts at the summary and drops the turns
 * that were summarized. Rebuilding the UI from that projection would erase
 * history the user already saw, so restore from the branch instead and let the
 * model keep its compacted view.
 */
export function messagesFromBranch(entries: readonly unknown[]): unknown[] {
  const messages: unknown[] = [];
  for (const entry of entries) {
    if (!isRecord(entry) || entry.type !== "message") continue;
    if (entry.message !== undefined) messages.push(entry.message);
  }
  return messages;
}

/**
 * Rebuild the visible transcript from raw branch entries, keeping compaction
 * boundaries where they happened. The marker sits after the messages that
 * preceded it, so an automatic compaction in the middle of a tool batch lines
 * up with the batch instead of jumping to the end of the turn.
 *
 * Pi's compaction entries do not record why they ran, so the reason comes from
 * the `workbench-compaction` custom entry appended right after the boundary.
 */
export function transcriptFromBranch(
  entries: readonly unknown[],
  cwd: string,
  options: { sessionPath?: string; lazyImages?: boolean } = {},
): ChatItem[] {
  const messages: unknown[] = [];
  const markers: CompactionMarker[] = [];
  const byCompactionId = new Map<string, CompactionMarker>();

  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    if (entry.type === "message") {
      if (entry.message !== undefined) messages.push(entry.message);
      continue;
    }
    if (entry.type === "compaction") {
      const timestamp =
        typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : Number.NaN;
      const marker: CompactionMarker = {
        id: `compaction-${String(entry.id ?? messages.length)}`,
        afterIndex: messages.length,
        tokensBefore: typeof entry.tokensBefore === "number" ? entry.tokensBefore : undefined,
        timestamp: Number.isFinite(timestamp) ? timestamp : Date.now(),
      };
      markers.push(marker);
      if (typeof entry.id === "string") byCompactionId.set(entry.id, marker);
      continue;
    }
    if (
      entry.type !== "custom" ||
      entry.customType !== "workbench-compaction" ||
      typeof entry.parentId !== "string" ||
      !isRecord(entry.data)
    ) {
      continue;
    }
    const marker = byCompactionId.get(entry.parentId);
    if (!marker) continue;
    const reason = entry.data.reason;
    if (reason === "manual" || reason === "threshold" || reason === "overflow") {
      marker.reason = reason;
    }
    if (typeof entry.data.tokensBefore === "number") marker.tokensBefore = entry.data.tokensBefore;
  }

  return transcriptFromMessages(messages, cwd, markers, options);
}

/**
 * Pi stores an expanded `/skill:name` as a `<skill …>` block. Replay shows the
 * invocation the user typed instead of the full skill body, which belongs to
 * the model context rather than the conversation UI.
 */
export function displayUserPrompt(text: string): string {
  // Keep this module free of Pi runtime imports: the renderer reuses it and
  // must not pull the Node-only SDK into the browser bundle.
  const skill = text.match(
    /^<skill name="([^"]+)" location="[^"]*">\n[\s\S]*?\n<\/skill>(?:\n\n([\s\S]+))?$/,
  );
  if (!skill) return stripPromptContext(text);
  const rest = stripPromptContext(skill[2] ?? "").trim();
  return rest ? `/skill:${skill[1]} ${rest}` : `/skill:${skill[1]}`;
}

/**
 * Pi reports usage on every completed assistant message. Older fixtures and
 * aborted turns may have an empty object, so treat missing numbers as absent.
 */
export function usageFromMessage(usage: unknown): TokenUsage | undefined {
  if (!isRecord(usage)) return undefined;
  const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  const input = number(usage.input);
  const output = number(usage.output);
  const totalTokens = number(usage.totalTokens) || input + output;
  if (!totalTokens) return undefined;
  const cost = isRecord(usage.cost) ? number(usage.cost.total) : 0;
  return {
    input,
    output,
    cacheRead: number(usage.cacheRead),
    cacheWrite: number(usage.cacheWrite),
    totalTokens,
    cost,
  };
}

export function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) => {
      if (!isRecord(block)) return "";
      if (block.type === "text") return String(block.text ?? "");
      if (block.type === "image") return "[image]";
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

export function contentToImages(content: unknown): PromptImage[] {
  if (!Array.isArray(content)) return [];
  const images: PromptImage[] = [];
  for (const block of content) {
    if (!isRecord(block) || block.type !== "image" || typeof block.data !== "string") continue;
    images.push({ data: block.data, mimeType: String(block.mimeType ?? "image/png") });
  }
  return images;
}

/** Reads one tool result's images from its raw JSONL session file. */
export function toolImagesFromSession(raw: string, callId: string): PromptImage[] {
  for (const line of raw.split("\n")) {
    if (!line.includes(callId)) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(entry) || entry.type !== "message") continue;
    const message = entry.message;
    if (!isRecord(message) || message.role !== "toolResult") continue;
    if (message.toolCallId !== callId) continue;
    return contentToImages(message.content);
  }
  return [];
}

export function extractAssistantContent(content: unknown[]): { text: string; thinking: string } {
  let text = "";
  let thinking = "";
  for (const block of content) {
    if (!isRecord(block)) continue;
    if (block.type === "text") text += String(block.text ?? "");
    if (block.type === "thinking") thinking += String(block.thinking ?? "");
  }
  return { text, thinking };
}

export function artifactPathFromTool(
  toolName: string,
  args: unknown,
  cwd: string,
): string | undefined {
  if (!isRecord(args)) return undefined;
  if (!["write", "edit", "read", "ls", "find", "grep"].includes(toolName)) return undefined;
  const candidate =
    args.path ?? args.file_path ?? args.filePath ?? args.directory ?? args.dir ?? undefined;
  if (typeof candidate !== "string" || candidate.length === 0) return undefined;
  if (candidate.startsWith(cwd)) return candidate;
  return `${cwd.replace(/\/$/, "")}/${candidate.replace(/^\.\//, "")}`;
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null;
}
