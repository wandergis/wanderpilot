import { describe, expect, it } from "vitest";
import type { ChatItem } from "@pi-workbench/plugin-api";
import {
  describeAnswer,
  encodeAnswer,
  findRunningQuestionnaire,
  questionnaireForDialog,
  readQuestions,
  type QuestionnaireQuestion,
} from "./questionnaire";

const questions = [
  {
    header: "Scope",
    question: "Which auth flow should ship?",
    multiSelect: false,
    options: [
      { label: "Password", description: "Classic login" },
      { label: "Passkey", description: "WebAuthn only" },
    ],
  },
  {
    header: "Platforms",
    question: "Which platforms are in scope?",
    multiSelect: true,
    options: [
      { label: "macOS", description: "Desktop" },
      { label: "Windows", description: "Desktop" },
      { label: "Linux", description: "Desktop" },
    ],
  },
] satisfies QuestionnaireQuestion[];

const runningItem: ChatItem = {
  kind: "tool",
  id: "tool-call-7",
  callId: "call-7",
  name: "ask_user_question",
  args: { questions },
  status: "running",
  output: "",
  timestamp: 1,
};

describe("readQuestions / findRunningQuestionnaire", () => {
  it("normalizes the tool arguments and ignores malformed questions", () => {
    const parsed = readQuestions({
      questions: [
        { header: "A", question: "Pick", options: [{ label: "x", description: "y" }] },
        { header: "B", question: "Broken", options: [] },
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed?.[0]).toMatchObject({ header: "A", question: "Pick", multiSelect: false });
  });

  it("only finds a running ask_user_question call", () => {
    expect(findRunningQuestionnaire([runningItem])?.toolCallId).toBe("tool-call-7");
    expect(
      findRunningQuestionnaire([{ ...runningItem, status: "ok" } as ChatItem]),
    ).toBeUndefined();
  });
});

describe("questionnaireForDialog", () => {
  const running = { toolCallId: "tool-call-7", questions };

  it("starts at the first question", () => {
    const state = questionnaireForDialog(
      undefined,
      running,
      "[Scope] Which auth flow should ship?",
    );
    expect(state).toMatchObject({ index: 0, answers: [], toolCallId: "tool-call-7" });
  });

  it("advances to the question named by the next dialog title", () => {
    const first = questionnaireForDialog(undefined, running, "[Scope] Which auth flow should ship?");
    const advanced = questionnaireForDialog(
      { ...first!, index: 1 },
      running,
      "[Platforms] Which platforms are in scope?\n\n1. macOS",
    );
    expect(advanced?.index).toBe(1);
  });

  it("recovers the index when the walker re-asks an earlier question", () => {
    const state = questionnaireForDialog(
      { toolCallId: "tool-call-7", questions, index: 1, answers: [] },
      running,
      "[Scope] Which auth flow should ship?",
    );
    expect(state?.index).toBe(0);
  });

  it("leaves unrelated dialogs alone", () => {
    expect(
      questionnaireForDialog(undefined, running, "Choose a directory"),
    ).toBeUndefined();
  });
});

describe("answers", () => {
  it("encodes a picked option as its label", () => {
    expect(encodeAnswer(questions[0]!, [1], "")).toBe("Passkey");
  });

  it("encodes free text directly for single select", () => {
    expect(encodeAnswer(questions[0]!, [], " OTP by email ")).toBe("OTP by email");
  });

  it("encodes multi-select as walker numbers plus a note", () => {
    expect(encodeAnswer(questions[1]!, [0, 2], "no ARM")).toBe("1,3; no ARM");
  });

  it("keeps an empty multi-select commit empty", () => {
    expect(encodeAnswer(questions[1]!, [], "")).toBe("");
  });

  it("describes a multi-select reply with labels", () => {
    expect(describeAnswer(questions[1]!, "1,3; no ARM")).toBe("macOS, Linux — no ARM");
    expect(describeAnswer(questions[1]!, "")).toBe("");
  });
});
