import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type {
  ChatItem,
  PluginSnapshot,
  SubagentRun,
  WorkbenchSnapshot,
} from "@pi-workbench/plugin-api";
import { invoke } from "../bridge";
import { useT } from "../i18n";
import type { PluginRuntime } from "../plugin-runtime";
import { MessageStream } from "./MessageStream";

export interface TranscriptView {
  title: string;
  subtitle?: string;
  items: ChatItem[];
  subagentId?: string;
}

/**
 * Read-only conversation surface used for subagent runs.
 *
 * It reuses `MessageStream`, so a child transcript gets the same user bubble,
 * markdown, thinking fold, grouped tool run and plugin chat cards as the main
 * conversation. The drawer sits inside the chat column and keeps the session
 * list and inspector reachable.
 */
export function TranscriptDrawer({
  view,
  snapshot,
  plugins,
  runtime,
  onClose,
}: {
  view: TranscriptView;
  snapshot: WorkbenchSnapshot;
  plugins: PluginSnapshot[];
  runtime: PluginRuntime;
  onClose: () => void;
}) {
  const t = useT();
  const [items, setItems] = useState<ChatItem[]>(view.items);

  useEffect(() => {
    setItems(view.items);
  }, [view]);

  // A running child writes its JSONL line by line, so poll the rebuilt chat
  // until the fleet reports the run settled.
  useEffect(() => {
    const id = view.subagentId;
    if (!id) return;
    let cancelled = false;
    let timer: number | undefined;
    const load = async () => {
      try {
        const [next, runs] = await Promise.all([
          invoke<ChatItem[]>("agent:subagent-chat", id),
          invoke<SubagentRun[]>("agent:subagents"),
        ]);
        if (!cancelled && Array.isArray(next) && next.length > 0) setItems(next);
        if (!cancelled && runs.find((run) => run.id === id)?.status !== "running" && timer) {
          window.clearInterval(timer);
          timer = undefined;
        }
      } catch {
        // The transcript file may not exist yet on the first tick.
      }
    };
    void load();
    timer = window.setInterval(() => void load(), 1200);
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
    };
  }, [view.subagentId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="transcript-drawer" data-testid="transcript-drawer">
      <button
        type="button"
        className="transcript-drawer-backdrop"
        aria-label={t("dialog.cancel")}
        onClick={onClose}
      />
      <section className="transcript-drawer-panel">
        <header className="transcript-drawer-head">
          <div className="transcript-drawer-headings">
            <span className="transcript-drawer-title">{view.title}</span>
            {view.subtitle ? (
              <span className="transcript-drawer-subtitle">{view.subtitle}</span>
            ) : null}
          </div>
          <button
            type="button"
            className="transcript-drawer-close"
            title={t("dialog.cancel")}
            aria-label={t("dialog.cancel")}
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </header>
        <div className="transcript-drawer-body">
          <MessageStream
            items={items}
            snapshot={{ ...snapshot, activeSessionId: `subagent:${view.title}` }}
            plugins={plugins}
            runtime={runtime}
            running={false}
            findOpen={false}
            onCloseFind={() => undefined}
            readOnly
          />
        </div>
      </section>
    </div>
  );
}
