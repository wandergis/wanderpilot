import { ICONS, createShell, row, statusIcon, truncate } from "./shared.mjs";
import { EN, ZH_CN } from "./locales.mjs";

const STATUS_MAP = {
  pending: "pending",
  in_progress: "running",
  completed: "done",
  cancelled: "error",
  canceled: "error",
};

function tasksFrom(item) {
  const details = item?.details;
  if (Array.isArray(details?.tasks)) return details.tasks;
  if (Array.isArray(item?.args?.tasks)) return item.args.tasks;
  return [];
}

export function mount(root, { item, api }) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const tasks = tasksFrom(item);
  const running = item?.status === "running";
  const failed = item?.status === "error";
  const done = tasks.filter((task) => task.status === "completed").length;
  const active = tasks.find((task) => task.status === "in_progress");
  const summary =
    active?.activeForm ||
    active?.subject ||
    truncate(item?.args?.subject, 100) ||
    t("harness.taskList");

  const shell = createShell(root, {
    testId: "todo-card",
    icon: ICONS.todo,
    title: t("harness.todo"),
    summary,
    open: running || tasks.length === 0,
    state: failed ? "error" : running ? "running" : "ok",
  });
  shell.meta.append(
    Object.assign(document.createElement("span"), {
      textContent: tasks.length > 0 ? `${done}/${tasks.length}` : "",
    }),
  );
  shell.setState(failed ? "error" : running ? "running" : "ok");

  if (tasks.length === 0) {
    const note = document.createElement("div");
    note.className = "hb-note";
    note.textContent = String(item?.output ?? "").trim() || t("harness.noTasks");
    shell.body.append(note);
    return shell.finish();
  }

  for (const task of tasks) {
    const state = STATUS_MAP[task.status] ?? "pending";
    const line = row(state);
    line.dataset.status = String(task.status ?? "pending");
    line.innerHTML = `${statusIcon(state)}<span class="hb-row-text"></span>`;
    const text = line.querySelector(".hb-row-text");
    text.textContent =
      task.status === "in_progress" && task.activeForm ? task.activeForm : task.subject;
    if (task.description) text.title = String(task.description);
    if (Array.isArray(task.blockedBy) && task.blockedBy.length > 0) {
      const tag = document.createElement("span");
      tag.className = "hb-row-tag";
      tag.textContent = `blocked by ${task.blockedBy.join(", ")}`;
      line.append(tag);
    }
    shell.body.append(line);
  }

  return shell.finish();
}
