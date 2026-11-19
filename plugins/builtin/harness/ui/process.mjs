import { ICONS, addKv, addPre, createShell, truncate } from "./shared.mjs";
import { EN, ZH_CN } from "./locales.mjs";

function processState(status, success) {
  if (status === "running") return "running";
  if (status === "failed" || status === "killed" || success === false) return "error";
  return "ok";
}

export function mount(root, { item, api }) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const details = item?.details ?? {};
  const action = String(details?.action ?? item?.args?.action ?? "process");
  const proc = details?.process ?? item?.args?.process ?? {};
  const running = item?.status === "running" || proc.status === "running";
  const failed =
    item?.status === "error" || proc.status === "failed" || proc.success === false;
  const name = proc.name ?? proc.id ?? item?.args?.id ?? item?.args?.name ?? action;
  const command = proc.command ?? item?.args?.command ?? "";
  const summary = truncate(command || name, 110);

  const shell = createShell(root, {
    testId: "process-card",
    icon: ICONS.process,
    title: t("harness.process"),
    summary,
    open: running || failed || action === "start",
    state: failed ? "error" : running ? "running" : "ok",
  });
  for (const text of [
    action,
    proc.pid ? `pid ${proc.pid}` : "",
    proc.exitCode !== undefined && proc.exitCode !== null ? `exit ${proc.exitCode}` : "",
  ]) {
    if (!text) continue;
    const span = document.createElement("span");
    span.textContent = text;
    shell.meta.append(span);
  }
  shell.setState(failed ? "error" : running ? "running" : "ok");

  addKv(shell.body, [
    ["name", name],
    ["command", command],
    ["cwd", proc.cwd],
    ["pid", proc.pid],
    ["status", proc.status],
    ["exit", proc.exitCode],
    ["stdout", proc.stdoutFile],
    ["stderr", proc.stderrFile],
  ]);

  addPre(shell.body, item?.output, running ? 8 : 20);
  const open = document.createElement("button");
  open.type = "button";
  open.className = "hb-link";
  open.textContent = t("harness.openProcesses");
  open.addEventListener("click", () => {
    window.dispatchEvent(new CustomEvent("workbench:processes-focus"));
  });
  shell.body.append(open);
  return shell.finish();
}
