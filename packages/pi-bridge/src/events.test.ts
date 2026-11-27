import { describe, expect, it, vi } from "vitest";
import {
  applyUiEvent,
  createPiEventMapper,
  messagesFromBranch,
  toolImagesFromSession,
  transcriptFromBranch,
  transcriptFromMessages,
  settleRunningTools,
} from "./events";

const assistantMessage = (content: unknown[], extra: Record<string, unknown> = {}) => ({
  role: "assistant",
  content,
  stopReason: "stop",
  timestamp: 1,
  usage: {},
  ...extra,
});

const toolMessage = (content: unknown[]) =>
  assistantMessage(content, { stopReason: "toolUse" });

describe("Pi session event mapping", () => {
  it("carries token usage from the completed assistant message", () => {
    const mapper = createPiEventMapper("/work");
    const start = mapper.map({ type: "message_start", message: assistantMessage([]) } as never);
    const id = (start[0] as { id: string }).id;
    const end = mapper.map({
      type: "message_end",
      message: assistantMessage([{ type: "text", text: "done" }], {
        usage: {
          input: 1200,
          output: 340,
          cacheRead: 2000,
          cacheWrite: 10,
          totalTokens: 1540,
          cost: { total: 0.0042 },
        },
      }),
    } as never);
    expect(end[0]).toMatchObject({
      type: "assistant-end",
      usage: { input: 1200, output: 340, totalTokens: 1540, cost: 0.0042 },
    });
    const items = applyUiEvent(applyUiEvent([], { type: "assistant-start", id, timestamp: 1 }), end[0] as never);
    expect(items[0]).toMatchObject({ kind: "assistant", usage: { totalTokens: 1540 } });
  });

  it("keeps attached images on user turns and replayed transcripts", () => {
    const image = { data: "aGVsbG8=", mimeType: "image/png", name: "shot.png" };
    const items = applyUiEvent([], {
      type: "user",
      id: "u-image",
      text: "what is this",
      images: [image],
      timestamp: 1,
    });
    expect(items[0]).toMatchObject({ kind: "user", text: "what is this", images: [image] });

    const replayed = transcriptFromMessages(
      [
        {
          role: "user",
          content: [
            { type: "text", text: "what is this" },
            { type: "image", data: "aGVsbG8=", mimeType: "image/png" },
          ],
          timestamp: 5,
        },
      ],
      "/work",
    );
    expect(replayed[0]).toMatchObject({
      kind: "user",
      text: "what is this",
      images: [{ data: "aGVsbG8=", mimeType: "image/png" }],
    });
  });

  it("attaches and clears turn file summaries on the user message", () => {
    let items = applyUiEvent([], {
      type: "user",
      id: "u-files",
      text: "edit two files",
      timestamp: 1,
    });
    items = applyUiEvent(items, {
      type: "turn-files",
      id: "u-files",
      files: [{ relativePath: "src/app.ts", status: "modified", additions: 3, deletions: 1 }],
    });
    expect(items[0]).toMatchObject({
      kind: "user",
      files: [{ relativePath: "src/app.ts", additions: 3 }],
    });
    items = applyUiEvent(items, { type: "turn-files", id: "u-files", undone: true });
    expect(items[0]).toMatchObject({ kind: "user", filesUndone: true });
    expect(items[0]).not.toHaveProperty("files");
  });

  it("maps streaming text into assistant start and deltas", () => {
    const mapper = createPiEventMapper("/work");
    const start = mapper.map({ type: "message_start", message: assistantMessage([]) } as never);
    const id = (start[0] as { id: string }).id;
    const delta = mapper.map({
      type: "message_update",
      message: assistantMessage([{ type: "text", text: "Hi" }]),
      assistantMessageEvent: { type: "text_delta", delta: "Hi" },
    } as never);
    expect(delta).toContainEqual({
      type: "assistant-delta",
      id,
      delta: "Hi",
      channel: "text",
    });
  });

  it("maps tool execution start/end with artifact path", () => {
    const mapper = createPiEventMapper("/work");
    const start = mapper.map({
      type: "tool_execution_start",
      toolCallId: "call-1",
      toolName: "write",
      args: { path: "notes/today.md", content: "hello" },
    } as never);
    expect(start[0]).toMatchObject({
      type: "tool-start",
      callId: "call-1",
      name: "write",
      artifactPath: "/work/notes/today.md",
    });
    const end = mapper.map({
      type: "tool_execution_end",
      toolCallId: "call-1",
      toolName: "write",
      isError: false,
      result: { content: [{ type: "text", text: "wrote file" }], details: { path: "notes/today.md" } },
    } as never);
    expect(end[0]).toMatchObject({
      type: "tool-end",
      callId: "call-1",
      status: "ok",
      output: "wrote file",
    });
  });

  it("streams tool arguments before execution and keeps one tool item", () => {
    const mapper = createPiEventMapper("/work", (name) => name === "show_widget");

    const call = {
      type: "toolCall",
      id: "call-widget",
      name: "show_widget",
      arguments: { title: "Revenue" },
    };
    const started = mapper.map({
      type: "message_update",
      message: toolMessage([call]),
      assistantMessageEvent: {
        type: "toolcall_start",
        contentIndex: 0,
        partial: toolMessage([call]),
      },
    } as never);
    expect(started[0]).toMatchObject({
      type: "tool-call-start",
      callId: "call-widget",
      name: "show_widget",
    });

    let items = applyUiEvent([], started[0] as never);
    const delta = mapper.map({
      type: "message_update",
      message: toolMessage([call]),
      assistantMessageEvent: {
        type: "toolcall_delta",
        contentIndex: 0,
        delta: '"widget_code":"<style>.a{}',
        partial: toolMessage([call]),
      },
    } as never);
    items = applyUiEvent(items, delta[0] as never);
    expect(items[0]).toMatchObject({
      kind: "tool",
      status: "running",
      argsText: '"widget_code":"<style>.a{}',
    });

    const executing = mapper.map({
      type: "tool_execution_start",
      toolCallId: "call-widget",
      toolName: "show_widget",
      args: { title: "Revenue", widget_code: "<style>.a{}</style><b>x</b>" },
    } as never);
    items = applyUiEvent(items, executing[0] as never);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "tool",
      args: { widget_code: "<style>.a{}</style><b>x</b>" },
      status: "running",
    });
    expect((items[0] as { argsText?: string }).argsText).toContain("widget_code");
  });

  it("does not ship argument deltas for tools that do not opt in", () => {
    const mapper = createPiEventMapper("/work", () => false);
    const call = { type: "toolCall", id: "call-write", name: "write", arguments: {} };
    const started = mapper.map({
      type: "message_update",
      message: toolMessage([call]),
      assistantMessageEvent: {
        type: "toolcall_start",
        contentIndex: 0,
        partial: toolMessage([call]),
      },
    } as never);
    expect(started[0]).toMatchObject({ type: "tool-call-start", callId: "call-write" });
    const delta = mapper.map({
      type: "message_update",
      message: toolMessage([call]),
      assistantMessageEvent: {
        type: "toolcall_delta",
        contentIndex: 0,
        delta: '{"content":"lots of text"}',
        partial: toolMessage([call]),
      },
    } as never);
    expect(delta).toEqual([]);
  });

  it("keeps image blocks from read results for inline preview", () => {
    const mapper = createPiEventMapper("/work");
    const end = mapper.map({
      type: "tool_execution_end",
      toolCallId: "call-image",
      toolName: "read",
      isError: false,
      result: {
        content: [
          { type: "text", text: "Read image file [image/png]" },
          { type: "image", data: "aGVsbG8=", mimeType: "image/png" },
        ],
      },
    } as never);
    expect(end[0]).toMatchObject({
      type: "tool-end",
      images: [{ data: "aGVsbG8=", mimeType: "image/png" }],
    });

    const replayed = transcriptFromMessages(
      [
        {
          role: "assistant",
          content: [
            { type: "toolCall", id: "call-image", name: "read", arguments: { path: "shot.png" } },
          ],
          timestamp: 1,
        },
        {
          role: "toolResult",
          toolCallId: "call-image",
          content: [{ type: "image", data: "aGVsbG8=", mimeType: "image/png" }],
          isError: false,
          timestamp: 2,
        },
      ],
      "/work",
    );
    expect(replayed[0]).toMatchObject({
      kind: "tool",
      images: [{ data: "aGVsbG8=", mimeType: "image/png" }],
      artifactPath: "/work/shot.png",
    });
  });

  it("reduces a full event sequence into chat items", () => {
    const mapper = createPiEventMapper("/work");
    let items = applyUiEvent([], {
      type: "user",
      id: "u1",
      text: "write a file",
      timestamp: 1,
    });
    for (const event of [
      { type: "message_start", message: assistantMessage([]) },
      {
        type: "message_update",
        message: assistantMessage([{ type: "text", text: "On it." }]),
        assistantMessageEvent: { type: "text_delta", delta: "On it." },
      },
      {
        type: "message_end",
        message: assistantMessage([{ type: "text", text: "On it." }]),
      },
      {
        type: "tool_execution_start",
        toolCallId: "c1",
        toolName: "write",
        args: { path: "a.txt", content: "x" },
      },
      {
        type: "tool_execution_end",
        toolCallId: "c1",
        toolName: "write",
        isError: false,
        result: { content: [{ type: "text", text: "ok" }], details: {}, durationMs: 12 },
      },
    ]) {
      for (const uiEvent of mapper.map(event as never)) {
        items = applyUiEvent(items, uiEvent);
      }
    }
    expect(items.map((item) => item.kind)).toEqual(["user", "assistant", "tool"]);
    expect(items[1]).toMatchObject({ kind: "assistant", text: "On it.", streaming: false });
    expect(items[2]).toMatchObject({ kind: "tool", status: "ok", output: "ok", durationMs: 12 });
  });

  it("marks provider errors on the assistant item", () => {
    const mapper = createPiEventMapper("/work");
    const events = mapper.map({
      type: "message_end",
      message: assistantMessage([], { stopReason: "error", errorMessage: "boom" }),
    } as never);
    expect(events[0]).toMatchObject({ type: "assistant-end", error: "boom" });
  });

  it("leaves a user stop without an error message", () => {
    const mapper = createPiEventMapper("/work");
    const events = mapper.map({
      type: "message_end",
      message: assistantMessage([{ type: "text", text: "half" }], { stopReason: "aborted" }),
    } as never);
    expect(events[0]).toMatchObject({ type: "assistant-end", text: "half" });
    expect((events[0] as { error?: string }).error).toBeUndefined();
  });

  it("derives a tool duration when the provider result omits one", () => {
    vi.useFakeTimers();
    try {
      const mapper = createPiEventMapper("/work");
      mapper.map({
        type: "tool_execution_start",
        toolCallId: "c2",
        toolName: "bash",
        args: { command: "sleep 1" },
      } as never);
      vi.advanceTimersByTime(1500);
      const events = mapper.map({
        type: "tool_execution_end",
        toolCallId: "c2",
        toolName: "bash",
        isError: false,
        result: { content: [{ type: "text", text: "ok" }] },
      } as never);
      expect(events[0]).toMatchObject({ type: "tool-end", durationMs: 1500 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("streams partial tool details into the transcript item", () => {
    const mapper = createPiEventMapper("/work");
    const [start] = mapper.map({
      type: "tool_execution_start",
      toolCallId: "c3",
      toolName: "Agent",
      args: { description: "Audit routes" },
    } as never);
    const items = applyUiEvent([], start as never);
    const [update] = mapper.map({
      type: "tool_execution_update",
      toolCallId: "c3",
      partialResult: {
        content: [{ type: "text", text: "2 tool uses..." }],
        details: { status: "running", activity: "reading src/router.ts", tokens: "1.2k tok" },
      },
    } as never);
    const next = applyUiEvent(items, update as never);
    expect(next[0]).toMatchObject({
      kind: "tool",
      output: "2 tool uses...",
      details: { activity: "reading src/router.ts", tokens: "1.2k tok" },
    });
  });

  it("adds and resolves an inline approval card", () => {
    const request = {
      id: "call-9",
      toolName: "bash",
      command: "rm -rf build",
      rule: "recursive-delete",
      title: "Recursive delete",
      reason: "This command can delete a directory tree in one step.",
      timestamp: 9,
    };
    let items = applyUiEvent([], { type: "approval-request", request });
    expect(items).toMatchObject([
      {
        kind: "approval",
        status: "pending",
        request: { command: "rm -rf build" },
      },
    ]);
    items = applyUiEvent(items, {
      type: "approval-resolved",
      requestId: "call-9",
      decision: "allow",
      timestamp: 10,
    });
    expect(items[0]).toMatchObject({ kind: "approval", status: "allowed" });
  });
});

describe("transcript replay", () => {
  it("shows the skill invocation instead of the expanded skill block", () => {
    const items = transcriptFromMessages(
      [
        {
          role: "user",
          content:
            '<skill name="slash-smoke" location="/repo/.pi/skills/slash-smoke/SKILL.md">\n' +
            "Reply with exactly PI-SLASH-SKILL-OK.\n</skill>\n\n" +
            "with a short summary",
          timestamp: 1,
        },
      ],
      "/repo",
    );
    expect(items[0]).toMatchObject({
      kind: "user",
      text: "/skill:slash-smoke with a short summary",
    });
  });

  it("reconstructs user, assistant and tool result items", () => {
    const items = transcriptFromMessages(
      [
        { role: "user", content: "describe", timestamp: 1 },
        {
          role: "assistant",
          content: [
            { type: "text", text: "Reading." },
            { type: "toolCall", id: "c1", name: "read", arguments: { path: "README.md" } },
          ],
          stopReason: "toolUse",
          timestamp: 2,
        },
        {
          role: "toolResult",
          toolCallId: "c1",
          toolName: "read",
          content: [{ type: "text", text: "# Readme" }],
          isError: false,
          timestamp: 3,
        },
      ],
      "/repo",
    );
    expect(items).toHaveLength(3);
    expect(items[2]).toMatchObject({
      kind: "tool",
      name: "read",
      status: "ok",
      artifactPath: "/repo/README.md",
    });
  });
});

describe("queued prompts", () => {
  it("promotes a queued turn to the tail without duplicating it", () => {
    let items = applyUiEvent([], {
      type: "user-queued",
      id: "q1",
      text: "second",
      timestamp: 1,
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "user", pending: true, text: "second" });

    items = applyUiEvent(items, {
      type: "assistant-start",
      id: "a1",
      timestamp: 1,
    });
    items = applyUiEvent(items, { type: "user", id: "q1", text: "second", timestamp: 2 });
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ kind: "assistant", id: "a1" });
    expect(items[1]).toMatchObject({ kind: "user", text: "second" });
    expect((items[1] as { pending?: boolean }).pending ?? false).toBe(false);
  });

  it("removes pending turns when the queue is cleared", () => {
    let items = applyUiEvent([], { type: "user", id: "u1", text: "sent", timestamp: 1 });
    items = applyUiEvent(items, { type: "user-queued", id: "q1", text: "queued", timestamp: 2 });
    items = applyUiEvent(items, { type: "queue-cleared", count: 1 });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: "u1" });
  });

  it("removes only the cancelled queued turn", () => {
    let items = applyUiEvent([], { type: "user", id: "u1", text: "sent", timestamp: 1 });
    items = applyUiEvent(items, { type: "user-queued", id: "q1", text: "first", timestamp: 2 });
    items = applyUiEvent(items, { type: "user-queued", id: "q2", text: "second", timestamp: 3 });
    items = applyUiEvent(items, { type: "queue-remove", id: "q1" });
    expect(items.map((item) => item.id)).toEqual(["u1", "q2"]);
  });

  it("reorders pending prompts inside their own slots", () => {
    let items = applyUiEvent([], { type: "user", id: "u1", text: "sent", timestamp: 1 });
    items = applyUiEvent(items, { type: "user-queued", id: "q1", text: "first", timestamp: 2 });
    items = applyUiEvent(items, {
      type: "assistant-start",
      id: "a1",
      timestamp: 3,
    });
    items = applyUiEvent(items, { type: "user-queued", id: "q2", text: "second", timestamp: 4 });
    items = applyUiEvent(items, { type: "queue-reorder", id: "q2", index: 0 });
    expect(items.map((item) => item.id)).toEqual(["u1", "q2", "a1", "q1"]);
  });

  it("renders a steering message inline without marking it pending", () => {
    let items = applyUiEvent([], { type: "user", id: "u1", text: "start", timestamp: 1 });
    items = applyUiEvent(items, {
      type: "user-steer",
      id: "s1",
      text: "try the other file",
      timestamp: 2,
    });
    expect(items).toHaveLength(2);
    expect(items[1]).toMatchObject({
      kind: "user",
      id: "s1",
      text: "try the other file",
      steer: true,
    });
    expect(items[1]).not.toHaveProperty("pending");
  });
});

