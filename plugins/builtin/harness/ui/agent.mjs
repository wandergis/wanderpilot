import { ICONS, addKv, addPre, createShell, truncate } from "./shared.mjs";
import { EN, ZH_CN } from "./locales.mjs";

function formatDuration(value) {
  const ms = Number(value);
  if (!Number.isFinite(ms) || ms <= 0) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  return `${minutes}m ${Math.round((ms % 60_000) / 1000)}s`;
}

function formatTokens(value) {
  if (typeof value === "string" && value.trim().length > 0) return value;
  const tokens = Number(value);
  if (!Number.isFinite(tokens) || tokens <= 0) return "";
  return tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k tok` : `${tokens} tok`;
}

function agentSummary(details, item, fallback) {
  return (
    details?.description ||
    details?.activity ||
    item?.args?.description ||
    item?.args?.prompt ||
    item?.args?.task ||
    item?.args?.agentId ||
    fallback
  );
}

export function mount(root, { item, api }) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const details = item?.details ?? {};
  const running = item?.status === "running" || details?.status === "running";
  const failed = item?.status === "error" || details?.status === "failed";
  const isResult = item?.name === "get_subagent_result";
  const isSteer = item?.name === "steer_subagent";
  const title = isResult
    ? t("harness.agentResult")
    : isSteer
      ? t("harness.agentSteer")
      : t("harness.agent");
  // A live agent repaints on every progress update; keep the user's collapse.
  const previous = root.querySelector(".hb-card");
  const wasOpen = previous ? previous.classList.contains("open") : undefined;

  const activity = running && details?.activity ? String(details.activity) : "";
  const shell = createShell(root, {
    testId: "agent-card",
    icon: ICONS.agent,
    title,
    summary: truncate(activity || agentSummary(details, item, t("harness.agent")), 110),
    open: wasOpen ?? (running || failed),
    state: failed ? "error" : running ? "running" : "ok",
  });

  const meta = [];
  const duration = formatDuration(details?.durationMs ?? item?.durationMs);
  if (duration) meta.push(duration);
  if (details?.tokens) meta.push(formatTokens(details.tokens));
  if (details?.toolUses) meta.push(`${details.toolUses} tools`);
  for (const text of meta) {
    const span = document.createElement("span");
    span.textContent = text;
    shell.meta.append(span);
  }
  shell.setState(
    failed ? "error" : running ? "running" : "ok",
    details?.status === "running" ? "running" : undefined,
  );

  addKv(shell.body, [
    ["agent", details?.displayName ?? details?.agentId ?? item?.args?.agentId],
    ["type", details?.subagentType ?? item?.args?.subagentType],
    ["model", details?.modelName],
    ["activity", details?.activity],
    [
      "turns",
      details?.turnCount !== undefined && details?.maxTurns !== undefined
        ? `${details.turnCount}/${details.maxTurns}`
        : details?.turnCount,
    ],
    ["cost", details?.cost],
  ]);

  addPre(shell.body, item?.output, running ? 8 : 26);
  if (details?.error) {
    const error = document.createElement("div");
    error.className = "hb-note error";
    error.textContent = String(details.error);
    shell.body.append(error);
  }

  return shell.finish();
}

/**
 * Live agent progress arrives as `tool-update` details. The shell rebuild is
 * cheap (one card) and keeps the body, meta and collapse state coherent.
 */
export function update(root, context) {
  return mount(root, context);
}
