import { iconSvg } from "@wanderpilot/plugin-api/icons";
import { ArrowRight } from "lucide";
import { PAGE_CSS, pageHeader } from "../../shared/page.mjs";
import { EN, ZH_CN } from "./locales.mjs";
import { MIGRATION_SOURCES, buildMigrationPrompt } from "./prompt.mjs";

const STYLE = `
[data-pw-ui="onboarding"] .ob-card { max-width: 560px; margin: 0 auto; }
[data-pw-ui="onboarding"] .pw-page-head { padding: 2px 4px 10px; gap: 12px; }
[data-pw-ui="onboarding"] .pw-page-title { font-size: 17px; }
[data-pw-ui="onboarding"] .pw-page-sub { margin-top: 4px; max-width: 62ch; font-size: 11.5px; line-height: 1.5; }
[data-pw-ui="onboarding"] .pw-icon-btn { width: 24px; height: 24px; }
[data-pw-ui="onboarding"] .pw-icon-btn svg { width: 14px; height: 14px; }
[data-pw-ui="onboarding"] .ob-steps { display:flex; flex-direction:column; gap:10px; margin:14px 0 16px; }
[data-pw-ui="onboarding"] .ob-step { display:flex; gap:10px; align-items:flex-start; }
[data-pw-ui="onboarding"] .ob-num { display:grid; place-items:center; flex:none; width:20px; height:20px; border-radius:50%; border:1px solid var(--color-border-strong); color:var(--color-text-muted); font:600 10px var(--font-mono); }
[data-pw-ui="onboarding"] .ob-copy { min-width:0; }
[data-pw-ui="onboarding"] .ob-title { font:600 12px var(--font-ui); color:var(--color-text); }
[data-pw-ui="onboarding"] .ob-hint { margin-top:1px; font:11px/1.45 var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="onboarding"] .ob-actions { display:flex; align-items:center; gap:7px; }
[data-pw-ui="onboarding"] .ob-primary { display:inline-flex; align-items:center; gap:6px; height:28px; padding:0 12px; border:1px solid var(--color-accent); border-radius:6px; background:var(--color-accent); color:var(--color-accent-contrast); font:600 11px var(--font-ui); cursor:pointer; }
[data-pw-ui="onboarding"] .ob-primary:hover { filter:brightness(1.06); }
[data-pw-ui="onboarding"] .ob-ghost { height:28px; padding:0 11px; border:1px solid var(--color-border-strong); border-radius:6px; background:transparent; color:var(--color-text-muted); font:600 11px var(--font-ui); cursor:pointer; }
[data-pw-ui="onboarding"] .ob-ghost:hover { border-color:var(--color-accent); color:var(--color-text); }
/* The footnote is prose, not a button. It used to share a row with three actions
   and margin-left:auto, which squeezed it to 230px and set it in mono - so it
   wrapped into a narrow column beside the buttons and read as one more control.
   The agent path stays reachable but stops competing with the thing the reader
   came here to do. */
[data-pw-ui="onboarding"] .ob-foot { margin:2px 0 0; font:10.5px/1.55 var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="onboarding"] .ob-link { padding:0; border:none; background:none; font:inherit; color:var(--color-text-muted); text-decoration:underline; text-underline-offset:2px; cursor:pointer; }
[data-pw-ui="onboarding"] .ob-link:hover { color:var(--color-text); }
[data-pw-ui="onboarding"] .ob-agent[hidden] { display:none; }
[data-pw-ui="onboarding"] .ob-agent { margin-top:14px; padding:12px 13px; border:1px solid var(--color-border-strong); border-radius:8px; background:var(--color-panel-raised); }
[data-pw-ui="onboarding"] .ob-agent-title { font:600 12px var(--font-ui); color:var(--color-text); }
[data-pw-ui="onboarding"] .ob-agent-lead { margin-top:3px; font:11px/1.5 var(--font-ui); color:var(--color-text-muted); }
[data-pw-ui="onboarding"] .ob-agent-lede { margin-top:9px; font:10.5px/1.4 var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="onboarding"] .ob-sources { display:flex; flex-wrap:wrap; gap:5px; margin-top:6px; }
[data-pw-ui="onboarding"] .ob-source[aria-pressed="true"] { border-color:var(--color-accent); background:color-mix(in srgb, var(--color-accent) 10%, transparent); color:var(--color-text); }
[data-pw-ui="onboarding"] .ob-agent-actions { display:flex; align-items:center; gap:7px; margin-top:10px; }
[data-pw-ui="onboarding"] .ob-agent-note { margin-top:8px; font:10.5px/1.5 var(--font-ui); color:var(--color-text-dim); }
[data-pw-ui="onboarding"] .ob-agent-note[data-tone="ok"] { color:var(--color-success); }
`;

const ICON =
  iconSvg(ArrowRight, { size: 12 });