describe("branch changes", () => {
  it("replaces the transcript when a rewind or fork lands", () => {
    const items = applyUiEvent(
      applyUiEvent([], { type: "user", id: "u1", text: "hello", timestamp: 1 }),
      { type: "assistant-start", id: "a1", timestamp: 2 },
    );
    expect(items).toHaveLength(2);
    const reset = applyUiEvent(items, { type: "reset", items: [] });
    expect(reset).toEqual([]);
  });
});

describe("thinking timing", () => {
  it("records when reasoning starts and ends so the UI can collapse it", () => {
    let items = applyUiEvent([], { type: "assistant-start", id: "a1", timestamp: 1 });
    items = applyUiEvent(items, {
      type: "assistant-delta",
      id: "a1",
      delta: "plan",
      channel: "thinking",
    });
    const started = (items[0] as { thinkingStartedAt?: number }).thinkingStartedAt;
    expect(typeof started).toBe("number");
    items = applyUiEvent(items, {
      type: "assistant-delta",
      id: "a1",
      delta: "answer",
      channel: "text",
    });
    const ended = (items[0] as { thinkingEndedAt?: number }).thinkingEndedAt;
    expect(typeof ended).toBe("number");
    expect(ended!).toBeGreaterThanOrEqual(started!);
  });
});

