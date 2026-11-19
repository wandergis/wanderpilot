import { ICONS, addKv, addPre, createShell, truncate } from "./shared.mjs";

function jsonish(value) {
  if (value === undefined || value === null || value === "") return "";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function mount(root, { item }) {
  const details = item?.details ?? {};
  const args = item?.args ?? {};
  const action = String(details?.action ?? args.action ?? "call");
  const running = item?.status === "running";
  const failed = item?.status === "error";
  const target = [args.server, args.tool ?? args.name].filter(Boolean).join(" · ");
  const summary = truncate(target || args.command || args.url || action, 110);

  const shell = createShell(root, {
    testId: "mcp-card",
    icon: ICONS.mcp,
    title: "MCP",
    summary,
    open: running || failed,
    state: failed ? "error" : running ? "running" : "ok",
  });
  const actionEl = document.createElement("span");
  actionEl.textContent = action;
  shell.meta.append(actionEl);
  shell.setState(failed ? "error" : running ? "running" : "ok");

  addKv(shell.body, [
    ["server", args.server],
    ["tool", args.tool ?? args.name],
  ]);
  addPre(shell.body, jsonish(args.params ?? args.arguments ?? args.input), 10);
  addPre(shell.body, item?.output, running ? 8 : 18);
  return shell.finish();
}