export function mount(root, api) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const locale = api.i18n.locale ?? "en";
  const auto = root.closest(".overlay-panel")?.dataset.overlaySection === "auto";
  root.dataset.pwUi = "onboarding";
  root.innerHTML = `
    <style>${STYLE}</style>
    ${PAGE_CSS ? `<style>${PAGE_CSS}</style>` : ""}
    <section class="ob-card">
      ${pageHeader({
        title: t("onboarding.title"),
        subtitle: t("onboarding.lead"),
        closeLabel: t("onboarding.later"),
      })}
      <div class="ob-steps">
        <div class="ob-step"><span class="ob-num">1</span><div class="ob-copy"><div class="ob-title">${t("onboarding.step1")}</div><div class="ob-hint">${t("onboarding.step1Hint")}</div></div></div>
        <div class="ob-step"><span class="ob-num">2</span><div class="ob-copy"><div class="ob-title">${t("onboarding.step2")}</div><div class="ob-hint">${t("onboarding.step2Hint")}</div></div></div>
        <div class="ob-step"><span class="ob-num">3</span><div class="ob-copy"><div class="ob-title">${t("onboarding.step3")}</div><div class="ob-hint">${t("onboarding.step3Hint")}</div></div></div>
      </div>
      <div class="ob-actions">
        <button class="ob-primary" type="button" data-action="add">${t("onboarding.add")}${ICON}</button>
        <button class="ob-ghost" type="button" data-action="later">${t("onboarding.later")}</button>
      </div>
      <p class="ob-foot">
        ${t("onboarding.footnote")}
        <button class="ob-link" type="button" data-action="agent">${t("onboarding.copyPrompt")}</button>
      </p>
      <div class="ob-agent" data-role="agent" hidden>
        <div class="ob-agent-title">${t("onboarding.agentTitle")}</div>
        <div class="ob-agent-lead">${t("onboarding.agentLead")}</div>
        <div class="ob-agent-lede">${t("onboarding.agentPick")}</div>
        <div class="ob-sources" data-role="sources">
          ${MIGRATION_SOURCES.map(
            (source) =>
              `<button class="ob-ghost ob-source" type="button" data-source="${source.id}" aria-pressed="false">${
                locale === "zh-CN" ? source.zh : source.en
              }</button>`,
          ).join("")}
        </div>
        <div class="ob-agent-actions">
          <button class="ob-primary" type="button" data-action="copy">${t("onboarding.agentCopy")}</button>
          <button class="ob-ghost" type="button" data-action="agent-back">${t("onboarding.agentCancel")}</button>
        </div>
        <div class="ob-agent-note">${t("onboarding.agentThen")}</div>
      </div>
    </section>
  `;

  // Persisting the flag must not gate navigation: awaiting the store write
  // would close the providers page right after we opened it.
  const markDismissed = () => void api.store.set({ dismissed: true }).catch(() => {});
  const dismiss = () => {
    markDismissed();
    api.ui.closeOverlay();
  };

  root.querySelector('[data-action="add"]').addEventListener("click", () => {
    markDismissed();
    api.ui.showOverlay("settings", "models:new");
  });
  root.querySelector('[data-action="later"]').addEventListener("click", dismiss);

  // The agent route: show the picker, then copy a prompt tailored to the source
  // the person names. Copying before they pick would produce a prompt that asks
  // the receiving agent to guess.
  const agentPanel = root.querySelector('[data-role="agent"]');
  const copyButton = root.querySelector('[data-action="copy"]');
  const note = root.querySelector(".ob-agent-note");
  let picked = "";
  const setPicked = (id) => {
    picked = id;
    for (const button of root.querySelectorAll("[data-source]")) {
      button.setAttribute("aria-pressed", String(button.dataset.source === id));
    }
    copyButton.textContent = picked ? t("onboarding.agentCopy") : t("onboarding.agentPick");
    copyButton.disabled = !picked;
  };
  setPicked("");

  root.querySelector('[data-action="agent"]').addEventListener("click", () => {
    agentPanel.hidden = false;
    root.querySelector('[data-action="agent"]').hidden = true;
  });
  root.querySelector('[data-action="agent-back"]').addEventListener("click", () => {
    agentPanel.hidden = true;
    root.querySelector('[data-action="agent"]').hidden = false;
  });
  for (const button of root.querySelectorAll("[data-source]")) {
    button.addEventListener("click", () => setPicked(button.dataset.source));
  }
  copyButton.addEventListener("click", async () => {
    if (!picked) return;
    const text = buildMigrationPrompt(picked, {
      lang: locale === "zh-CN" ? "zh-CN" : "en",
    });
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      api.ui.toast(t("onboarding.agentCopied"), "error");
      return;
    }
    note.textContent = t("onboarding.agentCopied");
    note.dataset.tone = "ok";
    setTimeout(() => {
      note.textContent = t("onboarding.agentThen");
      delete note.dataset.tone;
    }, 2600);
  });
  root.querySelector('[data-action="close"]')?.addEventListener("click", dismiss);

  if (!auto) return;
  void api.services.agent
    .providers()
    .then((providers) => {
      if (
        providers.some(
          (provider) => provider.id !== "workbench" && provider.models > 0,
        )
      ) {
        dismiss();
      }
    })
    .catch(() => api.ui.closeOverlay());
}
