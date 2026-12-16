import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp, MessageSquare, Send, X } from "lucide-react";
import type { EngineDialogRequest } from "@wanderpilot/pi-bridge";
import { encodeAnswer } from "@wanderpilot/pi-bridge/questionnaire";
import { useT } from "../i18n";

const tabLabel = (value: string, length = 22): string =>
  value.length > length ? `${value.slice(0, length)}…` : value;

/**
 * The one control that folds the card down to its header.
 *
 * Deliberately a button and not a click on the header: the header is where the
 * eye rests while reading the question, and a card that collapses when the
 * person meant to click an option is worse than one that never collapses.
 */
function CollapseButton({
  collapsed,
  onToggle,
  label,
}: {
  collapsed: boolean;
  onToggle: () => void;
  label: string;
}) {
  const Icon = collapsed ? ChevronDown : ChevronUp;
  return (
    <button
      type="button"
      className="ext-dialog-collapse"
      data-testid="extension-dialog-collapse"
      aria-expanded={!collapsed}
      aria-label={label}
      title={label}
      onClick={onToggle}
    >
      <Icon size={13} />
    </button>
  );
}

/**
 * Inline host for Pi extension dialogs (`ui.select` / `ui.confirm` / `ui.input`).
 * It sits directly above the composer so a running tool can block on the user
 * without a modal covering the conversation.
 *
 * `ask_user_question` is special-cased: the rpiv walker opens one primitive per
 * question, and the bridge attaches the whole questionnaire to each request, so
 * every question shares one tabbed card instead of stacking dialogs.
 */
