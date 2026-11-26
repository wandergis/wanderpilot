import { iconSvg } from "@wanderpilot/plugin-api/icons";
import {
  Check,
  ChevronRight,
  Circle,
  List,
  Timer,
  X,
} from "lucide";
import { EN, ZH_CN } from "./locales.mjs";

const ICONS = {
  caret: iconSvg(ChevronRight, { size: 12 }),
  list: iconSvg(List, { size: 13 }),
  check: iconSvg(Check, { size: 13 }),
  dot: iconSvg(Circle, { size: 13 }),
  pulse: iconSvg(Timer, { size: 13 }),
  close: iconSvg(X, { size: 13 }),
};


const STYLE = `
.plan-card { margin:0; border:0; border-radius:6px; background:transparent; }
.plan-head { display:flex; align-items:center; gap:7px; width:100%; padding:4px 7px; border:0; border-radius:6px;
  background:transparent; color:var(--color-text-muted); font:11.5px var(--font-ui); text-align:left; cursor:pointer; }
.plan-head:hover { background:var(--color-selection); color:var(--color-text); }
.plan-caret { flex:none; display:flex; color:var(--color-text-dim); transition:transform .15s ease; }
.plan-card.open .plan-caret { transform:rotate(90deg); }
.plan-icon { flex:none; display:flex; color:var(--color-text-dim); }
.plan-title { flex:none; font-weight:600; white-space:nowrap; }
.plan-summary { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--color-text); }
.plan-progress { flex:none; font:10.5px var(--font-mono); color:var(--color-text-dim); }
.plan-note { padding:2px 8px 4px 27px; font:11.5px/1.55 var(--font-ui); color:var(--color-text-muted); }
.plan-steps { display:flex; flex-direction:column; gap:1px; padding:2px 0 4px; }
.plan-step { display:flex; align-items:flex-start; gap:7px; padding:3px 8px 3px 27px; border-radius:5px; font:12px/1.5 var(--font-ui); color:var(--color-text); }
.plan-step svg { flex:none; margin-top:2px; }
.plan-step.completed { color:var(--color-text-muted); }
.plan-step.completed .plan-step-text { text-decoration:line-through; text-decoration-color:var(--color-text-dim); }
.plan-step.completed svg { color:var(--color-success); }
.plan-step.in_progress svg { color:var(--color-accent); }
.plan-step.canceled { color:var(--color-text-dim); }
.plan-step.canceled svg { color:var(--color-text-dim); }
.plan-step.pending svg { color:var(--color-text-dim); }
`;

function icon(status) {
  if (status === "completed") return ICONS.check;
  if (status === "in_progress") return ICONS.pulse;
  if (status === "canceled") return ICONS.close;
  return ICONS.dot;
}

const STATUSES = new Set(["pending", "in_progress", "completed", "canceled"]);

/** The todo package uses "deleted" for tombstones; the card only needs four states. */
function normalizeStatus(value) {
  const status = value === "cancelled" ? "canceled" : value;
  return STATUSES.has(status) ? status : "pending";
}

/** Pi may drop tool-result details on rebuilt transcripts; arguments are the fallback. */
function planFromArgs(args) {
  const entries = Array.isArray(args?.plan) ? args.plan : [];
  const steps = entries
    .slice(0, 20)
    .map((entry) => ({
      step: String(entry?.step ?? entry?.title ?? "").trim(),
      status: normalizeStatus(entry?.status),
    }))
    .filter((entry) => entry.step.length > 0);
  return {
    steps,
    explanation: typeof args?.explanation === "string" ? args.explanation : undefined,
  };
}

/**
 * The plan card is the single renderer for the bundled `todo` tool. Every todo
 * response carries the full task list under `details.tasks`, so one card can
 * show progress even after the run collapsed older calls.
 */
function planFromItem(item) {
  const tasks = Array.isArray(item?.details?.tasks)
    ? item.details.tasks
    : Array.isArray(item?.args?.tasks)
      ? item.args.tasks
      : undefined;
  if (tasks) {
    const steps = tasks
      .filter((task) => task?.status !== "deleted")
      .slice(0, 20)
      .map((task) => ({
        step: String(
          task?.status === "in_progress" && task?.activeForm
            ? task.activeForm
            : task?.subject ?? task?.step ?? "",
        ).trim(),
        status: normalizeStatus(task?.status),
      }))
      .filter((step) => step.step.length > 0);
    return { steps };
  }
  return item?.details?.workbenchPlan ?? planFromArgs(item?.args);
}

export function mount(root, { item, api }) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });

  const render = () => {
    const plan = planFromItem(item);
    const steps = Array.isArray(plan?.steps) ? plan.steps : [];
    root.replaceChildren();

    const style = document.createElement("style");
    style.textContent = STYLE;
    root.append(style);

    const done = steps.filter((step) => step.status === "completed").length;
    const card = document.createElement("section");
    card.className = "plan-card";
    card.dataset.testid = "plan-card";

    const active = steps.find((step) => step.status === "in_progress")
      ?? steps.find((step) => step.status === "pending")
      ?? steps[steps.length - 1];
    const head = document.createElement("button");
    head.type = "button";
    head.className = "plan-head";
    head.setAttribute("aria-expanded", "false");
    head.innerHTML = `<span class="plan-caret">${ICONS.caret}</span><span class="plan-icon">${ICONS.list}</span><span class="plan-title">${t("plan.title")}</span><span class="plan-summary"></span><span class="plan-progress">${done}/${steps.length}</span>`;
    head.querySelector(".plan-summary").textContent = active?.step ?? t("plan.noSteps");
    card.append(head);

    if (steps.length === 0) {
      root.append(card);
      return;
    }

    const details = document.createElement("div");
    details.className = "plan-details";
    details.hidden = true;
    if (plan.explanation) {
      const note = document.createElement("div");
      note.className = "plan-note";
      note.textContent = plan.explanation;
      details.append(note);
    }
    const list = document.createElement("div");
    list.className = "plan-steps";
    for (const step of steps) {
      const row = document.createElement("div");
      row.className = `plan-step ${step.status}`;
      row.dataset.status = step.status;
      row.innerHTML = `${icon(step.status)}<span class="plan-step-text"></span>`;
      row.querySelector(".plan-step-text").textContent = step.step;
      list.append(row);
    }
    details.append(list);
    head.addEventListener("click", () => {
      const open = !card.classList.contains("open");
      card.classList.toggle("open", open);
      head.setAttribute("aria-expanded", String(open));
      details.hidden = !open;
    });
    card.append(details);
    root.append(card);
  };

  render();
  const offLocale = api.i18n.onChange(render);
  return () => {
    offLocale();
    root.replaceChildren();
  };
}