describe("restoring a compacted session", () => {
  it("keeps summarized turns because display reads raw branch messages", () => {
    const entries = [
      { type: "message", id: "u1", message: { role: "user", content: "old prompt", timestamp: 1 } },
      {
        type: "message",
        id: "a1",
        message: assistantMessage([{ type: "text", text: "old answer" }]),
      },
      {
        type: "compaction",
        id: "c1",
        summary: "Earlier work",
        firstKeptEntryId: "u2",
        tokensBefore: 1000,
        timestamp: "2026-01-01T00:00:00.000Z",
      },
      { type: "message", id: "u2", message: { role: "user", content: "new prompt", timestamp: 3 } },
    ];

    const items = transcriptFromMessages(messagesFromBranch(entries), "/work");
    expect(items.map((item) => ("text" in item ? item.text : ""))).toEqual([
      "old prompt",
      "old answer",
      "new prompt",
    ]);
  });

  it("ignores non-message entries and empty branches", () => {
    expect(messagesFromBranch([])).toEqual([]);
    expect(
      messagesFromBranch([
        { type: "label", id: "l1" },
        { type: "message", id: "u1", message: { role: "user", content: "hi" } },
      ]),
    ).toHaveLength(1);
  });

  it("places the boundary marker where the compaction happened", () => {
    const entries = [
      { type: "message", id: "u1", message: { role: "user", content: "collect state", timestamp: 1 } },
      {
        type: "message",
        id: "a1",
        message: toolMessage([
          { type: "toolCall", id: "t1", name: "read", arguments: { path: "a.ts" } },
        ]),
      },
      {
        type: "message",
        id: "r1",
        message: {
          role: "toolResult",
          toolCallId: "t1",
          toolName: "read",
          content: [{ type: "text", text: "file" }],
        },
      },
      {
        type: "compaction",
        id: "c1",
        summary: "Earlier work",
        firstKeptEntryId: "u1",
        tokensBefore: 128000,
        timestamp: "2026-01-01T00:00:00.000Z",
      },
      {
        type: "custom",
        id: "m1",
        parentId: "c1",
        customType: "workbench-compaction",
        data: { reason: "threshold", tokensBefore: 128000 },
      },
      { type: "message", id: "u2", message: { role: "user", content: "continue", timestamp: 9 } },
    ];

    const items = transcriptFromBranch(entries, "/work");
    expect(items.map((item) => item.kind)).toEqual(["user", "tool", "compaction", "user"]);
    expect(items[2]).toMatchObject({
      kind: "compaction",
      reason: "threshold",
      tokensBefore: 128000,
    });
  });

  it("keeps the marker when the reason was never recorded", () => {
    const items = transcriptFromBranch(
      [
        { type: "message", id: "u1", message: { role: "user", content: "hi", timestamp: 1 } },
        {
          type: "compaction",
          id: "c1",
          summary: "Earlier",
          firstKeptEntryId: "u1",
          tokensBefore: 42000,
          timestamp: "2026-01-01T00:00:00.000Z",
        },
      ],
      "/work",
    );
    expect(items).toHaveLength(2);
    expect(items[1]).toMatchObject({ kind: "compaction", tokensBefore: 42000 });
    expect((items[1] as { reason?: string }).reason).toBeUndefined();
  });
});