export function ExtensionDialogCard({
  request,
  onRespond,
}: {
  request: EngineDialogRequest;
  onRespond: (value: string | boolean | undefined) => Promise<void>;
}) {
  const t = useT();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [custom, setCustom] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  /*
   * Collapsing exists because the card sits above the composer and the answer
   * often depends on something further up the transcript — a widget the model
   * just rendered, a diff, a screenshot. At full height it takes the room the
   * person needs to look at that, and the question cannot be answered without
   * seeing it.
   *
   * Each question starts open: collapsing is a deliberate "let me go look",
   * never the state you land in and forget. Answers typed so far survive it —
   * they live in this component's state, so hiding the body loses nothing.
   */
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setValue("");
    setPicked([]);
    setCustom("");
    setBusy(false);
    setCollapsed(false);
    inputRef.current?.focus();
  }, [request.id]);

  const respond = async (next: string | boolean | undefined) => {
    if (busy) return;
    setBusy(true);
    try {
      await onRespond(next);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        void respond(undefined);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const questionnaire =
    request.kind === "select" || request.kind === "input" ? request.questionnaire : undefined;
  const current = questionnaire?.questions[questionnaire.index];
  const answers = useMemo(() => {
    const map = new Map<number, string>();
    for (const [index, answer] of (questionnaire?.answers ?? []).entries()) {
      map.set(index, answer.answer);
    }
    return map;
  }, [questionnaire?.answers]);

  const [heading, ...rest] = request.title.split("\n");
  const detail = rest.join("\n").trim();

  if (questionnaire && current) {
    const multi = current.multiSelect;
    const canSubmit =
      multi || picked.length > 0 || custom.trim().length > 0;
    const toggle = (index: number) => {
      setPicked((selected) =>
        multi
          ? selected.includes(index)
            ? selected.filter((entry) => entry !== index)
            : [...selected, index]
          : [index],
      );
    };
    const submit = () => {
      const answer = encodeAnswer(current, picked, custom);
      if (answer === undefined) return;
      void respond(answer);
    };
    const preview = picked.length === 1 ? current.options[picked[0]!]?.preview : undefined;

    return (
      <section
        className="ext-dialog ext-question"
        data-testid="extension-questionnaire"
        data-index={questionnaire.index}
        data-total={questionnaire.questions.length}
        data-collapsed={collapsed ? "true" : "false"}
      >
        <header className="ext-dialog-head">
          <span className="ext-dialog-icon">
            <MessageSquare size={14} />
          </span>
          <span className="ext-dialog-heading">
            {t("dialog.questionProgress", {
              current: questionnaire.index + 1,
              total: questionnaire.questions.length,
            })}
          </span>
          {current.header ? <span className="ext-q-header">{current.header}</span> : null}
          <span className="ext-dialog-waiting">{t("dialog.waiting")}</span>
          <CollapseButton
            collapsed={collapsed}
            onToggle={() => setCollapsed((open) => !open)}
            label={collapsed ? t("dialog.expand") : t("dialog.collapse")}
          />
        </header>

        {collapsed ? (
          <p className="ext-q-collapsed" title={current.question}>
            {current.question}
          </p>
        ) : null}

        {collapsed ? null : (
        <>
        <div className="ext-q-tabs" role="list">
          {questionnaire.questions.map((question, index) => {
            const answered = index < questionnaire.index;
            const active = index === questionnaire.index;
            const text = answers.get(index);
            return (
              <span
                key={`${question.question}-${index}`}
                role="listitem"
                className={`ext-q-tab${active ? " active" : ""}${answered ? " answered" : ""}`}
                title={text ? `${question.question}\n${text}` : question.question}
              >
                <span className="ext-q-tab-index">{answered ? <Check size={10} /> : index + 1}</span>
                <span className="ext-q-tab-label">
                  {tabLabel(question.header || question.question)}
                </span>
              </span>
            );
          })}
        </div>

        <div className="ext-q-body">
          <div className="ext-q-kind">
            {multi ? t("dialog.chooseMany") : t("dialog.chooseOne")}
          </div>
          <p className="ext-q-text">{current.question}</p>
          <div className="ext-q-options" role={multi ? "group" : "radiogroup"}>
            {current.options.map((option, index) => {
              const selected = picked.includes(index);
              return (
                <button
                  key={option.label}
                  type="button"
                  className={`ext-q-option${selected ? " selected" : ""}`}
                  role={multi ? "checkbox" : "radio"}
                  aria-checked={selected}
                  disabled={busy}
                  onClick={() => toggle(index)}
                >
                  <span className={`ext-q-mark${multi ? " multi" : ""}`}>
                    {selected ? <Check size={10} /> : null}
                  </span>
                  <span className="ext-q-option-copy">
                    <span className="ext-q-option-label">{option.label}</span>
                    {option.description ? (
                      <span className="ext-q-option-desc">{option.description}</span>
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
          {preview ? <pre className="ext-q-preview">{preview}</pre> : null}

          <input
            className="ext-dialog-input ext-q-custom"
            value={custom}
            disabled={busy}
            placeholder={t("dialog.otherAnswer")}
            onChange={(event) => setCustom(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              }
            }}
          />
        </div>

        <div className="ext-dialog-actions">
          <span className="ext-q-hint">{t("dialog.reviewHint")}</span>
          <button
            type="button"
            className="ext-dialog-btn ghost"
            disabled={busy}
            onClick={() => void respond(undefined)}
          >
            <X size={13} />
            {t("dialog.cancel")}
          </button>
          <button
            type="button"
            className="ext-dialog-btn primary"
            disabled={busy || !canSubmit}
            onClick={submit}
          >
            <Send size={13} />
            {questionnaire.index + 1 === questionnaire.questions.length
              ? t("dialog.submitAnswers")
              : t("dialog.next")}
          </button>
        </div>
        </>
        )}
      </section>
    );
  }

  return (
    <section
      className="ext-dialog"
      data-testid="extension-dialog"
      data-kind={request.kind}
      data-collapsed={collapsed ? "true" : "false"}
    >
      <header className="ext-dialog-head">
        <span className="ext-dialog-icon">
          <MessageSquare size={14} />
        </span>
        <span className="ext-dialog-heading">{heading}</span>
        <span className="ext-dialog-waiting">{t("dialog.waiting")}</span>
        <CollapseButton
          collapsed={collapsed}
          onToggle={() => setCollapsed((open) => !open)}
          label={collapsed ? t("dialog.expand") : t("dialog.collapse")}
        />
      </header>
      {collapsed ? (
        <p className="ext-q-collapsed" title={request.kind === "confirm" ? request.message : heading}>
          {request.kind === "confirm" ? request.message : detail || heading}
        </p>
      ) : null}
      {collapsed ? null : detail ? (
        <pre className="ext-dialog-detail">{detail}</pre>
      ) : null}
      {collapsed ? null : request.kind === "confirm" ? (
        <p className="ext-dialog-message">{request.message}</p>
      ) : null}

      {collapsed ? null : request.kind === "select" ? (
        <div className="ext-dialog-options">
          {request.options.map((option) => (
            <button
              key={option}
              type="button"
              className="ext-dialog-option"
              disabled={busy}
              onClick={() => void respond(option)}
            >
              <span>{option}</span>
            </button>
          ))}
        </div>
      ) : null}

      {collapsed ? null : request.kind === "confirm" ? (
        <div className="ext-dialog-actions">
          <button
            type="button"
            className="ext-dialog-btn ghost"
            disabled={busy}
            onClick={() => void respond(false)}
          >
            <X size={13} />
            {t("dialog.decline")}
          </button>
          <button
            type="button"
            className="ext-dialog-btn primary"
            disabled={busy}
            onClick={() => void respond(true)}
          >
            <Check size={13} />
            {t("dialog.confirm")}
          </button>
        </div>
      ) : (
        <form
          className="ext-dialog-form"
          onSubmit={(event) => {
            event.preventDefault();
            const text = value.trim();
            if (!text) return;
            void respond(text);
          }}
        >
          <input
            ref={inputRef}
            className="ext-dialog-input"
            value={value}
            disabled={busy}
            placeholder={
              request.kind === "input"
                ? request.placeholder || t("dialog.answerPlaceholder")
                : t("dialog.customAnswer")
            }
            onChange={(event) => setValue(event.target.value)}
          />
          <button
            type="submit"
            className="ext-dialog-btn primary"
            disabled={busy || value.trim().length === 0}
            aria-label={t("dialog.submit")}
            title={t("dialog.submit")}
          >
            <Send size={13} />
          </button>
          <button
            type="button"
            className="ext-dialog-btn ghost"
            disabled={busy}
            aria-label={t("dialog.cancel")}
            title={t("dialog.cancel")}
            onClick={() => void respond(undefined)}
          >
            <X size={13} />
          </button>
        </form>
      )}
    </section>
  );
}
