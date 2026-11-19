import { ICONS, createShell, truncate } from "./shared.mjs";
import { EN, ZH_CN } from "./locales.mjs";

function questionsFrom(item) {
  return Array.isArray(item?.args?.questions) ? item.args.questions : [];
}

export function mount(root, { item, api }) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const questions = questionsFrom(item);
  const result = item?.details;
  const answers = Array.isArray(result?.answers) ? result.answers : [];
  const running = item?.status === "running";
  const failed = item?.status === "error";
  const cancelled = Boolean(result?.cancelled);
  const pendingQuestion =
    questions[0]?.question ?? questions[0]?.header ?? t("harness.question");
  const summary =
    running || failed || cancelled
      ? truncate(pendingQuestion, 110)
      : truncate(answers[0]?.answer ?? item?.output ?? t("harness.answered"), 110);

  const shell = createShell(root, {
    testId: "ask-card",
    icon: ICONS.ask,
    title: t("harness.ask"),
    summary,
    open: running || failed,
    state: failed ? "error" : running ? "running" : "ok",
  });
  shell.setState(failed ? "error" : running ? "running" : cancelled ? "error" : "ok");

  if (running) {
    const note = document.createElement("div");
    note.className = "hb-note";
    note.textContent = t("harness.waiting");
    shell.body.append(note);
    if (questions.length > 1) {
      const chips = document.createElement("div");
      chips.className = "hb-chips";
      for (const [index, entry] of questions.entries()) {
        const chip = document.createElement("span");
        chip.className = "hb-chip";
        chip.textContent = `${index + 1}. ${truncate(entry?.header ?? entry?.question, 46)}`;
        chips.append(chip);
      }
      shell.body.append(chips);
    }
    return shell.finish();
  }

  if (answers.length === 0) {
    const note = document.createElement("div");
    note.className = "hb-note";
    note.textContent = cancelled
      ? t("harness.cancelled")
      : String(item?.output ?? "").trim() || t("harness.noAnswer");
    shell.body.append(note);
    return shell.finish();
  }

  const list = document.createElement("div");
  list.className = "hb-qa";
  for (const entry of answers) {
    const question = document.createElement("div");
    question.className = "hb-q";
    question.textContent = String(entry?.question ?? questions[entry?.questionIndex]?.question ?? "");
    const answer = document.createElement("div");
    answer.className = "hb-a";
    answer.textContent = Array.isArray(entry?.selected)
      ? entry.selected.join(", ")
      : String(entry?.answer ?? "");
    list.append(question, answer);
  }
  if (result?.globalNote) {
    const note = document.createElement("div");
    note.className = "hb-note";
    note.textContent = String(result.globalNote);
    list.append(note);
  }
  shell.body.append(list);
  return shell.finish();
}
