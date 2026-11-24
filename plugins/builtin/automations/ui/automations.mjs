import { PAGE_CSS, pageHeader } from "../../shared/page.mjs";
import { EN, ZH_CN } from "./locales.mjs";

const ICONS = {
  clock:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="10" cy="10" r="7"/><path d="M10 6v4.2l2.6 1.6"/></svg>',
  play:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M7 5.4v9.2l7-4.6z"/></svg>',
  trash:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 6h12M8 6V4.5h4V6M6 6l.8 9.2h6.4L14 6"/></svg>',
  plus:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 4v12M4 10h12"/></svg>',
  caret:
    '<svg viewBox="0 0 20 20" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m7.5 4.5 5 5.5-5 5.5"/></svg>',
};

const STYLE = `${PAGE_CSS}
[data-pw-ui="automations"] { display:flex; flex-direction:column; height:100%; min-height:0; }
[data-pw-ui="automations"] [hidden] { display:none !important; }
[data-pw-ui="automations"] .au-scroll { flex:1; min-height:0; overflow:auto; padding:18px 26px 24px; }
[data-pw-ui="automations"] .au-form { display:flex; flex-direction:column; gap:8px; border:1px solid var(--color-border); border-radius:9px;
  background:var(--color-code-bg); padding:12px; margin-bottom:18px; }
[data-pw-ui="automations"] .au-grid { display:grid; grid-template-columns:minmax(0,1.2fr) minmax(0,1fr); gap:8px; }
[data-pw-ui="automations"] .au-field { display:flex; flex-direction:column; gap:4px; min-width:0; }
[data-pw-ui="automations"] .au-label { font:600 10.5px var(--font-ui); letter-spacing:.09em; text-transform:uppercase; color:var(--color-text-dim); }
[data-pw-ui="automations"] input, [data-pw-ui="automations"] textarea, [data-pw-ui="automations"] select {
  width:100%; box-sizing:border-box; border:1px solid var(--color-border); border-radius:6px; background:var(--color-panel);
  color:var(--color-text); font:11.5px var(--font-ui); padding:6px 9px; outline:none; }
[data-pw-ui="automations"] textarea { min-height:62px; resize:vertical; line-height:1.55; }
[data-pw-ui="automations"] input:focus, [data-pw-ui="automations"] textarea:focus, [data-pw-ui="automations"] select:focus { border-color:var(--color-accent); }
[data-pw-ui="automations"] .au-form-foot { display:flex; align-items:center; justify-content:space-between; gap:10px; }
[data-pw-ui="automations"] .au-hint { font-size:10.5px; color:var(--color-text-dim); min-width:0; }
[data-pw-ui="automations"] .au-hint[data-tone="error"] { color:var(--color-danger); }
[data-pw-ui="automations"] .au-btn { display:inline-flex; align-items:center; gap:5px; border:1px solid var(--color-border-strong);
  background:var(--color-panel-raised); color:var(--color-text); font:600 11px var(--font-ui); padding:5px 10px;
  border-radius:6px; cursor:pointer; white-space:nowrap; }
[data-pw-ui="automations"] .au-btn:hover:not(:disabled) { border-color:var(--color-accent); color:var(--color-accent); }
[data-pw-ui="automations"] .au-btn:disabled { opacity:.5; cursor:default; }
[data-pw-ui="automations"] .au-btn.primary { background:color-mix(in srgb, var(--color-accent) 18%, var(--color-panel-raised)); border-color:var(--color-accent); color:var(--color-accent); }
[data-pw-ui="automations"] .au-btn.quiet { border-color:transparent; background:transparent; color:var(--color-text-muted); padding:4px 7px; }
[data-pw-ui="automations"] .au-btn.quiet:hover:not(:disabled) { background:var(--color-selection); color:var(--color-text); }
[data-pw-ui="automations"] .au-btn.danger.confirm { color:var(--color-danger); border-color:color-mix(in srgb, var(--color-danger) 55%, transparent); }
[data-pw-ui="automations"] .au-list { display:flex; flex-direction:column; gap:6px; list-style:none; margin:0; padding:0; }
[data-pw-ui="automations"] .au-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:10px; align-items:start;
  border:1px solid var(--color-border); border-radius:8px; background:var(--color-code-bg); padding:10px 12px; }
[data-pw-ui="automations"] .au-row.off { opacity:.62; }
[data-pw-ui="automations"] .au-titleline { display:flex; align-items:center; gap:7px; min-width:0; }
[data-pw-ui="automations"] .au-dot { width:6px; height:6px; border-radius:50%; flex:none; background:var(--color-text-dim); }
[data-pw-ui="automations"] .au-dot.ok { background:var(--color-success); }
[data-pw-ui="automations"] .au-dot.error { background:var(--color-danger); }
[data-pw-ui="automations"] .au-dot.running { background:var(--color-accent); animation:au-pulse 1.3s ease-in-out infinite; }
[data-pw-ui="automations"] .au-name { font:600 12px var(--font-ui); color:var(--color-text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="automations"] .au-chip { flex:none; display:inline-flex; align-items:center; gap:4px; font:10.5px var(--font-mono);
  color:var(--color-text-muted); border:1px solid var(--color-border); border-radius:4px; padding:1px 5px; }
[data-pw-ui="automations"] .au-meta { margin-top:4px; font:10px var(--font-mono); color:var(--color-text-dim);
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
[data-pw-ui="automations"] .au-prompt { margin-top:5px; font-size:11px; line-height:1.55; color:var(--color-text-muted);
  display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
[data-pw-ui="automations"] .au-result { margin-top:7px; border-top:1px solid var(--color-border); padding-top:7px; }
[data-pw-ui="automations"] .au-result-toggle { display:inline-flex; align-items:center; gap:5px; border:0; background:transparent;
  color:var(--color-text-dim); font:10.5px var(--font-ui); padding:0; cursor:pointer; }
[data-pw-ui="automations"] .au-result-toggle svg { transition:transform .15s ease; }
[data-pw-ui="automations"] .au-result.open .au-result-toggle svg { transform:rotate(90deg); }
[data-pw-ui="automations"] .au-result-body { margin-top:6px; padding:7px 9px; border-left:2px solid var(--color-border-strong);
  font:10.5px/1.6 var(--font-mono); color:var(--color-text); white-space:pre-wrap; max-height:180px; overflow:auto; }
[data-pw-ui="automations"] .au-actions { display:flex; align-items:center; gap:4px; }
[data-pw-ui="automations"] .au-switch { width:30px; height:17px; border-radius:999px; border:1px solid var(--color-border-strong);
  background:var(--color-panel); position:relative; cursor:pointer; padding:0; flex:none; }
[data-pw-ui="automations"] .au-switch span { position:absolute; top:2px; left:2px; width:11px; height:11px; border-radius:50%;
  background:var(--color-text-dim); transition:transform .14s ease, background .14s ease; }
[data-pw-ui="automations"] .au-switch[aria-checked="true"] { background:color-mix(in srgb, var(--color-accent) 30%, var(--color-panel)); border-color:var(--color-accent); }
[data-pw-ui="automations"] .au-switch[aria-checked="true"] span { transform:translateX(13px); background:var(--color-accent); }
[data-pw-ui="automations"] .au-empty { border:1px dashed var(--color-border); border-radius:8px; padding:22px 16px; text-align:center;
  color:var(--color-text-dim); font-size:11.5px; line-height:1.6; }
@keyframes au-pulse { 50% { opacity:.3; } }
`;

