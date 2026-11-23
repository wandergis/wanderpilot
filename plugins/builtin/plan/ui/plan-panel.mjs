import { EN, ZH_CN } from "./locales.mjs";

const ICONS = {
  check:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m4.5 10.5 3.5 3.5 7.5-8"/></svg>',
  dot: '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="10" cy="10" r="4.2"/></svg>',
  pulse:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="10" cy="10" r="5.5"/><path d="M10 7v3.4l2 1.6"/></svg>',
  close:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/></svg>',
};

const STYLE = `
.pp { display:flex; flex-direction:column; padding:4px 0 2px; }
.pp-head { display:flex; align-items:baseline; gap:8px; padding:8px 0 8px; }
.pp-title { font:600 11.5px var(--font-ui); color:var(--color-text-muted); }
.pp-updated { margin-left:auto; font:10px var(--font-mono); color:var(--color-text-dim); }
.pp-progress { font:10.5px var(--font-mono); color:var(--color-text-dim); }
.pp-bar { height:2px; margin:0 0 10px; border-radius:2px; background:var(--color-border); overflow:hidden; }
.pp-bar span { display:block; height:100%; background:var(--color-accent); transition:width .18s ease; }
.pp-note { padding:0 0 8px; font:11.5px/1.6 var(--font-ui); color:var(--color-text-muted); }
.pp-steps { display:flex; flex-direction:column; }
.pp-step { display:flex; align-items:flex-start; gap:9px; padding:6px 0; font:12px/1.55 var(--font-ui); color:var(--color-text); }
.pp-step + .pp-step { border-top:1px solid color-mix(in srgb, var(--color-border) 62%, transparent); }
.pp-step svg { flex:none; margin-top:2px; }
.pp-step.completed { color:var(--color-text-muted); }
.pp-step.completed .pp-step-text { text-decoration:line-through; text-decoration-color:var(--color-text-dim); }
.pp-step.completed svg { color:var(--color-success); }
.pp-step.in_progress svg { color:var(--color-accent); }
.pp-step.canceled { color:var(--color-text-dim); }
.pp-step.canceled svg { color:var(--color-text-dim); }
.pp-step.pending svg { color:var(--color-text-dim); }
.pp-empty { padding:18px 4px 22px; font:11.5px/1.8 var(--font-ui); color:var(--color-text-dim); }
`;

function icon(status) {
  if (status === "completed") return ICONS.check;
  if (status === "in_progress") return ICONS.pulse;
  if (status === "canceled") return ICONS.close;
  return ICONS.dot;
}

const STATUSES = new Set(["pending", "in_progress", "completed", "canceled"]);

function normalizeStatus(value) {
  const status = value === "cancelled" ? "canceled" : value;
  return STATUSES.has(status) ? status : "pending";
}

/** Reads the newest plan-like tool call from the transcript. */
function planFromItems(items) {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item?.kind !== "tool") continue;
    if (item.name !== "todo" && item.name !== "update_plan") continue;
    const tasks = Array.isArray(item.details?.tasks)
      ? item.details.tasks
      : Array.isArray(item.args?.tasks)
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
      return { steps, updatedAt: item.timestamp };
    }
    const recorded = item.details?.workbenchPlan;
    if (recorded && Array.isArray(recorded.steps)) {
      return { ...recorded, updatedAt: recorded.updatedAt ?? item.timestamp };
    }
  }
  return undefined;
}

/**
 * The session gate the panel applies to every incoming snapshot.
 *
 * Pulled out of `mount` because it is the part that was wrong: the panel used
 * to return early on a foreign session without updating `sessionId`, so the
 * first snapshot of the *next* session was also rejected and the previous
 * plan stayed on screen. Ordering of `session` and `chat` events is not
 * guaranteed, so this cannot rely on the switch arriving first.
 *
 * Returns the id to adopt, or `undefined` when the snapshot belongs to a
 * session this panel is not showing.
 */
export function gateSnapshot(state, snapshotSessionId) {
  if (!snapshotSessionId) return { adopt: undefined, reset: false };
  if (!state.sessionId) return { adopt: snapshotSessionId, reset: false };
  if (state.sessionId === snapshotSessionId) return { adopt: undefined, reset: false };
  return { adopt: snapshotSessionId, reset: true };
}

export function mount(root, api) {
  root.replaceChildren();
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const style = document.createElement("style");
  style.textContent = STYLE;
  root.append(style);

  const shell = document.createElement("section");
  shell.className = "pp";
  shell.dataset.testid = "plan-panel";
  root.append(shell);

  let sessionId;
  let signature;
  let current;

  const paint = (plan) => {
    const steps = Array.isArray(plan?.steps) ? plan.steps : [];
    shell.replaceChildren();
    if (steps.length === 0) {
      const empty = document.createElement("div");
      empty.className = "pp-empty";
      empty.textContent = t("plan.empty");
      shell.append(empty);
      return;
    }

    const done = steps.filter((step) => step.status === "completed").length;
    const head = document.createElement("div");
    head.className = "pp-head";
    const title = document.createElement("span");
    title.className = "pp-title";
    title.textContent = t("plan.title");
    const progress = document.createElement("span");
    progress.className = "pp-progress";
    progress.textContent = `${done}/${steps.length}`;
    const updated = document.createElement("span");
    updated.className = "pp-updated";
    updated.textContent = plan.updatedAt ? api.format.time(new Date(plan.updatedAt).toISOString()) : "";
    head.append(title, progress, updated);

    const bar = document.createElement("div");
    bar.className = "pp-bar";
    const fill = document.createElement("span");
    fill.style.width = `${Math.round((done / steps.length) * 100)}%`;
    bar.append(fill);

    shell.append(head, bar);
    if (plan.explanation) {
      const note = document.createElement("div");
      note.className = "pp-note";
      note.textContent = plan.explanation;
      shell.append(note);
    }

    const list = document.createElement("div");
    list.className = "pp-steps";
    for (const step of steps) {
      const row = document.createElement("div");
      row.className = `pp-step ${step.status}`;
      row.dataset.status = step.status;
      row.innerHTML = icon(step.status);
      const text = document.createElement("span");
      text.className = "pp-step-text";
      text.textContent = step.step;
      row.append(text);
      list.append(row);
    }
    shell.append(list);
  };

  const apply = (snapshot) => {
    if (!snapshot || !Array.isArray(snapshot.items)) return;
    const gate = gateSnapshot({ sessionId }, snapshot.sessionId);
    if (gate.adopt) sessionId = gate.adopt;
    if (gate.reset) {
      // Adopt and clear in one step. Treating a foreign snapshot as "ignore"
      // left the previous session's plan on screen — the reported bug.
      signature = undefined;
      current = undefined;
    }
    const plan = planFromItems(snapshot.items);
    const next = JSON.stringify(plan ?? null);
    if (next === signature) return;
    signature = next;
    current = plan;
    paint(plan);
  };

  paint(undefined);
  const offChat = api.events.on("chat", apply);
  const offSession = api.events.on("session", (sessions) => {
    const next = Array.isArray(sessions)
      ? sessions.find((session) => session.active)?.id
      : undefined;
    if (next && next !== sessionId) {
      sessionId = next;
      signature = undefined;
      // Clear immediately. Waiting for the new session's first chat event
      // leaves the old plan on screen, which reads as "this session has that
      // plan" — the bug this panel was reported for.
      current = undefined;
      paint(undefined);
    }
  });
  const offLocale = api.i18n.onChange(() => paint(current));

  return () => {
    offChat();
    offSession();
    offLocale();
    root.replaceChildren();
  };
}
