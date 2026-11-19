import { useEffect, useRef, useState } from "react";
import { CornerDownLeft, X } from "lucide-react";
import type { UiPromptRequest } from "../../shared/ipc";
import { useT } from "../i18n";

/**
 * Host-owned dialog for plugin UI primitives (`ui.pick` / `ui.input`).
 * It renders above the whole shell because a command plugin may block while no
 * chat surface is visible.
 */
export function PluginPromptCard({
  request,
  onResolve,
}: {
  request: UiPromptRequest;
  onResolve: (value: string | undefined) => void;
}) {
  const t = useT();
  const [value, setValue] = useState(request.value ?? "");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setValue(request.value ?? "");
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [request.id, request.value]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onResolve(undefined);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onResolve]);

  const title =
    request.title ??
    (request.kind === "pick" ? t("dialog.pickTitle") : t("dialog.inputTitle"));

  return (
    <div
      className="host-prompt-backdrop"
      data-testid="plugin-prompt"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onResolve(undefined);
      }}
    >
      <section className="host-prompt" role="dialog" aria-label={title}>
        <header className="ext-dialog-head">
          <span className="ext-dialog-heading">{title}</span>
          <span className="ext-dialog-waiting">{t("dialog.waiting")}</span>
        </header>
        {request.message ? <p className="ext-dialog-message">{request.message}</p> : null}

        {request.kind === "pick" ? (
          <div className="host-prompt-options">
            {(request.items ?? []).map((item) => (
              <button
                key={item.id}
                type="button"
                className="ext-dialog-option host-prompt-option"
                onClick={() => onResolve(item.id)}
              >
                <span className="host-prompt-option-label">{item.label}</span>
                {item.description ? (
                  <span className="host-prompt-option-desc">{item.description}</span>
                ) : null}
                {item.detail ? (
                  <span className="host-prompt-option-detail">{item.detail}</span>
                ) : null}
              </button>
            ))}
            <div className="ext-dialog-actions">
              <button
                type="button"
                className="ext-dialog-btn ghost"
                onClick={() => onResolve(undefined)}
              >
                <X size={13} />
                {t("dialog.cancel")}
              </button>
            </div>
          </div>
        ) : (
          <form
            className="ext-dialog-form"
            onSubmit={(event) => {
              event.preventDefault();
              onResolve(value);
            }}
          >
            <input
              ref={inputRef}
              className="ext-dialog-input"
              type={request.password ? "password" : "text"}
              value={value}
              placeholder={request.placeholder}
              onChange={(event) => setValue(event.target.value)}
            />
            <button
              type="submit"
              className="ext-dialog-btn primary"
              title={t("dialog.submit")}
              aria-label={t("dialog.submit")}
            >
              <CornerDownLeft size={13} />
            </button>
            <button
              type="button"
              className="ext-dialog-btn ghost"
              title={t("dialog.cancel")}
              aria-label={t("dialog.cancel")}
              onClick={() => onResolve(undefined)}
            >
              <X size={13} />
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
