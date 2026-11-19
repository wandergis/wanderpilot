import { ICONS, addPre, createShell, truncate } from "./shared.mjs";
import { EN, ZH_CN } from "./locales.mjs";

function queryOf(args) {
  return (
    args?.pattern ??
    args?.query ??
    args?.search ??
    args?.glob ??
    args?.path ??
    args?.name ??
    ""
  );
}

export function mount(root, { item, api }) {
  const t = api.i18n.scope({ en: EN, "zh-CN": ZH_CN });
  const details = item?.details ?? {};
  const running = item?.status === "running";
  const failed = item?.status === "error";
  const matched = Number(details.totalMatched ?? 0);
  const files = Number(details.totalFiles ?? 0);
  const query = String(queryOf(item?.args)).trim();
  const summary = truncate(query || item?.args?.command || t("harness.search"), 110);

  const shell = createShell(root, {
    testId: "search-card",
    icon: ICONS.search,
    title: item?.name === "fffind" ? t("harness.find") : t("harness.search"),
    summary,
    open: running || failed,
    state: failed ? "error" : running ? "running" : "ok",
  });
  for (const text of [
    !running && matched > 0 ? t("harness.matches", { count: matched }) : "",
    !running && files > 0 ? t("harness.filesCount", { count: files }) : "",
    details.pageIndex !== undefined
      ? t("harness.page", { count: Number(details.pageIndex) + 1 })
      : "",
    details.hasMore ? t("harness.more") : "",
  ]) {
    if (!text) continue;
    const span = document.createElement("span");
    span.textContent = text;
    shell.meta.append(span);
  }
  shell.setState(failed ? "error" : running ? "running" : "ok");

  addPre(shell.body, item?.output, running ? 8 : 18);
  return shell.finish();
}