describe("lazy transcript images", () => {
  const entries = [
    {
      type: "message",
      id: "a1",
      message: assistantMessage([
        { type: "toolCall", id: "t1", name: "read", arguments: { path: "shot.png" } },
      ]),
    },
    {
      type: "message",
      id: "r1",
      message: {
        role: "toolResult",
        toolCallId: "t1",
        toolName: "read",
        content: [{ type: "image", data: "QUJD", mimeType: "image/png" }],
      },
    },
  ];

  it("replaces restored tool image bytes with a session reference", () => {
    const items = transcriptFromBranch(entries, "/work", {
      sessionPath: "/data/sessions/one.jsonl",
      lazyImages: true,
    });
    expect(items[0]).toMatchObject({
      kind: "tool",
      images: [
        {
          data: "",
          mimeType: "image/png",
          lazy: { sessionPath: "/data/sessions/one.jsonl", callId: "t1", index: 0 },
        },
      ],
    });
  });

  it("resolves referenced images from the raw session file", () => {
    const raw = entries.map((entry) => JSON.stringify(entry)).join("\n");
    expect(toolImagesFromSession(raw, "t1")).toEqual([
      { data: "QUJD", mimeType: "image/png" },
    ]);
    expect(toolImagesFromSession(raw, "other")).toEqual([]);
  });
});

