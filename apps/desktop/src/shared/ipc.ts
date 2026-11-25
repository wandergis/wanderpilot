import type {
  ChatItem,
  CommandSnapshot,
  CommandResult,
  PluginSnapshot,
  SessionChange,
  SessionConflict,
  SessionSummary,
  TerminalRun,
  TerminalSessionStatus,
  WorkbenchSnapshot,
} from "@wanderpilot/plugin-api";
import type { PiEngineState, PiUiEvent } from "@wanderpilot/pi-bridge";

export interface UiPromptRequest {
  id: string;
  kind: "pick" | "input";
  title?: string;
  message?: string;
  placeholder?: string;
  value?: string;
  password?: boolean;
  items?: Array<{ id: string; label: string; description?: string; detail?: string }>;
}

export type WorkbenchEvent =
  | { type: "snapshot"; snapshot: WorkbenchSnapshot }
  | { type: "engine"; state: PiEngineState; background?: boolean }
  | { type: "attention"; sessionId: string; kind: "done" | "error" | null }
  | { type: "ui"; event: PiUiEvent; sessionId?: string }
  | { type: "sessions"; sessions: SessionSummary[] }
  | { type: "plugins"; plugins: PluginSnapshot[] }
  | { type: "theme"; theme: WorkbenchSnapshot["theme"] }
  | { type: "commands"; commands: CommandSnapshot[] }
  | {
      type: "toast";
      message: string;
      tone: string;
      actions?: Array<{ label: string; command: string; args?: string }>;
    }
  | { type: "overlay"; id?: string; section?: string; close?: boolean }
  | {
      type: "plugin-progress";
      id: string;
      pluginId?: string;
      title?: string;
      message?: string;
      percent?: number;
      cancellable?: boolean;
      close?: boolean;
    }
  | { type: "plugin-data"; pluginId: string; data: unknown }
  | { type: "file"; action: "open"; path: string; line?: number }
  | { type: "ui-event"; name: string; payload?: unknown }
  | { type: "ui-prompt"; request: UiPromptRequest }
  | { type: "changes"; changes: SessionChange[] }
  | { type: "conflict"; conflict: SessionConflict }
  | {
      type: "terminal";
      id: string;
      chunk?: string;
      stream?: "stdout" | "stderr";
      run?: TerminalRun;
    }
  | { type: "terminal-data"; sessionId: string; data: string }
  | { type: "terminal-session"; session: TerminalSessionStatus }
  | { type: "settings"; settings: Record<string, unknown> }
  | { type: "workspace"; cwd: string; recent: string[] }
  | { type: "agent" }
  | {
      type: "extension-dialog";
      request: import("@wanderpilot/pi-bridge").EngineDialogRequest;
      sessionId?: string;
    }
  | { type: "extension-dialog-resolved"; id: string; sessionId?: string }
  | {
      /**
       * A dialog expired unanswered.
       *
       * `answer` is the recommended option that was used instead; absent when
       * nothing defensible could be chosen and the run stopped.
       */
      type: "dialog-timeout";
      id: string;
      sessionId?: string;
      answer?: string;
    };

export interface WorkbenchBridge {
  invoke<T = unknown>(method: string, ...args: unknown[]): Promise<T>;
  onEvent(listener: (event: WorkbenchEvent) => void): () => void;
}

export interface BootstrapPayload {
  snapshot: WorkbenchSnapshot;
  transcript: ChatItem[];
  /** Overlay already requested before the renderer subscribed (e.g. onboarding). */
  overlay?: { id: string; section?: string };
}

export type { CommandResult };