const pad = (value) => String(value).padStart(2, "0");

function describeSchedule(schedule, t) {
  if (schedule.kind === "minutes") {
    return schedule.every % 60 === 0
      ? t("automations.everyHours", { count: schedule.every / 60 })
      : t("automations.everyMinutesShort", { count: schedule.every });
  }
  return t(
    schedule.kind === "weekdays" ? "automations.scheduleWeekdays" : "automations.scheduleDaily",
    { time: schedule.time },
  );
}

function relativeTime(at, t) {
  const delta = at - Date.now();
  if (delta <= 0) return t("automations.dueNow");
  const minutes = Math.round(delta / 60_000);
  if (minutes < 60) return t("automations.inMinutes", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 48) return t("automations.inHours", { count: hours });
  return t("automations.inDays", { count: Math.round(hours / 24) });
}

function stamp(at) {
  const date = new Date(at);
  return `${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function mount(root, api) {
  root.dataset.pwUi = "automations";
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  root.innerHTML = `
    <style>${STYLE}</style>
    ${pageHeader({
      title: t("automations.title"),
      subtitle: t("automations.subtitle"),
      closeLabel: t("automations.close"),
    })}
    <div class="au-scroll">
      <form class="au-form" data-role="form">
        <div class="au-grid">
          <label class="au-field">
            <span class="au-label">${t("automations.name")}</span>
            <input data-role="name" maxlength="80" placeholder="${t("automations.namePlaceholder")}" autocomplete="off" />
          </label>
          <label class="au-field">
            <span class="au-label">${t("automations.schedule")}</span>
            <select data-role="kind">
              <option value="minutes">${t("automations.everyNMinutes")}</option>
              <option value="daily">${t("automations.daily")}</option>
              <option value="weekdays">${t("automations.weekdays")}</option>
            </select>
          </label>
        </div>
        <div class="au-grid">
          <label class="au-field" data-role="interval-field">
            <span class="au-label">${t("automations.interval")}</span>
            <input data-role="interval" type="number" min="1" max="1440" value="60" />
          </label>
          <label class="au-field" data-role="time-field" hidden>
            <span class="au-label">${t("automations.time")}</span>
            <input data-role="time" type="time" value="09:00" />
          </label>
          <div></div>
        </div>
        <label class="au-field">
          <span class="au-label">${t("automations.prompt")}</span>
          <textarea data-role="prompt" placeholder="${t("automations.promptPlaceholder")}"></textarea>
        </label>
        <div class="au-form-foot">
          <span class="au-hint" data-role="hint">${t("automations.hint")}</span>
          <button class="au-btn primary" type="submit" data-role="submit">${ICONS.plus} ${t("automations.add")}</button>
        </div>
      </form>
      <ul class="au-list" data-role="list"></ul>
      <div class="au-empty" data-role="empty" hidden>${t("automations.empty")}</div>
    </div>
  `;

  const form = root.querySelector('[data-role="form"]');
  const nameInput = root.querySelector('[data-role="name"]');
  const promptInput = root.querySelector('[data-role="prompt"]');
  const kindSelect = root.querySelector('[data-role="kind"]');
  const intervalInput = root.querySelector('[data-role="interval"]');
  const timeInput = root.querySelector('[data-role="time"]');
  const intervalField = root.querySelector('[data-role="interval-field"]');
  const timeField = root.querySelector('[data-role="time-field"]');
  const hint = root.querySelector('[data-role="hint"]');
  const submit = root.querySelector('[data-role="submit"]');
  const list = root.querySelector('[data-role="list"]');
  const empty = root.querySelector('[data-role="empty"]');

  let items = [];
  let disposed = false;
  const openResults = new Set();
  const confirming = new Set();

  const syncKind = () => {
    const timed = kindSelect.value !== "minutes";
    intervalField.hidden = timed;
    timeField.hidden = !timed;
  };
  kindSelect.addEventListener("change", syncKind);
  syncKind();

  const report = (error) => {
    api.ui.toast(error instanceof Error ? error.message : String(error), "error");
  };

  const readSchedule = () => {
    if (kindSelect.value === "minutes") {
      return { kind: "minutes", every: Number(intervalInput.value) };
    }
    return { kind: kindSelect.value, time: timeInput.value || "09:00" };
  };

  const render = () => {
    if (disposed) return;
    list.replaceChildren();
    empty.hidden = items.length > 0;
    for (const automation of items) {
      const row = document.createElement("li");
      row.className = `au-row${automation.enabled ? "" : " off"}`;
      row.dataset.id = automation.id;
      row.dataset.testid = "automation-row";

      const main = document.createElement("div");
      const titleline = document.createElement("div");
      titleline.className = "au-titleline";
      const dot = document.createElement("span");
      dot.className = `au-dot ${automation.enabled ? automation.lastStatus ?? "" : ""}`.trim();
      const name = document.createElement("span");
      name.className = "au-name";
      name.textContent = automation.name;
      const chip = document.createElement("span");
      chip.className = "au-chip";
      chip.innerHTML = ICONS.clock;
      chip.append(describeSchedule(automation.schedule, t));
      titleline.append(dot, name, chip);

      const meta = document.createElement("div");
      meta.className = "au-meta";
      const parts = [
        t(automation.runs === 1 ? "automations.runs.one" : "automations.runs.other", {
          count: automation.runs,
        }),
      ];
      if (automation.enabled && automation.nextRunAt) {
        parts.push(t("automations.next", { when: relativeTime(automation.nextRunAt, t) }));
      } else if (!automation.enabled) {
        parts.push(t("automations.paused"));
      }
      if (automation.lastRunAt) {
        parts.push(t("automations.last", { when: stamp(automation.lastRunAt) }));
      }
      if (automation.lastStatus === "error") parts.push(t("automations.failed"));
      if (automation.lastStatus === "running") parts.push(t("automations.running"));
      meta.textContent = parts.join("  ·  ");

      const prompt = document.createElement("div");
      prompt.className = "au-prompt";
      prompt.textContent = automation.prompt;
      main.append(titleline, meta, prompt);

      if (automation.lastText) {
        const result = document.createElement("div");
        result.className = `au-result${openResults.has(automation.id) ? " open" : ""}`;
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "au-result-toggle";
        toggle.innerHTML = ICONS.caret;
        toggle.append(
          automation.lastStatus === "error"
            ? t("automations.lastError")
            : t("automations.lastResult"),
        );
        toggle.setAttribute("aria-expanded", String(openResults.has(automation.id)));
        toggle.addEventListener("click", () => {
          if (openResults.has(automation.id)) openResults.delete(automation.id);
          else openResults.add(automation.id);
          render();
        });
        result.append(toggle);
        if (openResults.has(automation.id)) {
          const body = document.createElement("div");
          body.className = "au-result-body";
          body.textContent = automation.lastText;
          result.append(body);
        }
        main.append(result);
      }

      const actions = document.createElement("div");
      actions.className = "au-actions";

      const run = document.createElement("button");
      run.type = "button";
      run.className = "au-btn quiet";
      run.innerHTML = ICONS.play;
      run.append(t("automations.runNow"));
      run.title = t("automations.runTitle");
      run.disabled = automation.lastStatus === "running";
      run.addEventListener("click", async () => {
        run.disabled = true;
        try {
          items = await api.services.automations.runNow(automation.id);
          openResults.add(automation.id);
          render();
        } catch (error) {
          report(error);
          run.disabled = false;
        }
      });

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = `au-btn quiet danger${confirming.has(automation.id) ? " confirm" : ""}`;
      remove.innerHTML = ICONS.trash;
      remove.title = t("automations.deleteTitle");
      remove.setAttribute("aria-label", t("automations.deleteAria"));
      remove.addEventListener("click", async () => {
        if (!confirming.has(automation.id)) {
          confirming.add(automation.id);
          remove.classList.add("confirm");
          remove.title = t("automations.deleteConfirm");
          setTimeout(() => {
            confirming.delete(automation.id);
            if (!disposed) render();
          }, 3000);
          return;
        }
        confirming.delete(automation.id);
        try {
          items = await api.services.automations.remove(automation.id);
          render();
        } catch (error) {
          report(error);
        }
      });

      const toggleSwitch = document.createElement("button");
      toggleSwitch.type = "button";
      toggleSwitch.className = "au-switch";
      toggleSwitch.setAttribute("role", "switch");
      toggleSwitch.setAttribute("aria-checked", String(automation.enabled));
      toggleSwitch.setAttribute(
        "aria-label",
        automation.enabled ? t("automations.pause") : t("automations.resume"),
      );
      toggleSwitch.title = automation.enabled
        ? t("automations.pause")
        : t("automations.resume");
      toggleSwitch.append(document.createElement("span"));
      toggleSwitch.addEventListener("click", async () => {
        try {
          items = await api.services.automations.update(automation.id, {
            enabled: !automation.enabled,
          });
          render();
        } catch (error) {
          report(error);
        }
      });

      actions.append(run, remove, toggleSwitch);
      row.append(main, actions);
      list.append(row);
    }
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    // Validate before calling out. The rules live in the main process and a
    // rejection arrives wrapped in Electron's handler prefix — the user saw
    // "Error occurred in handler for 'workbench:automations:create': Error:
    // Give the automation a name." for the ordinary act of submitting an empty
    // form. Catching it here keeps the message about the form.
    const missing = !nameInput.value.trim()
      ? "automations.needName"
      : !promptInput.value.trim()
        ? "automations.needPrompt"
        : undefined;
    if (missing) {
      hint.textContent = t(missing);
      hint.dataset.tone = "error";
      (missing === "automations.needName" ? nameInput : promptInput).focus();
      return;
    }
    hint.dataset.tone = "";
    submit.disabled = true;
    hint.textContent = t("automations.saving");
    try {
      items = await api.services.automations.create({
        name: nameInput.value,
        prompt: promptInput.value,
        schedule: readSchedule(),
      });
      nameInput.value = "";
      promptInput.value = "";
      hint.textContent = t("automations.saved");
      render();
    } catch (error) {
      hint.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      submit.disabled = false;
    }
  });

  root.querySelector('[data-action="close"]').addEventListener("click", () => api.ui.closeOverlay());

  const off = api.events.on("automations", (payload) => {
    if (!Array.isArray(payload)) return;
    // IPC events and invoke replies can cross; keep the higher run count so a
    // late "running" snapshot never rolls a finished result back.
    items = payload.map((incoming) => {
      const current = items.find((item) => item.id === incoming.id);
      return current && current.runs > incoming.runs ? current : incoming;
    });
    render();
  });

  const offLocale = api.i18n.onChange(() => {
    const title = root.querySelector(".pw-page-title");
    if (title) title.textContent = t("automations.title");
    const sub = root.querySelector(".pw-page-sub");
    if (sub) sub.textContent = t("automations.subtitle");
    const close = root.querySelector('[data-action="close"]');
    if (close) {
      close.title = t("automations.close");
      close.setAttribute("aria-label", t("automations.close"));
    }
    render();
  });

  api.services.automations
    .list()
    .then((listValue) => {
      items = listValue;
      render();
    })
    .catch(report);

  return () => {
    disposed = true;
    off();
    offLocale();
    root.replaceChildren();
  };
}
