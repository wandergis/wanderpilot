import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import type {
  QuestionnaireAnswer,
  QuestionnaireQuestion,
} from "./questionnaire";

/**
 * Structured questionnaire metadata attached to the select/input dialog that
 * the rpiv walker opens. The renderer draws every question in one card and
 * answers only the current one; the walker then asks for the next.
 */
export interface WorkbenchQuestionnaire {
  toolCallId: string;
  questions: QuestionnaireQuestion[];
  index: number;
  answers: QuestionnaireAnswer[];
}

export type WorkbenchDialogRequest =
  | {
      kind: "select";
      title: string;
      options: string[];
      questionnaire?: WorkbenchQuestionnaire;
      signal?: AbortSignal;
    }
  | {
      kind: "confirm";
      title: string;
      message: string;
      signal?: AbortSignal;
    }
  | {
      kind: "input";
      title: string;
      placeholder?: string;
      questionnaire?: WorkbenchQuestionnaire;
      signal?: AbortSignal;
    };

export interface WorkbenchUiHandlers {
  dialog: (request: WorkbenchDialogRequest) => Promise<string | boolean | undefined>;
  notify: (message: string, type?: "info" | "warning" | "error") => void;
  status: (key: string, text: string | undefined) => void;
}

/**
 * The subset of Pi's terminal UI that has a meaningful desktop equivalent.
 * TUI-only affordances stay no-ops; `mode: "rpc"` keeps dialog-first extensions
 * on select/input instead of asking for a terminal component tree.
 */
export function createWorkbenchUiContext(handlers: WorkbenchUiHandlers): ExtensionUIContext {
  const theme = {
    name: "workbench",
    appearance: "dark" as const,
    colors: {},
    style: (_text: string) => _text,
    fg: (_color: string, text: string) => text,
    bg: (_color: string, text: string) => text,
    bold: (text: string) => text,
    italic: (text: string) => text,
    underline: (text: string) => text,
    inverse: (text: string) => text,
    strikethrough: (text: string) => text,
    getFgAnsi: () => "",
    getBgAnsi: () => "",
    getColorMode: () => "truecolor",
    getThinkingBorderColor: () => (text: string) => text,
    getBashModeBorderColor: () => (text: string) => text,
  };

  const noop = () => {};
  const context: ExtensionUIContext = {
    select: (title, options, opts) =>
      handlers.dialog({ kind: "select", title, options, signal: opts?.signal }) as Promise<
        string | undefined
      >,
    confirm: (title, message, opts) =>
      handlers.dialog({ kind: "confirm", title, message, signal: opts?.signal }) as Promise<boolean>,
    input: (title, placeholder, opts) =>
      handlers.dialog({ kind: "input", title, placeholder, signal: opts?.signal }) as Promise<
        string | undefined
      >,
    notify: (message, type) => handlers.notify(message, type),
    onTerminalInput: () => noop,
    setStatus: (key, text) => handlers.status(key, text),
    setWorkingMessage: noop,
    setWorkingVisible: noop,
    setWorkingIndicator: noop,
    setHiddenThinkingLabel: noop,
    setWidget: noop,
    setFooter: noop,
    setHeader: noop,
    setTitle: noop,
    custom: async () => undefined as never,
    pasteToEditor: noop,
    setEditorText: noop,
    getEditorText: () => "",
    editor: (title, prefill) =>
      handlers.dialog({ kind: "input", title, placeholder: prefill }) as Promise<string | undefined>,
    addAutocompleteProvider: noop,
    setEditorComponent: noop,
    getEditorComponent: () => undefined,
    theme: theme as never,
    getAllThemes: () => [],
    getTheme: () => undefined,
    setTheme: () => ({ success: false, error: "Themes are managed by the workbench." }),
    getToolsExpanded: () => true,
    setToolsExpanded: noop,
  };
  return context;
}