describe("compaction events", () => {
  it("maps start and end to one boundary with reason and token count", () => {
    const mapper = createPiEventMapper("/work");
    const start = mapper.map({ type: "compaction_start", reason: "threshold" } as never);
    expect(start[0]).toMatchObject({ type: "compaction-start", reason: "threshold" });
    const id = (start[0] as { id: string }).id;
    const end = mapper.map({
      type: "compaction_end",
      reason: "threshold",
      result: { summary: "s", firstKeptEntryId: "u1", tokensBefore: 128000 },
      aborted: false,
      willRetry: false,
    } as never);
    expect(end[0]).toMatchObject({
      type: "compaction-end",
      id,
      reason: "threshold",
      tokensBefore: 128000,
    });
  });

  it("turns the live row into a settled marker, or removes it when aborted", () => {
    let items = applyUiEvent([], {
      type: "compaction-start",
      id: "c1",
      reason: "manual",
      timestamp: 1,
    });
    expect(items[0]).toMatchObject({ kind: "compaction", live: true, reason: "manual" });

    items = applyUiEvent(items, {
      type: "compaction-end",
      id: "c1",
      reason: "manual",
      tokensBefore: 64000,
      timestamp: 2,
    });
    expect(items[0]).toMatchObject({
      kind: "compaction",
      live: false,
      reason: "manual",
      tokensBefore: 64000,
    });

    const live = applyUiEvent([], {
      type: "compaction-start",
      id: "c2",
      reason: "overflow",
      timestamp: 3,
    });
    expect(
      applyUiEvent(live, {
        type: "compaction-end",
        id: "c2",
        reason: "overflow",
        aborted: true,
        timestamp: 4,
      }),
    ).toEqual([]);
  });

  it("surfaces a failed compaction as an error notice", () => {
    const live = applyUiEvent([], {
      type: "compaction-start",
      id: "c3",
      reason: "threshold",
      timestamp: 1,
    });
    const failed = applyUiEvent(live, {
      type: "compaction-end",
      id: "c3",
      reason: "threshold",
      error: "Compaction failed: boom",
      timestamp: 2,
    });
    expect(failed[0]).toMatchObject({
      kind: "notice",
      tone: "error",
      text: "Compaction failed: boom",
    });
  });
});

describe("settleRunningTools", () => {
  const tool = (id: string, status: "running" | "ok" | "error") => ({
    kind: "tool" as const,
    id,
    callId: id,
    name: "bash",
    args: {},
    status,
    output: "",
    timestamp: 1,
  });

  it("closes a tool left running by an interrupted turn", () => {
    // The bug: the card renders its spinner on `status === "running"` and nothing
    // ever changed it, so it span through every later turn.
    const settled = settleRunningTools([tool("a", "running")], "stopped");
    expect(settled[0]).toMatchObject({ status: "aborted", output: "stopped" });
  });

  it("leaves finished tools alone", () => {
    const items = [tool("a", "ok"), tool("b", "error")];
    expect(settleRunningTools(items, "stopped")).toBe(items);
  });

  it("returns the same array when nothing was running", () => {
    // Identity matters: the caller skips a repaint on `===`.
    const items = [tool("a", "ok")];
    expect(settleRunningTools(items, "x")).toBe(items);
  });

  it("keeps output a tool already produced", () => {
    const withOutput = { ...tool("a", "running"), output: "line 1" };
    expect(settleRunningTools([withOutput], "stopped")[0]).toMatchObject({ output: "line 1" });
  });
});
