import type { ChatItem } from "@pi-workbench/plugin-api";

export interface QuestionnaireOption {
  label: string;
  description: string;
  preview?: string;
}

export interface QuestionnaireQuestion {
  header: string;
  question: string;
  multiSelect: boolean;
  options: QuestionnaireOption[];
}

export interface QuestionnaireAnswer {
  question: string;
  answer: string;
}

/** One live questionnaire, driven by the sequential select/input walker. */
export interface QuestionnaireState {
  toolCallId: string;
  questions: QuestionnaireQuestion[];
  /** 0-based index of the question the next dialog belongs to. */
  index: number;
  answers: QuestionnaireAnswer[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/**
 * Reads the validated `ask_user_question` tool arguments off a transcript item.
 * Returns undefined for any other tool or a partial argument stream.
 */
export function readQuestions(args: unknown): QuestionnaireQuestion[] | undefined {
  if (!isRecord(args) || !Array.isArray(args.questions)) return undefined;
  const questions: QuestionnaireQuestion[] = [];
  for (const entry of args.questions) {
    if (!isRecord(entry)) continue;
    const question = text(entry.question);
    if (!question) continue;
    const options: QuestionnaireOption[] = [];
    if (Array.isArray(entry.options)) {
      for (const option of entry.options) {
        if (!isRecord(option)) continue;
        const label = text(option.label);
        if (!label) continue;
        options.push({
          label,
          description: text(option.description),
          preview: text(option.preview) || undefined,
        });
      }
    }
    if (options.length === 0) continue;
    questions.push({
      header: text(entry.header),
      question,
      multiSelect: entry.multiSelect === true,
      options,
    });
  }
  return questions.length > 0 ? questions : undefined;
}

/** Newest still-running questionnaire in the transcript. */
export function findRunningQuestionnaire(
  items: readonly ChatItem[],
): { toolCallId: string; questions: QuestionnaireQuestion[] } | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item?.kind !== "tool" || item.name !== "ask_user_question") continue;
    if (item.status !== "running") continue;
    const questions = readQuestions(item.args);
    if (questions) return { toolCallId: item.id, questions };
  }
  return undefined;
}

const normalize = (value: string): string => value.replace(/\s+/g, " ").trim();

/**
 * Picks the question a `select`/`input` title belongs to. The walker prefixes
 * `[header]` and folds previews into the title, so both header and body are
 * matched instead of trusting the index alone.
 */
function questionIndexForTitle(
  questions: readonly QuestionnaireQuestion[],
  title: string,
  expected: number,
): number | undefined {
  const normalized = normalize(title);
  const matches = (question: QuestionnaireQuestion) =>
    normalized.includes(normalize(question.question)) ||
    (question.header.length > 0 && normalized.startsWith(`[${question.header}]`));
  if (matches(questions[expected]!)) return expected;
  const found = questions.findIndex(matches);
  return found >= 0 ? found : undefined;
}

/**
 * Advances or starts the questionnaire state for an incoming dialog request.
 *
 * The extension walks questions one primitive at a time, so the workbench only
 * ever recognises the current question. Returning undefined leaves ordinary
 * select/confirm/input dialogs untouched.
 */
export function questionnaireForDialog(
  current: QuestionnaireState | undefined,
  running: { toolCallId: string; questions: QuestionnaireQuestion[] },
  title: string,
): QuestionnaireState | undefined {
  const base: QuestionnaireState =
    current?.toolCallId === running.toolCallId
      ? current
      : {
          toolCallId: running.toolCallId,
          questions: running.questions,
          index: 0,
          answers: [],
        };
  const expected = Math.min(base.index, running.questions.length - 1);
  const index = questionIndexForTitle(running.questions, title, expected);
  if (index === undefined) return undefined;
  return { ...base, questions: running.questions, index };
}

/** Human-readable answer for the finished tab, decoded from the walker reply. */
export function describeAnswer(
  question: QuestionnaireQuestion,
  raw: string | boolean | undefined,
): string {
  if (raw === undefined) return "";
  if (typeof raw === "boolean") return raw ? "Yes" : "No";
  const value = raw.trim();
  if (!question.multiSelect) return value;
  const [selection = "", ...rest] = value.split(";");
  const custom = rest.join(";").trim();
  const labels = selection
    .split(/[,\s]+/)
    .filter((token) => /^\d+\.?$/.test(token))
    .map((token) => question.options[Number.parseInt(token, 10) - 1]?.label)
    .filter((label): label is string => Boolean(label));
  if (labels.length === 0) return custom || value;
  return custom ? `${labels.join(", ")} — ${custom}` : labels.join(", ");
}

/**
 * Encodes the GUI's answer into what the sequential walker expects: an option
 * label (or free text) for select, `1,3; note` for multi-select input.
 */
export function encodeAnswer(
  question: QuestionnaireQuestion,
  optionIndexes: readonly number[],
  custom: string,
): string | undefined {
  const note = custom.trim();
  if (!question.multiSelect) {
    if (optionIndexes.length > 0) return question.options[optionIndexes[0]!]?.label;
    return note.length > 0 ? note : undefined;
  }
  if (optionIndexes.length === 0 && note.length === 0) return "";
  const numbers = optionIndexes.map((index) => String(index + 1)).join(",");
  if (!note) return numbers;
  return numbers ? `${numbers}; ${note}` : note;
}
